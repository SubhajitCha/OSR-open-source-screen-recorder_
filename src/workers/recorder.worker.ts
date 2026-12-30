import { Muxer, ArrayBufferTarget } from 'mp4-muxer';
import type { CompositionLayout, PipConfig, RecorderBackgroundConfig } from '../types';

export interface WorkerInitMessage {
  type: 'init';
  canvas: OffscreenCanvas;
  width: number;
  height: number;
  fps: number;
  bitrate: number;
  codec: string;
  screenReadable: ReadableStream<VideoFrame>;
  camReadable?: ReadableStream<VideoFrame>;
  audioReadable?: ReadableStream<AudioData>;
  audioSampleRate: number;
  audioChannels: number;
  layout: CompositionLayout;
  pipConfig: PipConfig;
  background: RecorderBackgroundConfig;
}

export type WorkerControlMessage =
  | WorkerInitMessage
  | { type: 'pause' }
  | { type: 'resume' }
  | { type: 'stop' }
  | { type: 'update-pip'; pipConfig: PipConfig; layout?: CompositionLayout };

let offscreen: OffscreenCanvas | null = null;
let ctx: OffscreenCanvasRenderingContext2D | null = null;
let videoEncoder: VideoEncoder | null = null;
let audioEncoder: AudioEncoder | null = null;
let muxer: Muxer<ArrayBufferTarget> | null = null;
let target: ArrayBufferTarget | null = null;

let screenReader: ReadableStreamDefaultReader<VideoFrame> | null = null;
let camReader: ReadableStreamDefaultReader<VideoFrame> | null = null;
let audioReader: ReadableStreamDefaultReader<AudioData> | null = null;

let latestScreenFrame: VideoFrame | null = null;
let latestCamFrame: VideoFrame | null = null;
let renderTimer: ReturnType<typeof setInterval> | null = null;

let isStopping = false;
let isPaused = false;
let startTimeUs: number | null = null;
let pausedAtUs = 0;
let totalPausedUs = 0;
let lastVideoTimestampUs = -1;
let lastAudioTimestampUs = -1;
let frameCounter = 0;
let keyFrameInterval = 60;

let stageWidth = 1920;
let stageHeight = 1080;
let activeLayout: CompositionLayout = 'overlay';
let activePip: PipConfig = {
  enabled: true,
  position: 'bottom-right',
  size: 'medium',
  shape: 'rounded',
  mirror: true,
  borderWidth: 0,
  borderColor: '#ffffff',
};
let activeBg: RecorderBackgroundConfig = {
  type: 'solid',
  value: '#090d16',
  padding: 0,
  borderRadius: 16,
};

function getOrInitStartTimeUs(): number {
  if (startTimeUs === null) {
    startTimeUs = Math.round(performance.now() * 1000);
  }
  return startTimeUs;
}

function getMonotonicMediaUs(): number {
  const origin = getOrInitStartTimeUs();
  const nowUs = Math.round(performance.now() * 1000);
  return Math.max(0, nowUs - origin - totalPausedUs);
}

function drawRoundedRect(
  c: OffscreenCanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w / 2, h / 2);
  c.moveTo(x + rad, y);
  c.arcTo(x + w, y, x + w, y + h, rad);
  c.arcTo(x + w, y + h, x, y + h, rad);
  c.arcTo(x, y + h, x, y, rad);
  c.arcTo(x, y, x + w, y, rad);
  c.closePath();
}

function drawBackground(c: OffscreenCanvasRenderingContext2D, w: number, h: number) {
  if (activeBg.type === 'solid' && activeBg.value) {
    c.fillStyle = activeBg.value;
    c.fillRect(0, 0, w, h);
    return;
  }
  // Subtle dark slate backdrop for gradient/image presets inside worker
  const grad = c.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, '#0f172a');
  grad.addColorStop(1, '#1e293b');
  c.fillStyle = grad;
  c.fillRect(0, 0, w, h);
}

function fitContain(srcW: number, srcH: number, boxX: number, boxY: number, boxW: number, boxH: number) {
  const srcRatio = srcW / Math.max(1, srcH);
  const boxRatio = boxW / Math.max(1, boxH);
  let w = boxW;
  let h = boxH;
  if (srcRatio > boxRatio) {
    h = boxW / srcRatio;
  } else {
    w = boxH * srcRatio;
  }
  return {
    x: boxX + (boxW - w) / 2,
    y: boxY + (boxH - h) / 2,
    w,
    h,
  };
}

function drawCameraOverlay(c: OffscreenCanvasRenderingContext2D, cam: VideoFrame, w: number, h: number) {
  const rawSize =
    typeof activePip.size === 'number'
      ? activePip.size
      : activePip.size === 'large'
      ? 32
      : activePip.size === 'small'
      ? 16
      : 22;
  const sizePct = Math.max(10, Math.min(45, rawSize)) / 100;
  const camW = Math.round(w * sizePct);
  const camAspect =
    activePip.shape === 'circle' || activePip.shape === 'square'
      ? 1
      : (cam.displayWidth || 16) / Math.max(1, cam.displayHeight || 9);
  const camH = Math.round(camW / camAspect);

  const margin = activeLayout === 'overlay' ? 0 : Math.round(Math.min(w, h) * 0.035);
  let x = w - camW - margin;
  let y = h - camH - margin;

  if (activePip.position === 'custom' && activePip.customX !== undefined && activePip.customY !== undefined) {
    x = Math.round((activePip.customX / 100) * w);
    y = Math.round((activePip.customY / 100) * h);
  } else if (activePip.position === 'top-left') {
    x = margin;
    y = margin;
  } else if (activePip.position === 'top-right') {
    x = w - camW - margin;
    y = margin;
  } else if (activePip.position === 'bottom-left') {
    x = margin;
    y = h - camH - margin;
  } else if ((activePip.position as string) === 'bottom-center' || activeLayout === 'bottom-center') {
    x = Math.round((w - camW) / 2);
    y = h - camH - margin;
  }

  const radius =
    activePip.shape === 'circle'
      ? Math.min(camW, camH) / 2
      : activePip.shape === 'square'
      ? 0
      : Math.round(Math.min(camW, camH) * 0.12);

  c.save();
  c.beginPath();
  if (activePip.shape === 'circle') {
    c.arc(x + camW / 2, y + camH / 2, Math.min(camW, camH) / 2, 0, Math.PI * 2);
  } else {
    drawRoundedRect(c, x, y, camW, camH, radius);
  }
  c.clip();

  // Object-cover crop for camera frame
  const srcW = cam.displayWidth || 1280;
  const srcH = cam.displayHeight || 720;
  const srcRatio = srcW / Math.max(1, srcH);
  const dstRatio = camW / Math.max(1, camH);
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  if (srcRatio > dstRatio) {
    sw = Math.round(srcH * dstRatio);
    sx = Math.round((srcW - sw) / 2);
  } else {
    sh = Math.round(srcW / dstRatio);
    sy = Math.round((srcH - sh) / 2);
  }

  if (activePip.mirror) {
    c.translate(x + camW, y);
    c.scale(-1, 1);
    c.drawImage(cam, sx, sy, sw, sh, 0, 0, camW, camH);
  } else {
    c.drawImage(cam, sx, sy, sw, sh, x, y, camW, camH);
  }
  c.restore();

  // Optional camera border
  if ((activePip.borderWidth ?? 0) > 0) {
    c.save();
    c.strokeStyle = activePip.borderColor || '#ffffff';
    c.lineWidth = activePip.borderWidth || 2;
    c.beginPath();
    if (activePip.shape === 'circle') {
      c.arc(x + camW / 2, y + camH / 2, Math.min(camW, camH) / 2, 0, Math.PI * 2);
    } else {
      drawRoundedRect(c, x, y, camW, camH, radius);
    }
    c.stroke();
    c.restore();
  }
}

function compositeAndEncodeFrame() {
  if (isStopping || isPaused || !offscreen || !ctx || !videoEncoder) return;
  if (!latestScreenFrame && !latestCamFrame) return;
  if (videoEncoder.state !== 'configured' || videoEncoder.encodeQueueSize > 8) return;

  const w = stageWidth;
  const h = stageHeight;

  if (activeLayout === 'overlay' || activeLayout === 'screen') {
    ctx.fillStyle = '#090a0f';
    ctx.fillRect(0, 0, w, h);
  } else {
    drawBackground(ctx, w, h);
  }

  if (latestScreenFrame) {
    const srcW = latestScreenFrame.displayWidth || w;
    const srcH = latestScreenFrame.displayHeight || h;
    if (activeLayout === 'split' && latestCamFrame) {
      const pad = Math.round(w * 0.025);
      const gap = Math.round(w * 0.015);
      const camBoxW = Math.round((w - pad * 2 - gap) * 0.28);
      const scrBoxW = w - pad * 2 - gap - camBoxW;

      const camRect = fitContain(
        latestCamFrame.displayWidth || 1280,
        latestCamFrame.displayHeight || 720,
        pad,
        pad,
        camBoxW,
        h - pad * 2
      );
      ctx.save();
      ctx.beginPath();
      drawRoundedRect(ctx, camRect.x, camRect.y, camRect.w, camRect.h, 16);
      ctx.clip();
      if (activePip.mirror) {
        ctx.translate(camRect.x + camRect.w, camRect.y);
        ctx.scale(-1, 1);
        ctx.drawImage(latestCamFrame, 0, 0, camRect.w, camRect.h);
      } else {
        ctx.drawImage(latestCamFrame, camRect.x, camRect.y, camRect.w, camRect.h);
      }
      ctx.restore();

      const scrRect = fitContain(srcW, srcH, pad + camBoxW + gap, pad, scrBoxW, h - pad * 2);
      ctx.save();
      ctx.beginPath();
      drawRoundedRect(ctx, scrRect.x, scrRect.y, scrRect.w, scrRect.h, 16);
      ctx.clip();
      ctx.drawImage(latestScreenFrame, scrRect.x, scrRect.y, scrRect.w, scrRect.h);
      ctx.restore();
    } else {
      const margin =
        activeLayout === 'spaced-far'
          ? Math.round(Math.min(w, h) * 0.12)
          : activeLayout === 'framed' || activeLayout === 'bottom-center'
          ? Math.round(Math.min(w, h) * 0.06)
          : 0;
      const scrRect = fitContain(srcW, srcH, margin, margin, w - margin * 2, h - margin * 2);
      if (margin > 0) {
        ctx.save();
        ctx.beginPath();
        drawRoundedRect(ctx, scrRect.x, scrRect.y, scrRect.w, scrRect.h, 16);
        ctx.clip();
        ctx.drawImage(latestScreenFrame, scrRect.x, scrRect.y, scrRect.w, scrRect.h);
        ctx.restore();
      } else {
        ctx.drawImage(latestScreenFrame, scrRect.x, scrRect.y, scrRect.w, scrRect.h);
      }

      if (latestCamFrame && activeLayout !== 'screen') {
        drawCameraOverlay(ctx, latestCamFrame, w, h);
      }
    }
  } else if (latestCamFrame) {
    // Camera-only mode
    const camRect = fitContain(
      latestCamFrame.displayWidth || 1280,
      latestCamFrame.displayHeight || 720,
      0,
      0,
      w,
      h
    );
    if (activePip.mirror) {
      ctx.save();
      ctx.translate(camRect.x + camRect.w, camRect.y);
      ctx.scale(-1, 1);
      ctx.drawImage(latestCamFrame, 0, 0, camRect.w, camRect.h);
      ctx.restore();
    } else {
      ctx.drawImage(latestCamFrame, camRect.x, camRect.y, camRect.w, camRect.h);
    }
  }

  const tsUs = Math.max(lastVideoTimestampUs + 1000, getMonotonicMediaUs());
  lastVideoTimestampUs = tsUs;

  const composed = new VideoFrame(offscreen, { timestamp: tsUs });
  try {
    videoEncoder.encode(composed, { keyFrame: frameCounter % keyFrameInterval === 0 });
    frameCounter++;
  } finally {
    composed.close();
  }
}

async function pumpScreenFrames(reader: ReadableStreamDefaultReader<VideoFrame>) {
  try {
    while (!isStopping) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      if (latestScreenFrame) {
        latestScreenFrame.close();
      }
      latestScreenFrame = value;
    }
  } catch {
    // Stream closed on stop
  }
}

async function pumpCamFrames(reader: ReadableStreamDefaultReader<VideoFrame>) {
  try {
    while (!isStopping) {
      const { value, done } = await reader.read();
      if (done || !value) break;
      if (latestCamFrame) {
        latestCamFrame.close();
      }
      latestCamFrame = value;
    }
  } catch {
    // Stream closed on stop
  }
}

async function pumpAudioFrames(reader: ReadableStreamDefaultReader<AudioData>) {
  try {
    while (!isStopping) {
      const { value, done } = await reader.read();
      if (done || !value) break;

      if (isPaused || !audioEncoder || audioEncoder.state !== 'configured') {
        value.close();
        continue;
      }

      const tsUs = Math.max(lastAudioTimestampUs + 1, getMonotonicMediaUs());
      lastAudioTimestampUs = tsUs;

      // Re-stamp AudioData onto the shared monotonic master clock
      const numFrames = value.numberOfFrames;
      const numChannels = value.numberOfChannels;
      const format = value.format || 'f32-planar';
      const totalBytes = value.allocationSize({ planeIndex: 0 }) * (format.endsWith('-planar') ? numChannels : 1);
      const buffer = new ArrayBuffer(totalBytes);

      if (format.endsWith('-planar')) {
        let offset = 0;
        for (let ch = 0; ch < numChannels; ch++) {
          const planeSize = value.allocationSize({ planeIndex: ch });
          value.copyTo(new Uint8Array(buffer, offset, planeSize), { planeIndex: ch });
          offset += planeSize;
        }
      } else {
        value.copyTo(buffer, { planeIndex: 0 });
      }

      const syncedAudio = new AudioData({
        format,
        sampleRate: value.sampleRate,
        numberOfFrames: numFrames,
        numberOfChannels: numChannels,
        timestamp: tsUs,
        data: buffer,
      });

      value.close();
      try {
        audioEncoder.encode(syncedAudio);
      } finally {
        syncedAudio.close();
      }
    }
  } catch {
    // Stream closed on stop
  }
}

async function handleStop() {
  if (isStopping) return;
  isStopping = true;

  if (renderTimer !== null) {
    clearInterval(renderTimer);
    renderTimer = null;
  }

  await Promise.allSettled([
    screenReader?.cancel(),
    camReader?.cancel(),
    audioReader?.cancel(),
  ]);

  if (latestScreenFrame) {
    latestScreenFrame.close();
    latestScreenFrame = null;
  }
  if (latestCamFrame) {
    latestCamFrame.close();
    latestCamFrame = null;
  }

  try {
    if (videoEncoder && videoEncoder.state === 'configured') {
      await videoEncoder.flush();
    }
  } catch (err) {
    self.postMessage({ type: 'error', error: err instanceof Error ? err.message : String(err) });
  }

  try {
    if (audioEncoder && audioEncoder.state === 'configured') {
      await audioEncoder.flush();
    }
  } catch (err) {
    self.postMessage({ type: 'error', error: err instanceof Error ? err.message : String(err) });
  }

  try {
    if (videoEncoder && videoEncoder.state !== 'closed') videoEncoder.close();
    if (audioEncoder && audioEncoder.state !== 'closed') audioEncoder.close();
  } catch {
    // ignore
  }

  if (muxer && target) {
    muxer.finalize();
    const outBuffer = target.buffer;
    (self as unknown as { postMessage: (msg: unknown, transfer: Transferable[]) => void }).postMessage(
      { type: 'complete', buffer: outBuffer },
      [outBuffer]
    );
  } else {
    self.postMessage({ type: 'error', error: 'Muxer was not initialized.' });
  }
}

self.addEventListener('message', async (event: MessageEvent<WorkerControlMessage>) => {
  const msg = event.data;

  if (msg.type === 'pause') {
    if (!isPaused) {
      isPaused = true;
      pausedAtUs = Math.round(performance.now() * 1000);
    }
    return;
  }

  if (msg.type === 'resume') {
    if (isPaused) {
      const nowUs = Math.round(performance.now() * 1000);
      totalPausedUs += Math.max(0, nowUs - pausedAtUs);
      pausedAtUs = 0;
      isPaused = false;
    }
    return;
  }

  if (msg.type === 'update-pip') {
    activePip = msg.pipConfig;
    if (msg.layout) activeLayout = msg.layout;
    return;
  }

  if (msg.type === 'stop') {
    await handleStop();
    return;
  }

  if (msg.type === 'init') {
    try {
      offscreen = msg.canvas;
      stageWidth = msg.width;
      stageHeight = msg.height;
      offscreen.width = stageWidth;
      offscreen.height = stageHeight;
      ctx = offscreen.getContext('2d', { alpha: false });
      if (!ctx) throw new Error('Failed to create 2D context on OffscreenCanvas');

      activeLayout = msg.layout;
      activePip = msg.pipConfig;
      activeBg = msg.background;
      keyFrameInterval = Math.max(msg.fps * 2, 30);

      const hasAudio = Boolean(msg.audioReadable);
      target = new ArrayBufferTarget();
      muxer = new Muxer({
        target,
        video: {
          codec: 'avc',
          width: stageWidth,
          height: stageHeight,
        },
        ...(hasAudio
          ? {
              audio: {
                codec: 'aac',
                numberOfChannels: msg.audioChannels,
                sampleRate: msg.audioSampleRate,
              },
            }
          : {}),
        firstTimestampBehavior: 'offset',
        fastStart: 'in-memory',
      });

      videoEncoder = new VideoEncoder({
        output: (chunk, meta) => muxer?.addVideoChunk(chunk, meta),
        error: (err) => {
          self.postMessage({ type: 'error', error: err.message || 'VideoEncoder error' });
        },
      });
      videoEncoder.configure({
        codec: msg.codec,
        width: stageWidth,
        height: stageHeight,
        bitrate: msg.bitrate,
        framerate: msg.fps,
        hardwareAcceleration: 'prefer-hardware',
      });

      if (hasAudio && msg.audioReadable) {
        audioEncoder = new AudioEncoder({
          output: (chunk, meta) => muxer?.addAudioChunk(chunk, meta),
          error: (err) => {
            self.postMessage({ type: 'error', error: err.message || 'AudioEncoder error' });
          },
        });
        audioEncoder.configure({
          codec: 'mp4a.40.2',
          sampleRate: msg.audioSampleRate,
          numberOfChannels: msg.audioChannels,
          bitrate: 128_000,
        });
      }

      screenReader = msg.screenReadable.getReader();
      pumpScreenFrames(screenReader);

      if (msg.camReadable) {
        camReader = msg.camReadable.getReader();
        pumpCamFrames(camReader);
      }

      if (msg.audioReadable) {
        audioReader = msg.audioReadable.getReader();
        pumpAudioFrames(audioReader);
      }

      const intervalMs = Math.max(16, Math.round(1000 / Math.max(15, msg.fps)));
      renderTimer = setInterval(compositeAndEncodeFrame, intervalMs);
      self.postMessage({ type: 'ready' });
    } catch (err) {
      self.postMessage({
        type: 'error',
        error: err instanceof Error ? err.message : 'Worker initialization failed',
      });
    }
  }
});
