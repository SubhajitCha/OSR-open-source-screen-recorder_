import type { Project } from '../types';
import type { ExportOptions, ExportProgress } from './exportRenderer';
import {
  extractAnnotationItems,
  extractCaptionSegments,
  extractCutSegments,
  extractSpeedSegments,
  extractZoomSegments,
} from './editorEngine';
import type { EdlSegment, ExportEdl } from '../workers/export.worker';

export function isOfflineWorkerExportSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof Worker !== 'undefined' &&
    typeof VideoDecoder !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined'
  );
}

async function pickExportCodec(width: number, height: number, bitrate: number, fps: number): Promise<string | null> {
  const candidates = ['avc1.4d0033', 'avc1.4d002a', 'avc1.42001f'];
  for (const codec of candidates) {
    try {
      const check = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate: fps,
        hardwareAcceleration: 'prefer-hardware',
      });
      if (check.supported) return codec;
    } catch {
      // try next
    }
  }
  return null;
}

export function buildProjectEdl(
  project: Project,
  outWidth: number,
  outHeight: number,
  fps: number,
  bitrate: number,
  codec: string
): ExportEdl {
  const trimStart = project.source.trimStart ?? 0;
  const trimEnd = project.source.trimEnd ?? project.source.duration;
  const cuts = extractCutSegments(project.timeline);
  const speeds = extractSpeedSegments(project.timeline);

  const points = new Set<number>([trimStart, trimEnd]);
  for (const c of cuts) {
    if (c.start > trimStart && c.start < trimEnd) points.add(c.start);
    if (c.end > trimStart && c.end < trimEnd) points.add(c.end);
  }
  for (const s of speeds) {
    if (s.start > trimStart && s.start < trimEnd) points.add(s.start);
    if (s.end > trimStart && s.end < trimEnd) points.add(s.end);
  }

  const sorted = Array.from(points).sort((a, b) => a - b);
  const segments: EdlSegment[] = [];
  let outStartUs = 0;

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (b - a < 0.005) continue;
    const mid = (a + b) / 2;
    if (cuts.some((c) => mid >= c.start && mid < c.end)) continue;

    const spd = speeds.find((s) => mid >= s.start && mid < s.end);
    const speed = spd ? Math.max(0.25, Math.min(8, spd.speed)) : 1.0;
    segments.push({ start: a, end: b, speed, outStartUs });
    outStartUs += Math.round(((b - a) / speed) * 1_000_000);
  }

  const zooms = extractZoomSegments(project.timeline).map((z) => ({
    start: z.start,
    end: z.end,
    targetX: z.targetX,
    targetY: z.targetY,
    scale: z.scale,
  }));

  const blurs = extractAnnotationItems(project.timeline)
    .filter((a) => a.kind === 'blur')
    .map((b) => ({
      start: b.start,
      end: b.end,
      x: b.x,
      y: b.y,
      width: b.width,
      height: b.height,
      blurAmount: b.blurAmount ?? 18,
      blurStyle: b.blurStyle ?? 'blur',
      borderRadius: b.borderRadius ?? 10,
    }));

  const captions = extractCaptionSegments(project.timeline);
  const app = project.appearance;

  return {
    segments,
    captions,
    zooms,
    blurs,
    crop: app.crop,
    appearance: {
      captionsEnabled: app.captionsEnabled !== false,
      captionStyle: app.captionStyle || 'pill',
      captionPosition: app.captionPosition || 'bottom',
      captionFontSize: app.captionFontSize || 24,
      padding: app.padding ?? 0,
      borderRadius: app.borderRadius ?? 0,
      bgColor: app.background?.startsWith('#') ? app.background : '#0f172a',
      outWidth,
      outHeight,
      fps,
      bitrate,
      codec,
    },
  };
}

export async function runOfflineWorkerMp4Export(
  project: Project,
  sourceBlob: Blob,
  outWidth: number,
  outHeight: number,
  options: ExportOptions,
  onProgress: (prog: ExportProgress) => void,
  signal?: AbortSignal
): Promise<Blob | null> {
  if (!isOfflineWorkerExportSupported()) return null;

  const fps = Math.max(24, Math.min(60, options.fps || 30));
  const bitrate = (options.bitrateMbps || 8) * 1_000_000;
  const codec = await pickExportCodec(outWidth, outHeight, bitrate, fps);
  if (!codec) return null;

  const edl = buildProjectEdl(project, outWidth, outHeight, fps, bitrate, codec);
  if (edl.segments.length === 0) return null;

  const totalSec = Math.max(
    1,
    Math.round(edl.segments.reduce((acc, s) => acc + (s.end - s.start) / s.speed, 0))
  );

  return new Promise<Blob | null>((resolve, reject) => {
    const worker = new Worker(new URL('../workers/export.worker.ts', import.meta.url), {
      type: 'module',
    });

    const onAbort = () => {
      worker.postMessage({ type: 'CANCEL' });
      setTimeout(() => worker.terminate(), 150);
      reject(new DOMException('Export cancelled', 'AbortError'));
    };

    if (signal?.aborted) {
      onAbort();
      return;
    }
    signal?.addEventListener('abort', onAbort, { once: true });

    const cleanup = () => {
      signal?.removeEventListener('abort', onAbort);
      worker.terminate();
    };

    worker.onmessage = async (e: MessageEvent) => {
      const msg = e.data;
      if (msg.type === 'PROGRESS') {
        const pct = Math.min(99, Math.max(0, Number(msg.percent) || 0));
        onProgress({
          progress: pct,
          renderedSeconds: Math.round((pct / 100) * totalSec),
          totalSeconds: totalSec,
          stage: pct >= 95 ? 'finalizing' : 'rendering',
        });
      } else if (msg.type === 'DONE') {
        try {
          if (msg.metrics) {
            console.info('[ExportWorker Metrics]', msg.metrics);
          }
          let outBlob: Blob | null = null;
          if (msg.opfsFileName) {
            const root = await navigator.storage.getDirectory();
            const handle = await root.getFileHandle(msg.opfsFileName);
            const file = await handle.getFile();
            // Return the OPFS File handle directly (File extends Blob) without copying into RAM!
            // Clean up any older temporary OPFS export files lazily on next export.
            outBlob = file;
          } else if (msg.buffer) {
            outBlob = new Blob([msg.buffer], { type: 'video/mp4' });
          }
          cleanup();
          onProgress({
            progress: 100,
            renderedSeconds: totalSec,
            totalSeconds: totalSec,
            stage: 'done',
          });
          resolve(outBlob);
        } catch (err) {
          cleanup();
          reject(err);
        }
      } else if (msg.type === 'ERROR') {
        cleanup();
        reject(new Error(msg.error || 'Offline worker export failed.'));
      }
    };

    worker.onerror = (err) => {
      cleanup();
      reject(new Error(err.message || 'Export worker error'));
    };

    worker.postMessage({ type: 'START', sourceBlob, edl });
  });
}
