import type { CompositionLayout, PipConfig, RecorderBackgroundConfig } from '../types';

export interface WorkerRecorderStartOptions {
  width: number;
  height: number;
  fps: number;
  bitrateMbps: number;
  screenTrack: MediaStreamTrack | null;
  camTrack: MediaStreamTrack | null;
  audioTrack: MediaStreamTrack | null;
  layout: CompositionLayout;
  pipConfig: PipConfig;
  background: RecorderBackgroundConfig;
  onError?: (err: Error) => void;
}

type TrackProcessorCtor = new <T = VideoFrame | AudioData>(init: {
  track: MediaStreamTrack;
}) => { readable: ReadableStream<T> };

function getTrackProcessor(): TrackProcessorCtor | null {
  const g = globalThis as unknown as { MediaStreamTrackProcessor?: TrackProcessorCtor };
  return typeof g.MediaStreamTrackProcessor === 'function' ? g.MediaStreamTrackProcessor : null;
}

export async function isWebCodecsWorkerSupported(
  width = 1920,
  height = 1080,
  fps = 30
): Promise<{ supported: boolean; codec: string | null }> {
  if (
    typeof window === 'undefined' ||
    typeof Worker === 'undefined' ||
    typeof VideoEncoder === 'undefined' ||
    typeof VideoFrame === 'undefined' ||
    !getTrackProcessor() ||
    typeof HTMLCanvasElement === 'undefined' ||
    !('transferControlToOffscreen' in HTMLCanvasElement.prototype)
  ) {
    return { supported: false, codec: null };
  }

  const candidates = ['avc1.4d0033', 'avc1.4d002a', 'avc1.42001f'];
  for (const codec of candidates) {
    try {
      const check = await VideoEncoder.isConfigSupported({
        codec,
        width: Math.max(2, width - (width % 2)),
        height: Math.max(2, height - (height % 2)),
        bitrate: 8_000_000,
        framerate: fps,
        hardwareAcceleration: 'prefer-hardware',
      });
      if (check.supported) {
        return { supported: true, codec };
      }
    } catch {
      // try next codec
    }
  }

  return { supported: false, codec: null };
}

export class RecorderWorkerController {
  private worker: Worker | null = null;
  private stopPromise: Promise<Blob> | null = null;

  public async start(options: WorkerRecorderStartOptions): Promise<void> {
    const Processor = getTrackProcessor();
    if (!Processor) {
      throw new Error('MediaStreamTrackProcessor is not supported in this browser.');
    }

    const evenW = Math.max(2, options.width - (options.width % 2));
    const evenH = Math.max(2, options.height - (options.height % 2));
    const fps = Math.max(15, Math.min(60, options.fps || 30));
    const { supported, codec } = await isWebCodecsWorkerSupported(evenW, evenH, fps);
    if (!supported || !codec) {
      throw new Error('Hardware H.264 WebCodecs encoding is not supported at this resolution.');
    }

    const primaryVideoTrack = options.screenTrack || options.camTrack;
    if (!primaryVideoTrack) {
      throw new Error('No live video track available for WebCodecs worker.');
    }

    const canvas = document.createElement('canvas');
    canvas.width = evenW;
    canvas.height = evenH;
    const offscreen = canvas.transferControlToOffscreen();

    const screenProc = new Processor<VideoFrame>({ track: primaryVideoTrack });
    const screenReadable = screenProc.readable;
    const transferables: Transferable[] = [offscreen, screenReadable as unknown as Transferable];

    let camReadable: ReadableStream<VideoFrame> | undefined;
    if (options.screenTrack && options.camTrack) {
      const camProc = new Processor<VideoFrame>({ track: options.camTrack });
      camReadable = camProc.readable;
      transferables.push(camReadable as unknown as Transferable);
    }

    let audioReadable: ReadableStream<AudioData> | undefined;
    let audioSampleRate = 48000;
    let audioChannels = 1;
    if (options.audioTrack && typeof AudioEncoder !== 'undefined') {
      const settings = options.audioTrack.getSettings();
      audioSampleRate = settings.sampleRate || 48000;
      audioChannels = Math.min(2, Math.max(1, settings.channelCount || 1));
      try {
        const aac = await AudioEncoder.isConfigSupported({
          codec: 'mp4a.40.2',
          sampleRate: audioSampleRate,
          numberOfChannels: audioChannels,
          bitrate: 128_000,
        });
        if (aac.supported) {
          const audioProc = new Processor<AudioData>({ track: options.audioTrack });
          audioReadable = audioProc.readable;
          transferables.push(audioReadable as unknown as Transferable);
        }
      } catch {
        audioReadable = undefined;
      }
    }

    this.worker = new Worker(new URL('../workers/recorder.worker.ts', import.meta.url), {
      type: 'module',
    });

    await new Promise<void>((resolve, reject) => {
      if (!this.worker) {
        reject(new Error('Worker creation failed'));
        return;
      }

      const onMessage = (e: MessageEvent) => {
        if (e.data?.type === 'ready') {
          this.worker?.removeEventListener('message', onMessage);
          resolve();
        } else if (e.data?.type === 'error') {
          this.worker?.removeEventListener('message', onMessage);
          const err = new Error(e.data.error || 'Worker initialization failed');
          options.onError?.(err);
          reject(err);
        }
      };

      this.worker.addEventListener('message', onMessage);
      this.worker.addEventListener('error', (e) => {
        const err = new Error(e.message || 'Recorder worker crashed');
        options.onError?.(err);
        reject(err);
      });

      this.worker.postMessage(
        {
          type: 'init',
          canvas: offscreen,
          width: evenW,
          height: evenH,
          fps,
          bitrate: (options.bitrateMbps || 10) * 1_000_000,
          codec,
          screenReadable,
          camReadable,
          audioReadable,
          audioSampleRate,
          audioChannels,
          layout: options.layout,
          pipConfig: options.pipConfig,
          background: options.background,
        },
        transferables
      );
    });
  }

  public pause(): void {
    this.worker?.postMessage({ type: 'pause' });
  }

  public resume(): void {
    this.worker?.postMessage({ type: 'resume' });
  }

  public updatePip(pipConfig: PipConfig, layout?: CompositionLayout): void {
    this.worker?.postMessage({ type: 'update-pip', pipConfig, layout });
  }

  public async stop(): Promise<Blob> {
    if (this.stopPromise) return this.stopPromise;
    if (!this.worker) {
      throw new Error('Recorder worker is not active.');
    }

    this.stopPromise = new Promise<Blob>((resolve, reject) => {
      const worker = this.worker!;
      const timeout = setTimeout(() => {
        cleanup();
        reject(new Error('Recorder worker stop timed out.'));
      }, 15000);

      const cleanup = () => {
        clearTimeout(timeout);
        worker.removeEventListener('message', onMessage);
        worker.terminate();
        this.worker = null;
      };

      const onMessage = (e: MessageEvent) => {
        if (e.data?.type === 'complete' && e.data.buffer) {
          cleanup();
          resolve(new Blob([e.data.buffer], { type: 'video/mp4' }));
        } else if (e.data?.type === 'error') {
          cleanup();
          reject(new Error(e.data.error || 'Recorder worker failed to finalize MP4.'));
        }
      };

      worker.addEventListener('message', onMessage);
      worker.postMessage({ type: 'stop' });
    }).finally(() => {
      this.stopPromise = null;
    });

    return this.stopPromise;
  }

  public terminate(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
  }
}
