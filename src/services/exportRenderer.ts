import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import { AppearanceSettings, CutSegment, Project, SpeedSegment } from '../types';
import {
  extractAnnotationItems,
  extractCaptionSegments,
  extractCutSegments,
  extractSpeedSegments,
  extractZoomSegments,
} from './editorEngine';
import { fixWebmDuration } from './webmDurationFixer';
import { drawCompositionScene } from './layoutRenderer';
import { convertWebmToMp4 } from './mp4Converter';
import { runOfflineWorkerMp4Export } from './exportWorkerController';
import { clampFrameDurationUs, validateExportedMp4Blob } from './exportTiming';

export interface ExportAnalysis {
  mode: 'direct' | 'lossless_trim' | 'rerender';
  reasons: string[];
}

export function analyzeExportRequirements(
  project: Project,
  options: ExportOptions,
  initialAppearance?: AppearanceSettings
): ExportAnalysis {
  const reasons: string[] = [];
  const app = project.appearance;
  const base = initialAppearance;

  const captions = extractCaptionSegments(project.timeline);
  if (app.captionsEnabled !== false && captions.length > 0) {
    reasons.push(`Auto-captions (${captions.length} segment${captions.length > 1 ? 's' : ''})`);
  }

  const zooms = extractZoomSegments(project.timeline);
  if (zooms.length > 0) {
    reasons.push(`${zooms.length} Zoom keyframe${zooms.length > 1 ? 's' : ''}`);
  }

  const annotations = extractAnnotationItems(project.timeline);
  const blurs = annotations.filter((a) => a.kind === 'blur');
  const overlays = annotations.filter((a) => a.kind !== 'blur');
  if (blurs.length > 0) {
    reasons.push(`${blurs.length} Privacy blur region${blurs.length > 1 ? 's' : ''}`);
  }
  if (overlays.length > 0) {
    reasons.push(`${overlays.length} Text/Arrow overlay${overlays.length > 1 ? 's' : ''}`);
  }

  const speeds = extractSpeedSegments(project.timeline);
  if (speeds.length > 0) {
    reasons.push(`${speeds.length} Speed ramp${speeds.length > 1 ? 's' : ''}`);
  }

  if (app.crop && (app.crop.x > 0.005 || app.crop.y > 0.005 || app.crop.width < 0.995 || app.crop.height < 0.995)) {
    reasons.push('Screen crop');
  }

  if (app.showCursor && (project.metadata?.cursor?.length || 0) > 0) {
    reasons.push('Custom cursor & click effects');
  }

  if (base) {
    if (app.aspectRatio !== base.aspectRatio) {
      reasons.push(`Aspect ratio changed to ${app.aspectRatio}`);
    }
    if (
      app.background !== base.background ||
      (app.padding ?? 0) !== (base.padding ?? 0) ||
      (app.borderRadius ?? 0) !== (base.borderRadius ?? 0)
    ) {
      reasons.push('Canvas background, padding, or corner radius');
    }
    if (
      app.layout !== base.layout ||
      app.cameraPosition !== base.cameraPosition ||
      (app.cameraSize ?? 24) !== (base.cameraSize ?? 24) ||
      app.cameraShape !== base.cameraShape ||
      Boolean(app.cameraHidden) !== Boolean(base.cameraHidden) ||
      Boolean(app.cameraMirror) !== Boolean(base.cameraMirror) ||
      (app.cameraBorderWidth ?? 0) !== (base.cameraBorderWidth ?? 0) ||
      ((app.cameraBorderWidth ?? 0) > 0 && app.cameraBorderColor !== base.cameraBorderColor) ||
      app.cameraCustomX !== base.cameraCustomX ||
      app.cameraCustomY !== base.cameraCustomY
    ) {
      reasons.push('Camera layout or styling');
    }
    if (
      (app.screenBorderWidth ?? 0) !== (base.screenBorderWidth ?? 0) ||
      ((app.screenBorderWidth ?? 0) > 0 && app.screenBorderColor !== base.screenBorderColor)
    ) {
      reasons.push('Screen border styling');
    }
  }

  const srcIsMp4 = (project.source.videoBlob.type || '').toLowerCase().includes('mp4');
  if (options.format === 'mp4' && !srcIsMp4) {
    reasons.push('Convert WebM recording to MP4');
  } else if (options.format === 'webm' && srcIsMp4) {
    reasons.push('Convert MP4 recording to WebM');
  }

  if (options.resolutionPreset !== 'native') {
    const targetH =
      options.resolutionPreset === '4k' ? 2160 : options.resolutionPreset === '1080p' ? 1080 : 720;
    if (Math.abs((project.source.height || 1080) - targetH) > 16) {
      reasons.push(`Resolution scaling (${options.resolutionPreset})`);
    }
  }

  const trimStart = project.source.trimStart ?? 0;
  const trimEnd = project.source.trimEnd ?? project.source.duration;
  const hasTrim = trimStart > 0.05 || trimEnd < project.source.duration - 0.1;
  const cuts = extractCutSegments(project.timeline);

  if (reasons.length > 0) {
    if (hasTrim) reasons.push('Trimmed start/end');
    if (cuts.length > 0) reasons.push(`${cuts.length} Cut segment${cuts.length > 1 ? 's' : ''}`);
    return { mode: 'rerender', reasons };
  }

  if (hasTrim || cuts.length > 0) {
    const trimReasons: string[] = [];
    if (hasTrim) trimReasons.push('Trimmed start/end');
    if (cuts.length > 0) trimReasons.push(`${cuts.length} Cut segment${cuts.length > 1 ? 's' : ''}`);

    const canStreamCopy =
      srcIsMp4 &&
      (!project.source.camBlob || Boolean(app.cameraHidden));
    return {
      mode: canStreamCopy ? 'lossless_trim' : 'rerender',
      reasons: trimReasons,
    };
  }

  return { mode: 'direct', reasons: [] };
}

export interface ExportProgress {
  progress: number; // 0 to 100
  renderedSeconds: number;
  totalSeconds: number;
  stage: 'preparing' | 'rendering' | 'finalizing' | 'done' | 'error';
  errorMessage?: string;
}

export interface ExportOptions {
  resolutionPreset: 'native' | '4k' | '1080p' | '720p';
  fps: number;
  bitrateMbps: number;
  format: 'webm' | 'mp4';
}

interface TimelineInterval {
  start: number;
  end: number;
  speed: number;
  outStartUs: number;
}

/**
 * Mounts export <video> elements inside a tiny near-invisible DOM container so browsers
 * (Chrome, Edge, Safari, Firefox) never suspend/evict their hardware video decoders
 * during 5-15+ minute exports.
 */
function createDomDecoderHost(): HTMLDivElement {
  const host = document.createElement('div');
  host.setAttribute('aria-hidden', 'true');
  host.style.position = 'fixed';
  host.style.left = '0';
  host.style.top = '0';
  host.style.width = '2px';
  host.style.height = '2px';
  host.style.opacity = '0.001';
  host.style.pointerEvents = 'none';
  host.style.overflow = 'hidden';
  host.style.zIndex = '-1';
  document.body.appendChild(host);
  return host;
}

async function waitForCanPlay(video: HTMLVideoElement, errLabel?: string): Promise<boolean> {
  if (video.readyState >= 3) return true;
  return new Promise<boolean>((res, rej) => {
    const cleanup = () => {
      video.removeEventListener('canplay', onReady);
      video.removeEventListener('error', onErr);
    };
    const onReady = () => {
      cleanup();
      res(true);
    };
    const onErr = () => {
      cleanup();
      if (errLabel) {
        rej(new Error(errLabel));
      } else {
        res(false);
      }
    };
    video.addEventListener('canplay', onReady, { once: true });
    video.addEventListener('error', onErr, { once: true });
    video.load();
  });
}

async function seekVideoTo(el: HTMLVideoElement, t: number): Promise<void> {
  if (Math.abs(el.currentTime - t) < 0.02) return;
  await new Promise<void>((res) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      el.removeEventListener('seeked', done);
      res();
    };
    el.addEventListener('seeked', done, { once: true });
    el.currentTime = t;
    setTimeout(done, 450);
  });
}

function computeExportDimensions(
  srcWidth: number,
  srcHeight: number,
  options: ExportOptions,
  aspectRatio: Project['appearance']['aspectRatio']
): { outWidth: number; outHeight: number } {
  let outWidth = srcWidth % 2 === 0 ? srcWidth : Math.max(2, srcWidth - 1);
  let outHeight = srcHeight % 2 === 0 ? srcHeight : Math.max(2, srcHeight - 1);
  const srcAspect = srcWidth / Math.max(1, srcHeight);

  if (options.resolutionPreset === '1080p') {
    outHeight = 1080;
    outWidth = aspectRatio === 'auto' ? Math.max(2, Math.floor((1080 * srcAspect) / 2) * 2) : 1920;
  } else if (options.resolutionPreset === '4k') {
    outHeight = 2160;
    outWidth = aspectRatio === 'auto' ? Math.max(2, Math.floor((2160 * srcAspect) / 2) * 2) : 3840;
  } else if (options.resolutionPreset === '720p') {
    outHeight = 720;
    outWidth = aspectRatio === 'auto' ? Math.max(2, Math.floor((720 * srcAspect) / 2) * 2) : 1280;
  }

  if (aspectRatio === '9:16') {
    outWidth = Math.max(2, Math.floor(((outHeight * 9) / 16) / 2) * 2);
  } else if (aspectRatio === '1:1') {
    outWidth = Math.max(2, Math.floor(outHeight / 2) * 2);
  } else if (aspectRatio === '4:3') {
    outWidth = Math.max(2, Math.floor(((outHeight * 4) / 3) / 2) * 2);
  }

  return { outWidth, outHeight };
}

/**
 * Splits [trimStart, trimEnd] into contiguous active segments excluding cuts and aligned
 * to speed ramp boundaries, computing exact output microsecond offsets.
 */
function buildActiveTimelineIntervals(
  trimStart: number,
  trimEnd: number,
  cuts: CutSegment[],
  speeds: SpeedSegment[]
): { intervals: TimelineInterval[]; totalDurationSec: number } {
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
  const intervals: TimelineInterval[] = [];
  let outStartUs = 0;

  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (b - a < 0.005) continue;
    const mid = (a + b) / 2;
    const inCut = cuts.some((c) => mid >= c.start && mid < c.end);
    if (inCut) continue;

    const spd = speeds.find((s) => mid >= s.start && mid < s.end);
    const speed = spd ? Math.max(0.25, Math.min(8, spd.speed)) : 1.0;

    intervals.push({ start: a, end: b, speed, outStartUs });
    outStartUs += Math.round(((b - a) / speed) * 1_000_000);
  }

  return {
    intervals,
    totalDurationSec: Math.max(0.5, outStartUs / 1_000_000),
  };
}

function mapSourceTimeToOutputUs(sourceTime: number, intervals: TimelineInterval[]): number {
  for (const iv of intervals) {
    if (sourceTime >= iv.start && sourceTime <= iv.end) {
      return iv.outStartUs + Math.round(((sourceTime - iv.start) / iv.speed) * 1_000_000);
    }
    if (sourceTime < iv.start) {
      return iv.outStartUs;
    }
  }
  const last = intervals[intervals.length - 1];
  if (!last) return 0;
  return last.outStartUs + Math.round(((last.end - last.start) / last.speed) * 1_000_000);
}

async function pickSupportedAvcCodec(width: number, height: number, bitrate: number, framerate: number): Promise<string | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  const candidates = ['avc1.4d0033', 'avc1.4d002a', 'avc1.42001f'];
  for (const codec of candidates) {
    try {
      const res = await VideoEncoder.isConfigSupported({
        codec,
        width,
        height,
        bitrate,
        framerate,
        hardwareAcceleration: 'prefer-hardware',
      });
      if (res.supported) return codec;
    } catch {
      // try next profile
    }
  }
  return null;
}

/**
 * Single-pass WebCodecs (H.264 + AAC + mp4-muxer) export:
 * - Decodes audio offline once (100% synced, never silent)
 * - Encodes composited frames with explicit timestamps + backpressure (no real-time drop/blank)
 * - Pauses screen briefly if camVideo lags instead of seek-thrashing camVideo
 */
async function renderWithWebCodecsMp4(
  project: Project,
  options: ExportOptions,
  video: HTMLVideoElement,
  camVideo: HTMLVideoElement | null,
  mainBlob: Blob,
  outWidth: number,
  outHeight: number,
  onProgress: (prog: ExportProgress) => void,
  signal?: AbortSignal
): Promise<Blob | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined') {
    return null;
  }

  const fps = Math.max(24, Math.min(60, options.fps || 30));
  const videoBitrate = (options.bitrateMbps || 10) * 1_000_000;
  const avcCodec = await pickSupportedAvcCodec(outWidth, outHeight, videoBitrate, fps);
  if (!avcCodec) return null;

  const zoomSegments = extractZoomSegments(project.timeline);
  const cutSegments = extractCutSegments(project.timeline);
  const speedSegments = extractSpeedSegments(project.timeline);
  const metadata = project.metadata || { cursor: [], clicks: [], keyboard: [], bookmarks: [] };

  const trimStart = project.source.trimStart ?? 0;
  const trimEnd = project.source.trimEnd ?? project.source.duration;
  const { intervals, totalDurationSec } = buildActiveTimelineIntervals(
    trimStart,
    trimEnd,
    cutSegments,
    speedSegments
  );
  if (intervals.length === 0) return null;

  // 1. Decode audio offline (mainBlob first, fallback to camBlob if main has no audio)
  let decodedAudio: AudioBuffer | null = null;
  const AudioCtxClass =
    window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

  const tryDecodeBlobAudio = async (blob: Blob): Promise<AudioBuffer | null> => {
    const ctx = new AudioCtxClass();
    try {
      const buf = await blob.arrayBuffer();
      return await ctx.decodeAudioData(buf);
    } catch {
      return null;
    } finally {
      await ctx.close().catch(() => {});
    }
  };

  decodedAudio = await tryDecodeBlobAudio(mainBlob);
  if ((!decodedAudio || decodedAudio.numberOfChannels === 0) && project.source.camBlob) {
    decodedAudio = await tryDecodeBlobAudio(project.source.camBlob);
  }

  let audioSupported = false;
  let audioChannels = 2;
  let audioSampleRate = 48000;
  if (decodedAudio && decodedAudio.numberOfChannels > 0 && typeof AudioEncoder !== 'undefined') {
    audioChannels = Math.min(2, decodedAudio.numberOfChannels);
    audioSampleRate = decodedAudio.sampleRate;
    try {
      const aacCheck = await AudioEncoder.isConfigSupported({
        codec: 'mp4a.40.2',
        sampleRate: audioSampleRate,
        numberOfChannels: audioChannels,
        bitrate: 128_000,
      });
      audioSupported = !!aacCheck.supported;
    } catch {
      audioSupported = false;
    }
  }

  const target = new ArrayBufferTarget();
  const muxer = new Muxer({
    target,
    video: {
      codec: 'avc',
      width: outWidth,
      height: outHeight,
    },
    ...(audioSupported
      ? {
          audio: {
            codec: 'aac',
            numberOfChannels: audioChannels,
            sampleRate: audioSampleRate,
          },
        }
      : {}),
    firstTimestampBehavior: 'offset',
    fastStart: 'in-memory',
  });

  // 2. Encode Audio offline first, then release PCM buffer immediately to keep RAM low
  if (audioSupported && decodedAudio) {
    let audioErr: Error | null = null;
    const audioEncoder = new AudioEncoder({
      output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
      error: (e) => {
        audioErr = e instanceof Error ? e : new Error(String(e));
      },
    });
    audioEncoder.configure({
      codec: 'mp4a.40.2',
      sampleRate: audioSampleRate,
      numberOfChannels: audioChannels,
      bitrate: 128_000,
    });

    const srcChannels: Float32Array[] = [];
    for (let ch = 0; ch < audioChannels; ch++) {
      srcChannels.push(decodedAudio.getChannelData(ch));
    }
    const maxSampleIdx = decodedAudio.length - 1;
    const chunkFrames = 1024;
    let outAudioFrameOffset = 0;

    for (const iv of intervals) {
      if (audioErr) break;
      const outIntervalSamples = Math.max(1, Math.round(((iv.end - iv.start) / iv.speed) * audioSampleRate));
      const startSrcSample = iv.start * audioSampleRate;

      for (let local = 0; local < outIntervalSamples; local += chunkFrames) {
        const count = Math.min(chunkFrames, outIntervalSamples - local);
        const planar = new Float32Array(audioChannels * count);

        for (let ch = 0; ch < audioChannels; ch++) {
          const src = srcChannels[ch];
          const destOffset = ch * count;
          for (let k = 0; k < count; k++) {
            const srcPos = Math.min(maxSampleIdx, Math.max(0, Math.round(startSrcSample + (local + k) * iv.speed)));
            planar[destOffset + k] = src[srcPos] || 0;
          }
        }

        const tsUs = Math.round((outAudioFrameOffset / audioSampleRate) * 1_000_000);
        const audioData = new AudioData({
          format: 'f32-planar',
          sampleRate: audioSampleRate,
          numberOfFrames: count,
          numberOfChannels: audioChannels,
          timestamp: tsUs,
          data: planar,
        });
        audioEncoder.encode(audioData);
        audioData.close();
        outAudioFrameOffset += count;

        if (audioEncoder.encodeQueueSize > 16) {
          await new Promise<void>((r) => setTimeout(r, 4));
        }
      }
    }

    await audioEncoder.flush();
    audioEncoder.close();
    decodedAudio = null; // Free PCM memory before video encoding
  }

  // 3. Setup Canvas & VideoEncoder
  const canvas = document.createElement('canvas');
  canvas.width = outWidth;
  canvas.height = outHeight;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) throw new Error('Canvas 2D context creation failed');

  let encoderError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => {
      encoderError = e instanceof Error ? e : new Error(String(e));
    },
  });

  videoEncoder.configure({
    codec: avcCodec,
    width: outWidth,
    height: outHeight,
    bitrate: videoBitrate,
    framerate: fps,
    hardwareAcceleration: 'prefer-hardware',
  });

  video.muted = true;
  if (camVideo) camVideo.muted = true;

  await seekVideoTo(video, intervals[0].start);
  video.playbackRate = intervals[0].speed;
  if (camVideo) {
    await seekVideoTo(camVideo, intervals[0].start);
    camVideo.playbackRate = intervals[0].speed;
  }

  onProgress({
    progress: 8,
    renderedSeconds: 0,
    totalSeconds: Math.round(totalDurationSec),
    stage: 'rendering',
  });

  await Promise.all([
    video.play(),
    camVideo ? camVideo.play().catch(() => {}) : Promise.resolve(),
  ]);

  const frameIntervalMs = 1000 / fps;
  const frameDurationUs = Math.round(1_000_000 / fps);
  const keyFrameEvery = fps * 2;
  let frameIndex = 0;
  let lastTimestampUs = -1;
  let lastProgressAt = performance.now();
  let lastCamWaitAt = 0;

  // Unthrottled Web Worker ticker so background tabs never stall to 1 FPS (1000ms setTimeout)
  let tickerWorker: Worker | null = null;
  let tickerUrl: string | null = null;
  let nextTickResolve: (() => void) | null = null;
  try {
    const tickerCode = `self.onmessage = (e) => { if (e.data === 'wait') setTimeout(() => self.postMessage('tick'), ${Math.max(4, Math.round(frameIntervalMs * 0.85))}); };`;
    tickerUrl = URL.createObjectURL(new Blob([tickerCode], { type: 'application/javascript' }));
    tickerWorker = new Worker(tickerUrl);
    tickerWorker.onmessage = () => {
      const res = nextTickResolve;
      nextTickResolve = null;
      res?.();
    };
  } catch {
    tickerWorker = null;
  }

  const waitNextTick = () =>
    new Promise<void>((r) => {
      if (tickerWorker) {
        nextTickResolve = r;
        tickerWorker.postMessage('wait');
      } else {
        setTimeout(r, Math.max(4, Math.round(frameIntervalMs * 0.85)));
      }
    });

  try {
    while (!encoderError) {
      if (signal?.aborted) {
        throw new DOMException('Export cancelled', 'AbortError');
      }
      let currentTime = video.currentTime;

      // Skip any cut segments cleanly
      for (const cut of cutSegments) {
        if (currentTime >= cut.start && currentTime < cut.end) {
          const nextIv = intervals.find((iv) => iv.end > cut.end + 0.01);
          const jumpTo = nextIv ? Math.max(nextIv.start, cut.end + 0.02) : trimEnd;
          video.pause();
          camVideo?.pause();
          await seekVideoTo(video, jumpTo);
          if (camVideo) await seekVideoTo(camVideo, jumpTo);
          currentTime = video.currentTime;
          if (currentTime < trimEnd - 0.04) {
            await Promise.all([
              video.play(),
              camVideo ? camVideo.play().catch(() => {}) : Promise.resolve(),
            ]);
          }
          break;
        }
      }

      if (video.ended || currentTime >= trimEnd - 0.04) {
        break;
      }

      // Match active speed segment
      const activeSpeed = speedSegments.find((s) => currentTime >= s.start && currentTime < s.end);
      const targetRate = activeSpeed ? Math.max(0.25, Math.min(8, activeSpeed.speed)) : 1.0;
      if (Math.abs(video.playbackRate - targetRate) > 0.01) video.playbackRate = targetRate;
      if (camVideo && Math.abs(camVideo.playbackRate - targetRate) > 0.01) camVideo.playbackRate = targetRate;

      // If camVideo falls behind by > 0.28s, pause screen briefly instead of seek-thrashing camVideo
      const nowMs = performance.now();
      if (
        camVideo &&
        !camVideo.ended &&
        !camVideo.seeking &&
        currentTime - camVideo.currentTime > 0.28 &&
        nowMs - lastCamWaitAt > 600
      ) {
        lastCamWaitAt = nowMs;
        video.pause();
        await new Promise<void>((r) => setTimeout(r, 90));
        if (!video.ended) await video.play().catch(() => {});
      }

      // Backpressure: pause decoders briefly if VideoEncoder queue builds up
      if (videoEncoder.encodeQueueSize > 8) {
        video.pause();
        camVideo?.pause();
        while (videoEncoder.encodeQueueSize > 3 && !encoderError) {
          await new Promise<void>((r) => setTimeout(r, 12));
        }
        if (!encoderError && !video.ended) {
          await Promise.all([
            video.play(),
            camVideo ? camVideo.play().catch(() => {}) : Promise.resolve(),
          ]);
        }
      }

      if (video.readyState >= 2) {
        drawCompositionScene({
          ctx,
          width: outWidth,
          height: outHeight,
          screenVideo: video,
          camVideo,
          currentTime,
          project,
          zoomSegments,
          metadata,
        });

        const rawTsUs = mapSourceTimeToOutputUs(currentTime, intervals);
        const tsUs =
          lastTimestampUs < 0
            ? Math.max(0, rawTsUs)
            : Math.min(lastTimestampUs + frameDurationUs * 2, Math.max(lastTimestampUs + 1000, rawTsUs));
        const durUs = clampFrameDurationUs(
          lastTimestampUs < 0 ? frameDurationUs : tsUs - lastTimestampUs,
          frameDurationUs * 2,
          frameDurationUs
        );
        lastTimestampUs = tsUs;

        const frame = new VideoFrame(canvas, { timestamp: tsUs, duration: durUs });
        videoEncoder.encode(frame, { keyFrame: frameIndex % keyFrameEvery === 0 });
        frame.close();
        frameIndex++;
      }

      if (nowMs - lastProgressAt > 250) {
        lastProgressAt = nowMs;
        const renderedSec = lastTimestampUs > 0 ? lastTimestampUs / 1_000_000 : 0;
        const prog = Math.min(94, Math.round((renderedSec / totalDurationSec) * 86) + 8);
        onProgress({
          progress: prog,
          renderedSeconds: Math.round(renderedSec),
          totalSeconds: Math.round(totalDurationSec),
          stage: 'rendering',
        });
      }

      await waitNextTick();
    }

    if (encoderError) throw encoderError;

    video.pause();
    camVideo?.pause();

    onProgress({
      progress: 96,
      renderedSeconds: Math.round(totalDurationSec),
      totalSeconds: Math.round(totalDurationSec),
      stage: 'finalizing',
    });

    await videoEncoder.flush();
    videoEncoder.close();
    muxer.finalize();

    const finalBlob = new Blob([target.buffer], { type: 'video/mp4' });
    onProgress({
      progress: 100,
      renderedSeconds: Math.round(totalDurationSec),
      totalSeconds: Math.round(totalDurationSec),
      stage: 'done',
    });

    return finalBlob;
  } catch (err) {
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // ignore
    }
    throw err;
  } finally {
    if (tickerWorker) {
      try {
        tickerWorker.terminate();
      } catch {}
    }
    if (tickerUrl) {
      URL.revokeObjectURL(tickerUrl);
    }
  }
}

export async function renderProjectToVideo(
  project: Project,
  options: ExportOptions,
  onProgress: (prog: ExportProgress) => void,
  signal?: AbortSignal
): Promise<Blob> {
  onProgress({
    progress: 0,
    renderedSeconds: 0,
    totalSeconds: project.source.duration,
    stage: 'preparing',
  });

  const decoderHost = createDomDecoderHost();
  const mainBlob = project.source.screenBlob || project.source.videoBlob;
  const video = document.createElement('video');
  const videoUrl = URL.createObjectURL(mainBlob);
  video.src = videoUrl;
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  decoderHost.appendChild(video);

  let camVideo: HTMLVideoElement | null = null;
  let camVideoUrl: string | null = null;
  if (project.source.camBlob) {
    camVideo = document.createElement('video');
    camVideoUrl = URL.createObjectURL(project.source.camBlob);
    camVideo.src = camVideoUrl;
    camVideo.muted = true;
    camVideo.playsInline = true;
    camVideo.preload = 'auto';
    decoderHost.appendChild(camVideo);
  }

  const cleanup = () => {
    try {
      video.pause();
      camVideo?.pause();
    } catch {
      // ignore
    }
    URL.revokeObjectURL(videoUrl);
    if (camVideoUrl) URL.revokeObjectURL(camVideoUrl);
    decoderHost.remove();
  };

  try {
    await waitForCanPlay(video, 'Failed to load screen video source for export');
    if (camVideo) {
      const camOk = await waitForCanPlay(camVideo);
      if (!camOk) camVideo = null;
    }

    const srcWidth = video.videoWidth || project.source.width || 1920;
    const srcHeight = video.videoHeight || project.source.height || 1080;
    const { outWidth, outHeight } = computeExportDimensions(
      srcWidth,
      srcHeight,
      options,
      project.appearance.aspectRatio
    );

    const trimStart = project.source.trimStart ?? 0;
    const trimEnd = project.source.trimEnd ?? project.source.duration;
    const { totalDurationSec: expectedOutSec } = buildActiveTimelineIntervals(
      trimStart,
      trimEnd,
      extractCutSegments(project.timeline),
      extractSpeedSegments(project.timeline)
    );

    const validateAndReturnMp4 = async (blob: Blob): Promise<Blob> => {
      const check = await validateExportedMp4Blob(blob, expectedOutSec);
      console.info('[Export Validation]', check.stats);
      if (!check.valid) {
        throw new Error(`Exported MP4 failed timing validation: ${check.errors.join(' ')}`);
      }
      return blob;
    };

    // Fast-path 1: Dedicated Export Web Worker (mp4box demux -> VideoDecoder/OffscreenCanvas -> VideoEncoder -> OPFS)
    // Uses Mode A lossless stream-copy when only trimming/cutting, or Mode B faster-than-realtime GPU re-render
    if (
      options.format === 'mp4' &&
      mainBlob.type.toLowerCase().includes('mp4') &&
      (!project.source.camBlob || project.appearance.cameraHidden)
    ) {
      try {
        const workerOut = await runOfflineWorkerMp4Export(
          project,
          mainBlob,
          outWidth,
          outHeight,
          options,
          onProgress,
          signal
        );
        if (workerOut && workerOut.size > 0) {
          await validateAndReturnMp4(workerOut);
          cleanup();
          return workerOut;
        }
      } catch (workerErr) {
        if ((workerErr as Error)?.name === 'AbortError' || signal?.aborted) {
          throw workerErr;
        }
        console.warn('Offline export worker failed, falling back to single-pass WebCodecs:', workerErr);
      }
    }

    // Fast-path 2: Single-pass WebCodecs MP4 (handles WebM sources & dual-track camBlob compositing)
    if (options.format === 'mp4') {
      try {
        const webCodecsBlob = await renderWithWebCodecsMp4(
          project,
          options,
          video,
          camVideo,
          mainBlob,
          outWidth,
          outHeight,
          onProgress,
          signal
        );
        if (webCodecsBlob && webCodecsBlob.size > 0) {
          await validateAndReturnMp4(webCodecsBlob);
          cleanup();
          return webCodecsBlob;
        }
      } catch (wcErr) {
        if ((wcErr as Error)?.name === 'AbortError' || signal?.aborted) {
          throw wcErr;
        }
        console.warn('WebCodecs single-pass export failed, falling back to MediaRecorder:', wcErr);
      }
    }

    // Fallback: DOM-mounted MediaRecorder export (for WebM or browsers without WebCodecs)
    return await new Promise<Blob>(async (resolve, reject) => {
      try {
        video.muted = false;
        video.volume = 1.0;

        const canvas = document.createElement('canvas');
        canvas.width = outWidth;
        canvas.height = outHeight;
        const ctx = canvas.getContext('2d', { alpha: false });
        if (!ctx) throw new Error('Canvas 2D context creation failed');

        const fps = options.fps || 60;
        const canvasStream = canvas.captureStream(fps);

        const audioCtx = new (window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        const audioDest = audioCtx.createMediaStreamDestination();
        const audioSource = audioCtx.createMediaElementSource(video);
        audioSource.connect(audioDest);

        const audioTracks = audioDest.stream.getAudioTracks();
        if (audioTracks.length > 0) {
          canvasStream.addTrack(audioTracks[0]);
        }

        const mimeType =
          options.format === 'mp4' && MediaRecorder.isTypeSupported('video/mp4;codecs=avc1,mp4a.40.2')
            ? 'video/mp4;codecs=avc1,mp4a.40.2'
            : MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
            ? 'video/webm;codecs=vp9,opus'
            : 'video/webm';

        const recorder = new MediaRecorder(canvasStream, {
          mimeType,
          videoBitsPerSecond: (options.bitrateMbps || 12) * 1000000,
        });

        const chunks: Blob[] = [];
        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };

        const zoomSegments = extractZoomSegments(project.timeline);
        const cutSegments = extractCutSegments(project.timeline);
        const speedSegments = extractSpeedSegments(project.timeline);
        const metadata = project.metadata || { cursor: [], clicks: [], keyboard: [], bookmarks: [] };

        const trimStart = project.source.trimStart ?? 0;
        const trimEnd = project.source.trimEnd ?? project.source.duration;
        const { totalDurationSec } = buildActiveTimelineIntervals(
          trimStart,
          trimEnd,
          cutSegments,
          speedSegments
        );

        recorder.start(500);

        onProgress({
          progress: 5,
          renderedSeconds: 0,
          totalSeconds: Math.round(totalDurationSec),
          stage: 'rendering',
        });

        await seekVideoTo(video, trimStart);
        video.playbackRate = 1.0;
        if (camVideo) {
          await seekVideoTo(camVideo, trimStart);
          camVideo.playbackRate = 1.0;
        }

        await Promise.all([
          video.play(),
          camVideo ? camVideo.play().catch(() => {}) : Promise.resolve(),
        ]);

        let isCancelled = false;
        let lastCheckTime = performance.now();
        let lastCamSeekAt = 0;

        const finishExport = async () => {
          isCancelled = true;
          video.pause();
          camVideo?.pause();

          onProgress({
            progress: 96,
            renderedSeconds: Math.round(totalDurationSec),
            totalSeconds: Math.round(totalDurationSec),
            stage: 'finalizing',
          });

          recorder.onstop = async () => {
            audioCtx.close().catch(() => {});

            let finalBlob = new Blob(chunks, { type: mimeType });
            if (finalBlob.type.includes('webm')) {
              try {
                finalBlob = await fixWebmDuration(finalBlob, totalDurationSec * 1000);
              } catch {
                // ignore
              }
            }

            if (options.format === 'mp4' && !finalBlob.type.includes('mp4')) {
              onProgress({
                progress: 98,
                renderedSeconds: Math.round(totalDurationSec),
                totalSeconds: Math.round(totalDurationSec),
                stage: 'finalizing',
              });
              finalBlob = await convertWebmToMp4(finalBlob, {
                fps: options.fps,
                bitrateMbps: options.bitrateMbps,
                bitrateMode: 'variable',
              });
              if (!finalBlob.type.includes('mp4')) {
                throw new Error('MP4 export could not be produced in this browser. Try WebM format instead.');
              }
            }

            onProgress({
              progress: 100,
              renderedSeconds: Math.round(totalDurationSec),
              totalSeconds: Math.round(totalDurationSec),
              stage: 'done',
            });

            cleanup();
            resolve(finalBlob);
          };

          try {
            recorder.stop();
          } catch {
            const finalBlob = new Blob(chunks, { type: mimeType });
            cleanup();
            resolve(finalBlob);
          }
        };

        const renderFrame = () => {
          if (isCancelled) return;
          if (signal?.aborted) {
            isCancelled = true;
            video.pause();
            camVideo?.pause();
            try {
              recorder.onstop = null;
              recorder.stop();
            } catch {}
            audioCtx.close().catch(() => {});
            cleanup();
            reject(new DOMException('Export cancelled', 'AbortError'));
            return;
          }
          let currentTime = video.currentTime;

          const activeSpeed = speedSegments.find((s) => currentTime >= s.start && currentTime < s.end);
          const targetRate = activeSpeed ? Math.max(0.25, Math.min(8, activeSpeed.speed)) : 1.0;
          if (Math.abs(video.playbackRate - targetRate) > 0.01) video.playbackRate = targetRate;
          if (camVideo && Math.abs(camVideo.playbackRate - targetRate) > 0.01) camVideo.playbackRate = targetRate;

          for (const cut of cutSegments) {
            if (currentTime >= cut.start && currentTime < cut.end) {
              const jumpTarget = cut.end + 0.05;
              video.currentTime = jumpTarget;
              if (camVideo) {
                camVideo.currentTime = jumpTarget;
                lastCamSeekAt = performance.now();
              }
              currentTime = jumpTarget;
              break;
            }
          }

          if (camVideo && !camVideo.ended && !camVideo.seeking) {
            const drift = Math.abs(currentTime - camVideo.currentTime);
            const nowMs = performance.now();
            if (drift > 0.45 && nowMs - lastCamSeekAt > 1500) {
              camVideo.currentTime = currentTime;
              lastCamSeekAt = nowMs;
            }
          }

          if (video.ended || currentTime >= trimEnd - 0.05) {
            finishExport();
            return;
          }

          drawCompositionScene({
            ctx,
            width: outWidth,
            height: outHeight,
            screenVideo: video,
            camVideo,
            currentTime,
            project,
            zoomSegments,
            metadata,
          });

          const now = performance.now();
          if (now - lastCheckTime > 250) {
            lastCheckTime = now;
            const prog = Math.min(95, Math.round((currentTime / project.source.duration) * 90) + 5);
            onProgress({
              progress: prog,
              renderedSeconds: Math.round(currentTime),
              totalSeconds: Math.round(project.source.duration),
              stage: 'rendering',
            });
          }

          if (typeof document !== 'undefined' && document.hidden) {
            setTimeout(renderFrame, Math.round(1000 / Math.min(30, fps)));
          } else {
            requestAnimationFrame(renderFrame);
          }
        };

        requestAnimationFrame(renderFrame);
      } catch (err) {
        cleanup();
        reject(err);
      }
    });
  } catch (err: unknown) {
    cleanup();
    const msg = (err as Error)?.message || 'Export rendering failed';
    onProgress({
      progress: 0,
      renderedSeconds: 0,
      totalSeconds: project.source.duration,
      stage: 'error',
      errorMessage: msg,
    });
    throw err;
  }
}
