import { createFile, DataStream, type Movie, type Sample } from 'mp4box';
import { Muxer, ArrayBufferTarget, FileSystemWritableFileStreamTarget } from 'mp4-muxer';
import type { CaptionSegment, CaptionStyleType, CaptionPositionType, CropRect } from '../types';
import { clampFrameDurationUs } from '../services/exportTiming';

type MP4BoxArrayBuffer = ArrayBuffer & { fileStart: number };

export interface EdlSegment {
  start: number; // seconds
  end: number;   // seconds
  speed: number;
  outStartUs: number;
}

export interface EdlZoom {
  start: number;
  end: number;
  targetX: number;
  targetY: number;
  scale: number;
}

export interface EdlBlur {
  start: number;
  end: number;
  x: number;
  y: number;
  width: number;
  height: number;
  blurAmount: number;
  blurStyle: 'blur' | 'pixelate';
  borderRadius: number;
}

export interface ExportEdl {
  segments: EdlSegment[];
  captions: CaptionSegment[];
  zooms: EdlZoom[];
  blurs: EdlBlur[];
  crop?: CropRect;
  appearance: {
    captionsEnabled: boolean;
    captionStyle: CaptionStyleType;
    captionPosition: CaptionPositionType;
    captionFontSize: number;
    padding: number;
    borderRadius: number;
    bgColor: string;
    outWidth: number;
    outHeight: number;
    fps: number;
    bitrate: number;
    codec: string;
  };
}

export type ExportWorkerInMessage =
  | { type: 'START'; sourceBlob: Blob; edl: ExportEdl }
  | { type: 'CANCEL' };

let cancelled = false;
let fontLoaded = false;

async function ensureWorkerFont() {
  if (fontLoaded) return;
  fontLoaded = true;
  try {
    if (typeof FontFace !== 'undefined' && 'fonts' in self) {
      const f = new FontFace(
        'InterExport',
        'local("Inter"), local("Segoe UI"), local("SF Pro Display"), local("Helvetica Neue"), local("Arial")'
      );
      await f.load().catch(() => {});
      (self as unknown as { fonts?: FontFaceSet }).fonts?.add(f);
    }
  } catch {
    // Fallback to system sans-serif
  }
}

export interface ExportMetrics {
  route: 'worker-stream-copy' | 'worker-gpu-rerender';
  codec: string;
  demuxMs: number;
  audioMs: number;
  videoMs: number;
  muxMs: number;
  totalMs: number;
  videoFrames: number;
  audioSamples: number;
  audioMode: 'passthrough' | 'retimed-aac' | 'none';
}

function getTrackCodecDescription(trak: unknown): Uint8Array | undefined {
  const t = trak as { mdia?: { minf?: { stbl?: { stsd?: { entries?: Array<Record<string, unknown>> } } } } } | undefined;
  if (!t?.mdia?.minf?.stbl?.stsd?.entries?.length) return undefined;
  for (const entry of t.mdia.minf.stbl.stsd.entries) {
    const box = (entry.avcC || entry.hvcC || entry.vpcC || entry.av1C) as
      | { write: (s: DataStream) => void }
      | undefined;
    if (box) {
      const stream = new DataStream(undefined, 0);
      box.write(stream);
      return new Uint8Array(stream.buffer, 8);
    }
  }
  return undefined;
}

function getAudioSpecificConfig(trak: unknown): Uint8Array | undefined {
  const t = trak as { mdia?: { minf?: { stbl?: { stsd?: { entries?: Array<Record<string, unknown>> } } } } } | undefined;
  if (!t?.mdia?.minf?.stbl?.stsd?.entries?.length) return undefined;
  for (const entry of t.mdia.minf.stbl.stsd.entries) {
    const esds = entry.esds as { esd?: { descs?: Array<{ tag?: number; data?: Uint8Array; descs?: Array<{ tag?: number; data?: Uint8Array }> }> } } | undefined;
    const topDescs = esds?.esd?.descs || [];
    for (const d of topDescs) {
      if (d.tag === 5 && d.data) return d.data;
      for (const sub of d.descs || []) {
        if (sub.tag === 5 && sub.data) return sub.data;
      }
    }
  }
  return undefined;
}

function mapSourceTimeToOutputUs(srcSec: number, segments: EdlSegment[]): number | null {
  for (const seg of segments) {
    if (srcSec >= seg.start - 0.002 && srcSec <= seg.end + 0.002) {
      const clamped = Math.max(seg.start, Math.min(seg.end, srcSec));
      return seg.outStartUs + Math.round(((clamped - seg.start) / seg.speed) * 1_000_000);
    }
  }
  return null;
}

function computeZoomAtTime(t: number, zooms: EdlZoom[]): { scale: number; tx: number; ty: number } {
  const z = zooms.find((seg) => t >= seg.start && t <= seg.end);
  if (!z || z.scale <= 1.001) return { scale: 1, tx: 0.5, ty: 0.5 };
  const fade = 0.35;
  let progress = 1;
  if (t - z.start < fade) {
    progress = Math.max(0, (t - z.start) / fade);
  } else if (z.end - t < fade) {
    progress = Math.max(0, (z.end - t) / fade);
  }
  const eased = progress < 0.5 ? 2 * progress * progress : 1 - Math.pow(-2 * progress + 2, 2) / 2;
  return {
    scale: 1 + (z.scale - 1) * eased,
    tx: z.targetX,
    ty: z.targetY,
  };
}

function drawRoundedRect(
  ctx: OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function renderCaptionsOffscreen(
  ctx: OffscreenCanvasRenderingContext2D,
  w: number,
  h: number,
  captions: CaptionSegment[],
  srcSec: number,
  edl: ExportEdl
) {
  if (!edl.appearance.captionsEnabled || captions.length === 0) return;
  const active = captions.find((c) => srcSec >= c.start && srcSec <= c.end);
  if (!active || !active.text.trim()) return;

  const scale = w / 1920;
  const fontPx = Math.round((edl.appearance.captionFontSize || 24) * scale);
  const lineHeight = Math.round(fontPx * 1.32);
  ctx.save();
  ctx.font = `700 ${fontPx}px InterExport, system-ui, -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const maxTextW = w * 0.72;
  const words = active.text.trim().split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxTextW && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);

  const longestW = Math.max(...lines.map((l) => ctx.measureText(l).width), 40);
  const padX = Math.round(fontPx * 0.75);
  const padY = Math.round(fontPx * 0.42);
  const boxW = longestW + padX * 2;
  const boxH = lines.length * lineHeight + padY * 2;
  const cx = w / 2;
  const pos = edl.appearance.captionPosition || 'bottom';
  const cy =
    pos === 'top'
      ? Math.max(boxH / 2 + 24 * scale, h * 0.11)
      : pos === 'center'
      ? h * 0.5
      : Math.min(h - boxH / 2 - 24 * scale, h * 0.88);

  const style = edl.appearance.captionStyle || 'pill';
  if (style === 'pill' || style === 'highlight') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.82)';
    ctx.beginPath();
    drawRoundedRect(ctx, cx - boxW / 2, cy - boxH / 2, boxW, boxH, Math.min(18 * scale, boxH / 2));
    ctx.fill();
  }

  let activeWordIdx = -1;
  if (style === 'highlight' && active.words?.length) {
    activeWordIdx = active.words.findIndex((wd) => srcSec >= wd.start && srcSec <= wd.end);
  }

  let wordCursor = 0;
  const startY = cy - ((lines.length - 1) * lineHeight) / 2;
  lines.forEach((ln, idx) => {
    const ly = startY + idx * lineHeight;
    if (style === 'outline') {
      ctx.lineWidth = Math.max(3, Math.round(fontPx * 0.18));
      ctx.strokeStyle = 'rgba(0,0,0,0.9)';
      ctx.lineJoin = 'round';
      ctx.strokeText(ln, cx, ly);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(ln, cx, ly);
    } else if (style === 'highlight' && active.words?.length) {
      const lineWords = ln.split(/\s+/);
      const totalLineW = ctx.measureText(ln).width;
      let xPtr = cx - totalLineW / 2;
      ctx.textAlign = 'left';
      for (const lw of lineWords) {
        const wWidth = ctx.measureText(`${lw} `).width;
        ctx.fillStyle = wordCursor === activeWordIdx ? '#FACC15' : '#ffffff';
        ctx.fillText(lw, xPtr, ly);
        xPtr += wWidth;
        wordCursor++;
      }
      ctx.textAlign = 'center';
    } else {
      ctx.fillStyle = '#ffffff';
      ctx.fillText(ln, cx, ly);
    }
  });

  ctx.restore();
}

async function demuxSourceMp4(
  sourceBlob: Blob,
  segments: EdlSegment[]
): Promise<{
  info: Movie;
  videoSamples: Sample[];
  audioSamples: Sample[];
  videoDescription?: Uint8Array;
  audioDescription?: Uint8Array;
}> {
  return new Promise(async (resolve, reject) => {
    const mp4box = createFile();
    const videoSamples: Sample[] = [];
    const audioSamples: Sample[] = [];
    let infoRef: Movie | null = null;
    let videoTrackId: number | null = null;
    let audioTrackId: number | null = null;
    let vScale = 30000;
    let aScale = 48000;

    mp4box.onError = (_mod: string, msg: string) => {
      reject(new Error(`MP4 demux error: ${msg}`));
    };

    mp4box.onReady = (info: Movie) => {
      infoRef = info;
      const vTrack = info.videoTracks[0];
      const aTrack = info.audioTracks[0];
      if (vTrack) {
        videoTrackId = vTrack.id;
        vScale = vTrack.timescale || 30000;
        mp4box.setExtractionOptions(vTrack.id, null, { nbSamples: 500 });
      }
      if (aTrack) {
        audioTrackId = aTrack.id;
        aScale = aTrack.timescale || 48000;
        mp4box.setExtractionOptions(aTrack.id, null, { nbSamples: 500 });
      }
      mp4box.start();
    };

    const isNearKeptSegment = (sec: number, padBefore: number) =>
      segments.some((seg) => sec >= seg.start - padBefore && sec <= seg.end + 0.25);

    mp4box.onSamples = (id: number, _user: unknown, samples: Sample[]) => {
      if (samples.length === 0) return;
      if (id === videoTrackId) {
        for (const s of samples) {
          if (isNearKeptSegment(s.cts / vScale, 3.0)) {
            videoSamples.push(s);
          }
        }
      } else if (id === audioTrackId) {
        for (const s of samples) {
          if (isNearKeptSegment(s.cts / aScale, 0.5)) {
            audioSamples.push(s);
          }
        }
      }
      const lastNum = samples[samples.length - 1]?.number;
      if (typeof lastNum === 'number') {
        try {
          (mp4box as unknown as { releaseUsedSamples?: (tid: number, num: number) => void }).releaseUsedSamples?.(
            id,
            lastNum
          );
        } catch {}
      }
    };

    try {
      const chunkSize = 2 * 1024 * 1024;
      for (let offset = 0; offset < sourceBlob.size; offset += chunkSize) {
        if (cancelled) throw new Error('Export cancelled');
        const slice = sourceBlob.slice(offset, Math.min(sourceBlob.size, offset + chunkSize));
        const ab = (await slice.arrayBuffer()) as MP4BoxArrayBuffer;
        ab.fileStart = offset;
        mp4box.appendBuffer(ab);
      }
      mp4box.flush();

      if (!infoRef || infoRef.videoTracks.length === 0) {
        reject(new Error('No video track found in source MP4.'));
        return;
      }

      const vDesc = videoTrackId !== null ? getTrackCodecDescription(mp4box.getTrackById(videoTrackId)) : undefined;
      const aDesc = audioTrackId !== null ? getAudioSpecificConfig(mp4box.getTrackById(audioTrackId)) : undefined;

      resolve({
        info: infoRef,
        videoSamples,
        audioSamples,
        videoDescription: vDesc,
        audioDescription: aDesc,
      });
    } catch (err) {
      reject(err);
    }
  });
}

async function runExport(sourceBlob: Blob, edl: ExportEdl) {
  cancelled = false;
  const tStart = performance.now();
  await ensureWorkerFont();

  self.postMessage({ type: 'PROGRESS', percent: 2, stage: 'demuxing' });
  const tDemux0 = performance.now();
  const { info, videoSamples, audioSamples, videoDescription, audioDescription } = await demuxSourceMp4(
    sourceBlob,
    edl.segments
  );
  const demuxMs = Math.round(performance.now() - tDemux0);
  if (cancelled) return;

  const vTrack = info.videoTracks[0];
  const aTrack = info.audioTracks[0];
  const srcW = vTrack.video.width;
  const srcH = vTrack.video.height;
  const outW = edl.appearance.outWidth;
  const outH = edl.appearance.outHeight;

  const hasSpeedEdits = edl.segments.some((s) => Math.abs(s.speed - 1) > 0.01);
  const hasVisualEdits =
    (edl.appearance.captionsEnabled && edl.captions.length > 0) ||
    edl.zooms.length > 0 ||
    edl.blurs.length > 0 ||
    Boolean(edl.crop) ||
    edl.appearance.padding > 0 ||
    edl.appearance.borderRadius > 0 ||
    outW !== srcW ||
    outH !== srcH ||
    hasSpeedEdits;

  const hasAudio = Boolean(aTrack) && audioSamples.length > 0;
  const canStreamCopyAudio = hasAudio && !hasSpeedEdits;
  const vTimescale = vTrack.timescale || 30000;

  // Compute keyframe-aligned segments up front for Mode A so BOTH audio and video share exact boundaries
  let effectiveSegments = edl.segments;
  if (!hasVisualEdits) {
    const snapped: EdlSegment[] = [];
    let runningOutUs = 0;
    for (const seg of edl.segments) {
      let keyStart = seg.start;
      for (let k = videoSamples.length - 1; k >= 0; k--) {
        const s = videoSamples[k];
        if (!s.is_sync) continue;
        const t = s.cts / vTimescale;
        if (t <= seg.start + 0.02) {
          keyStart = t;
          break;
        }
      }
      snapped.push({ start: keyStart, end: seg.end, speed: seg.speed, outStartUs: runningOutUs });
      runningOutUs += Math.round(((seg.end - keyStart) / seg.speed) * 1_000_000);
    }
    effectiveSegments = snapped;
  }

  // Verify speed-edited audio support explicitly instead of silently omitting audio
  let audioMode: ExportMetrics['audioMode'] = 'none';
  if (hasAudio) {
    if (canStreamCopyAudio) {
      audioMode = 'passthrough';
    } else if (typeof AudioDecoder !== 'undefined' && typeof AudioEncoder !== 'undefined') {
      audioMode = 'retimed-aac';
    } else {
      throw new Error('Speed-edited audio requires WebCodecs AudioDecoder/AudioEncoder support in this browser.');
    }
  }

  // Setup OPFS writable stream target (falls back to ArrayBufferTarget if OPFS unavailable)
  let opfsFileName: string | null = null;
  let opfsWritable: FileSystemWritableFileStream | null = null;
  let arrayTarget: ArrayBufferTarget | null = null;

  try {
    const root = await navigator.storage.getDirectory();
    opfsFileName = `fsr_export_${Date.now()}.mp4`;
    const handle = await root.getFileHandle(opfsFileName, { create: true });
    opfsWritable = await handle.createWritable();
  } catch {
    opfsFileName = null;
    opfsWritable = null;
    arrayTarget = new ArrayBufferTarget();
  }

  const target = opfsWritable
    ? new FileSystemWritableFileStreamTarget(opfsWritable)
    : arrayTarget!;

  const aSampleRate = aTrack?.audio?.sample_rate || 48000;
  const aChannels = Math.min(2, aTrack?.audio?.channel_count || 2);

  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width: outW,
      height: outH,
    },
    ...(audioMode !== 'none'
      ? {
          audio: {
            codec: 'aac',
            numberOfChannels: aChannels,
            sampleRate: aSampleRate,
          },
        }
      : {}),
    firstTimestampBehavior: 'offset',
    fastStart: opfsWritable ? false : 'in-memory',
  });

  // 1. Audio Processing (Passthrough aligned to effectiveSegments, or explicit time-scaled re-encode for speed edits)
  const tAudio0 = performance.now();
  let audioSampleCount = 0;

  if (audioMode === 'passthrough' && aTrack) {
    const aTimescale = aTrack.timescale || 48000;
    let lastAudioUs = -1;
    for (const sample of audioSamples) {
      if (cancelled) break;
      if (!sample.data) continue;
      const srcSec = sample.cts / aTimescale;
      const mappedUs = mapSourceTimeToOutputUs(srcSec, effectiveSegments);
      if (mappedUs === null) {
        sample.data = undefined;
        continue;
      }

      const tsUs = Math.max(lastAudioUs + 1, mappedUs);
      lastAudioUs = tsUs;
      const durUs = Math.max(1, Math.round((sample.duration / aTimescale) * 1_000_000));
      const chunk = new EncodedAudioChunk({
        type: sample.is_sync ? 'key' : 'delta',
        timestamp: tsUs,
        duration: durUs,
        data: sample.data,
      });
      muxer.addAudioChunk(chunk);
      sample.data = undefined;
      audioSampleCount++;
    }
  } else if (audioMode === 'retimed-aac' && aTrack) {
    // Explicit speed-edited audio: decode -> linear time-scale resample (pitch-shifted) -> AAC encode
    const aTimescale = aTrack.timescale || 48000;
    let audioErr: Error | null = null;
    const audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => {
        audioErr = e instanceof Error ? e : new Error(String(e));
      },
    });
    audioEncoder.configure({
      codec: 'mp4a.40.2',
      sampleRate: aSampleRate,
      numberOfChannels: aChannels,
      bitrate: 128_000,
    });

    let lastOutAudioUs = -1;
    const audioDecoder = new AudioDecoder({
      output: (ad: AudioData) => {
        try {
          if (cancelled || audioErr) return;
          const srcSec = ad.timestamp / 1_000_000;
          const seg = effectiveSegments.find((s) => srcSec >= s.start - 0.02 && srcSec <= s.end + 0.02);
          if (!seg) return;

          const outTsUs = Math.max(
            lastOutAudioUs + 1,
            seg.outStartUs + Math.round(((Math.max(seg.start, srcSec) - seg.start) / seg.speed) * 1_000_000)
          );
          const inFrames = ad.numberOfFrames;
          const outFrames = Math.max(1, Math.round(inFrames / seg.speed));
          const chCount = Math.min(aChannels, ad.numberOfChannels);
          const planar = new Float32Array(chCount * outFrames);

          for (let ch = 0; ch < chCount; ch++) {
            const srcBuf = new Float32Array(inFrames);
            ad.copyTo(srcBuf, { planeIndex: ch, format: 'f32-planar' });
            const destOffset = ch * outFrames;
            for (let k = 0; k < outFrames; k++) {
              const idx = Math.min(inFrames - 1, Math.floor(k * seg.speed));
              planar[destOffset + k] = srcBuf[idx];
            }
          }

          const outData = new AudioData({
            format: 'f32-planar',
            sampleRate: ad.sampleRate,
            numberOfFrames: outFrames,
            numberOfChannels: chCount,
            timestamp: outTsUs,
            data: planar,
          });
          lastOutAudioUs = outTsUs + Math.round((outFrames / ad.sampleRate) * 1_000_000);
          audioEncoder.encode(outData);
          outData.close();
          audioSampleCount++;
        } finally {
          ad.close();
        }
      },
      error: (e) => {
        audioErr = e instanceof Error ? e : new Error(String(e));
      },
    });

    audioDecoder.configure({
      codec: aTrack.codec,
      sampleRate: aSampleRate,
      numberOfChannels: aChannels,
      ...(audioDescription ? { description: audioDescription } : {}),
    });

    for (const sample of audioSamples) {
      if (cancelled || audioErr) break;
      if (!sample.data) continue;
      const srcSec = sample.cts / aTimescale;
      if (mapSourceTimeToOutputUs(srcSec, effectiveSegments) === null) {
        sample.data = undefined;
        continue;
      }
      while (audioDecoder.decodeQueueSize > 12 && !cancelled && !audioErr) {
        await new Promise<void>((r) => setTimeout(r, 4));
      }
      audioDecoder.decode(
        new EncodedAudioChunk({
          type: sample.is_sync ? 'key' : 'delta',
          timestamp: Math.round(srcSec * 1_000_000),
          duration: Math.max(1, Math.round((sample.duration / aTimescale) * 1_000_000)),
          data: sample.data,
        })
      );
      sample.data = undefined;
    }

    await audioDecoder.flush();
    await audioEncoder.flush();
    audioDecoder.close();
    audioEncoder.close();
    if (audioErr) throw audioErr;
  }
  const audioMs = Math.round(performance.now() - tAudio0);

  // 2. Mode A — Lossless Stream Copy (when NO visual edits, zooms, captions, or speed changes exist)
  const tVideo0 = performance.now();
  let videoFrameCount = 0;

  if (!hasVisualEdits) {
    let lastVideoUs = -1;
    const total = Math.max(1, videoSamples.length);
    for (let i = 0; i < videoSamples.length; i++) {
      if (cancelled) break;
      const sample = videoSamples[i];
      if (!sample.data) continue;
      const srcSec = sample.cts / vTimescale;
      const mappedUs = mapSourceTimeToOutputUs(srcSec, effectiveSegments);
      if (mappedUs === null) {
        sample.data = undefined;
        continue;
      }

      const tsUs = Math.max(lastVideoUs + 1, mappedUs);
      lastVideoUs = tsUs;
      const durUs = Math.max(1, Math.round((sample.duration / vTimescale) * 1_000_000));
      const chunk = new EncodedVideoChunk({
        type: sample.is_sync ? 'key' : 'delta',
        timestamp: tsUs,
        duration: durUs,
        data: sample.data,
      });
      muxer.addVideoChunk(chunk);
      sample.data = undefined;
      videoFrameCount++;

      if (i % 60 === 0 || i === total - 1) {
        self.postMessage({
          type: 'PROGRESS',
          percent: Math.min(96, Math.round(((i + 1) / total) * 90) + 5),
          stage: 'stream-copy',
        });
      }
    }
  } else {
    // 3. Mode B — Faster-Than-Realtime GPU Re-Render (VideoDecoder -> OffscreenCanvas -> VideoEncoder)
    const canvas = new OffscreenCanvas(outW, outH);
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('OffscreenCanvas 2D context failed in export worker.');

    let encoderErr: Error | null = null;
    const videoEncoder = new VideoEncoder({
      output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
      error: (err) => {
        encoderErr = err instanceof Error ? err : new Error(String(err));
      },
    });
    videoEncoder.configure({
      codec: edl.appearance.codec,
      width: outW,
      height: outH,
      bitrate: edl.appearance.bitrate,
      framerate: edl.appearance.fps,
      hardwareAcceleration: 'prefer-hardware',
    });

    const keptSamples = videoSamples.filter((s) => {
      const sec = s.cts / vTimescale;
      return edl.segments.some((seg) => sec >= seg.start - 0.5 && sec <= seg.end + 0.1);
    });
    const totalKept = Math.max(1, keptSamples.length);
    let processedCount = 0;
    let lastOutUs = -1;
    const keyFrameEvery = Math.max(30, edl.appearance.fps * 2);

    const videoDecoder = new VideoDecoder({
      output: (frame: VideoFrame) => {
        try {
          if (cancelled || encoderErr) {
            frame.close();
            return;
          }
          const srcSec = frame.timestamp / 1_000_000;
          const mappedUs = mapSourceTimeToOutputUs(srcSec, edl.segments);
          if (mappedUs === null) {
            frame.close();
            return;
          }

          const seg = edl.segments.find((s) => srcSec >= s.start - 0.002 && srcSec <= s.end + 0.002);
          const segSpeed = seg ? seg.speed : 1.0;
          const rawFrameDurUs = frame.duration && frame.duration > 0 ? frame.duration : Math.round(1_000_000 / Math.max(15, edl.appearance.fps));
          const safeDurUs = clampFrameDurationUs(Math.round(rawFrameDurUs / segSpeed), 500_000, 33_333);
          const outTsUs = Math.max(lastOutUs + 1000, mappedUs);
          lastOutUs = outTsUs;

          ctx.fillStyle = edl.appearance.bgColor || '#090a0f';
          ctx.fillRect(0, 0, outW, outH);

          const pad = edl.appearance.padding || 0;
          const availW = Math.max(32, outW - pad * 2);
          const availH = Math.max(32, outH - pad * 2);

          const crop = edl.crop;
          const sx = crop ? Math.round(crop.x * srcW) : 0;
          const sy = crop ? Math.round(crop.y * srcH) : 0;
          const sw = crop ? Math.max(16, Math.round(crop.width * srcW)) : srcW;
          const sh = crop ? Math.max(16, Math.round(crop.height * srcH)) : srcH;

          const srcRatio = sw / Math.max(1, sh);
          const boxRatio = availW / Math.max(1, availH);
          let dw = availW;
          let dh = availH;
          if (srcRatio > boxRatio) dh = availW / srcRatio;
          else dw = availH * srcRatio;
          const dx = pad + (availW - dw) / 2;
          const dy = pad + (availH - dh) / 2;

          ctx.save();
          if ((edl.appearance.borderRadius || 0) > 0) {
            ctx.beginPath();
            drawRoundedRect(ctx, dx, dy, dw, dh, edl.appearance.borderRadius);
            ctx.clip();
          }

          const zoom = computeZoomAtTime(srcSec, edl.zooms);
          if (zoom.scale > 1.001) {
            const vcx = dx + dw / 2;
            const vcy = dy + dh / 2;
            ctx.translate(vcx, vcy);
            ctx.scale(zoom.scale, zoom.scale);
            ctx.translate(-(dx + zoom.tx * dw), -(dy + zoom.ty * dh));
          }

          ctx.drawImage(frame, sx, sy, sw, sh, dx, dy, dw, dh);

          // Render active screen blurs inside the zoomed screen frame
          for (const blur of edl.blurs) {
            if (srcSec < blur.start || srcSec > blur.end) continue;
            const bx = dx + blur.x * dw;
            const by = dy + blur.y * dh;
            const bw = Math.max(16, blur.width * dw);
            const bh = Math.max(12, blur.height * dh);
            ctx.save();
            ctx.beginPath();
            drawRoundedRect(ctx, bx, by, bw, bh, blur.borderRadius || 10);
            ctx.clip();
            ctx.filter = `blur(${Math.max(4, blur.blurAmount || 18)}px)`;
            ctx.drawImage(
              frame,
              sx + blur.x * sw,
              sy + blur.y * sh,
              Math.max(2, blur.width * sw),
              Math.max(2, blur.height * sh),
              bx,
              by,
              bw,
              bh
            );
            ctx.filter = 'none';
            ctx.restore();
          }

          ctx.restore();

          // Render styled captions on top
          renderCaptionsOffscreen(ctx, outW, outH, edl.captions, srcSec, edl);

          const outFrame = new VideoFrame(canvas, { timestamp: outTsUs, duration: safeDurUs });
          try {
            videoEncoder.encode(outFrame, { keyFrame: processedCount % keyFrameEvery === 0 });
          } finally {
            outFrame.close();
          }
          processedCount++;
          if (processedCount % 15 === 0 || processedCount === totalKept) {
            self.postMessage({
              type: 'PROGRESS',
              percent: Math.min(96, Math.round((processedCount / totalKept) * 90) + 5),
            });
          }
        } finally {
          frame.close();
        }
      },
      error: (err) => {
        encoderErr = err instanceof Error ? err : new Error(String(err));
      },
    });

    videoDecoder.configure({
      codec: vTrack.codec,
      codedWidth: srcW,
      codedHeight: srcH,
      ...(videoDescription ? { description: videoDescription } : {}),
    });

    for (const sample of keptSamples) {
      if (cancelled || encoderErr) break;
      if (!sample.data) continue;

      while ((videoDecoder.decodeQueueSize > 8 || videoEncoder.encodeQueueSize > 8) && !cancelled && !encoderErr) {
        await new Promise<void>((r) => setTimeout(r, 8));
      }

      const chunk = new EncodedVideoChunk({
        type: sample.is_sync ? 'key' : 'delta',
        timestamp: Math.round((sample.cts / vTimescale) * 1_000_000),
        duration: Math.max(1, Math.round((sample.duration / vTimescale) * 1_000_000)),
        data: sample.data,
      });
      videoDecoder.decode(chunk);
      sample.data = undefined;
    }

    if (!cancelled) {
      await videoDecoder.flush();
      await videoEncoder.flush();
    }
    videoDecoder.close();
    videoEncoder.close();
    if (encoderErr) throw encoderErr;
    videoFrameCount = processedCount;
  }

  const videoMs = Math.round(performance.now() - tVideo0);

  if (cancelled) {
    if (opfsWritable) await opfsWritable.close().catch(() => {});
    if (opfsFileName) {
      try {
        const root = await navigator.storage.getDirectory();
        await root.removeEntry(opfsFileName);
      } catch {}
    }
    return;
  }

  const tMux0 = performance.now();
  muxer.finalize();
  if (opfsWritable) {
    await opfsWritable.close();
  }
  const muxMs = Math.round(performance.now() - tMux0);

  const metrics: ExportMetrics = {
    route: hasVisualEdits ? 'worker-gpu-rerender' : 'worker-stream-copy',
    codec: hasVisualEdits ? edl.appearance.codec : vTrack.codec,
    demuxMs,
    audioMs,
    videoMs,
    muxMs,
    totalMs: Math.round(performance.now() - tStart),
    videoFrames: videoFrameCount,
    audioSamples: audioSampleCount,
    audioMode,
  };

  if (opfsWritable) {
    self.postMessage({ type: 'DONE', opfsFileName, metrics });
  } else if (arrayTarget) {
    const buf = arrayTarget.buffer;
    (self as unknown as { postMessage: (msg: unknown, transfer: Transferable[]) => void }).postMessage(
      { type: 'DONE', buffer: buf, metrics },
      [buf]
    );
  }
}

self.addEventListener('message', async (event: MessageEvent<ExportWorkerInMessage>) => {
  const msg = event.data;
  if (msg.type === 'CANCEL') {
    cancelled = true;
    return;
  }
  if (msg.type === 'START') {
    try {
      await runExport(msg.sourceBlob, msg.edl);
    } catch (err) {
      if (!cancelled) {
        self.postMessage({
          type: 'ERROR',
          error: err instanceof Error ? err.message : 'Export worker failed',
        });
      }
    }
  }
});
