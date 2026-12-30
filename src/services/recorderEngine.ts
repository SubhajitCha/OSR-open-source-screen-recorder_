import { AudioSettings, CompositionLayout, PipConfig, RecorderBackgroundConfig, RecordingMode, VideoBookmark, VideoSettings, RecordingMetadata } from '../types';
import { createAudioMixer, AudioMixerController } from './audioMixer';
import { createStreamCompositor, waitForScreenStreamDimensions, CompositorController } from './streamCompositor';
import { fixWebmDuration } from './webmDurationFixer';
import { CursorTracker } from './cursorTracker';
import { EventTracker, buildRecordingMetadata } from './eventTracker';
import { logbook } from './logbook';
import {
  isWebCodecsWorkerSupported,
  RecorderWorkerController,
  WorkerRecorderStartOptions,
} from './recorderWorkerController';

export interface RecorderCallbacks {
  onTimeUpdate: (durationSeconds: number) => void;
  onDataChunk: (bytesTotal: number, currentBitrateMbps: number) => void;
  onStateChange: (state: 'idle' | 'recording' | 'paused' | 'stopped') => void;
  onError: (error: Error) => void;
  onBookmarkAdded: (bookmark: VideoBookmark) => void;
}

export class RecorderEngine {
  private screenStream: MediaStream | null = null;
  private webcamStream: MediaStream | null = null;
  private micStream: MediaStream | null = null;
  private audioMixer: AudioMixerController | null = null;
  private compositor: CompositorController | null = null;
  private mediaRecorder: MediaRecorder | null = null;
  private screenRecorder: MediaRecorder | null = null;
  private camRecorder: MediaRecorder | null = null;
  private workerController: RecorderWorkerController | null = null;
  private pendingWorkerOptions: WorkerRecorderStartOptions | null = null;

  // Phase 1 Telemetry Trackers
  private cursorTracker: CursorTracker = new CursorTracker();
  private eventTracker: EventTracker = new EventTracker();

  private recordedChunks: Blob[] = [];
  private screenChunks: Blob[] = [];
  private camChunks: Blob[] = [];
  private startTime = 0;
  private pausedTime = 0;
  private totalPausedDuration = 0;
  private timerInterval: number | null = null;
  private timerWorker: Worker | null = null;
  private workerBlobUrl: string | null = null;
  private bytesRecorded = 0;
  private bookmarks: VideoBookmark[] = [];

  private isPaused = false;
  private isRecording = false;
  private isStarting = false;
  private stopPromise: Promise<{
    blob: Blob;
    screenBlob?: Blob;
    camBlob?: Blob;
    duration: number;
    mimeType: string;
    bookmarks: VideoBookmark[];
    metadata: RecordingMetadata;
  }> | null = null;

  constructor(private callbacks: RecorderCallbacks) {}

  public async prepareStreams(
    mode: RecordingMode,
    audioSettings: AudioSettings,
    videoSettings: VideoSettings,
    pipConfig: PipConfig,
    existingStreams?: {
      screenStream?: MediaStream | null;
      webcamStream?: MediaStream | null;
      micStream?: MediaStream | null;
    },
    layout: CompositionLayout = 'framed',
    background?: RecorderBackgroundConfig,
    aspectRatio: import('../types').RecorderAspectRatio = '16:9'
  ): Promise<{ webcamStream: MediaStream | null; screenStream: MediaStream | null; micStream: MediaStream | null }> {
    if (this.isStarting || this.isRecording) {
      console.warn('RecorderEngine: prepareStreams called while already starting or recording.');
      return { webcamStream: this.webcamStream, screenStream: this.screenStream, micStream: this.micStream };
    }
    this.isStarting = true;
    try {
      this.recordedChunks = [];
      this.bookmarks = [];
      this.bytesRecorded = 0;
      this.totalPausedDuration = 0;
      this.startTime = 0;
      this.pausedTime = 0;

      // 1. Acquire Screen Stream if needed (or reuse existing active preview stream)
      if (mode === 'screen' || mode === 'screen_cam') {
        const hasLiveScreen =
          existingStreams?.screenStream &&
          existingStreams.screenStream.getVideoTracks().some((t) => t.readyState === 'live');

        if (hasLiveScreen && existingStreams?.screenStream) {
          this.screenStream = existingStreams.screenStream;
        } else {
          try {
            this.screenStream = await navigator.mediaDevices.getDisplayMedia({
              video: {
                frameRate: { ideal: videoSettings.fps || 60, max: videoSettings.fps || 60 },
              },
              audio: audioSettings.includeSystemAudio ? true : false,
              preferCurrentTab: false,
              selfBrowserSurface: 'exclude',
              surfaceSwitching: 'include',
              systemAudio: audioSettings.includeSystemAudio ? 'include' : 'exclude',
            } as DisplayMediaStreamOptions);
          } catch (initialErr) {
            // Fallback if browser rejected specific constraint
            try {
              this.screenStream = await navigator.mediaDevices.getDisplayMedia({
                video: true,
                audio: audioSettings.includeSystemAudio ? true : false,
                preferCurrentTab: false,
                selfBrowserSurface: 'exclude',
              } as DisplayMediaStreamOptions);
            } catch (fallbackErr: unknown) {
              const domErr = (fallbackErr || initialErr) as { name?: string; message?: string };
              if (
                domErr?.name === 'NotAllowedError' ||
                domErr?.name === 'AbortError' ||
                domErr?.message?.includes('Permission') ||
                domErr?.message?.includes('denied') ||
                domErr?.message?.includes('cancel')
              ) {
                throw new Error('Screen share was not provided or was cancelled.');
              }
              throw new Error(domErr?.message || 'Screen capture permission was cancelled or not granted.');
            }
          }
        }

        // Handle user clicking native browser "Stop sharing" button
        const videoTrack = this.screenStream?.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.onended = () => {
            if (this.isRecording) {
              this.stopRecording();
            }
          };
          videoTrack.onmute = () => {
            logbook.addLog('info', 'media', 'Screen capture track muted momentarily (active surface switch or tab shift)');
          };
          videoTrack.onunmute = () => {
            logbook.addLog('info', 'media', 'Screen capture track unmuted (active surface restored)');
          };
        }
      }

      // 2. Acquire Webcam & Mic Streams gracefully
      const needCamera = mode === 'screen_cam' || mode === 'cam_only';
      const needMic = audioSettings.includeMic;

      if (needCamera) {
        const hasLiveWebcam =
          existingStreams?.webcamStream &&
          existingStreams.webcamStream.getVideoTracks().some((t) => t.readyState === 'live');

        if (hasLiveWebcam && existingStreams?.webcamStream) {
          this.webcamStream = existingStreams.webcamStream;
        } else {
          try {
            this.webcamStream = await navigator.mediaDevices.getUserMedia({
              video: {
                width: { ideal: 1280, max: 1920 },
                height: { ideal: 720, max: 1080 },
                frameRate: { ideal: videoSettings.fps || 30, max: 60 },
                facingMode: 'user',
              },
            });
          } catch {
            try {
              this.webcamStream = await navigator.mediaDevices.getUserMedia({
                video: {
                  frameRate: { ideal: videoSettings.fps || 30, max: 60 },
                },
              });
            } catch (err) {
              console.warn('Camera permission denied or device not found:', err);
              if (mode === 'cam_only') {
                throw new Error('Camera permission is required for Camera Only recording.');
              }
            }
          }
        }
      }

      if (needMic) {
        const hasLiveMic =
          existingStreams?.micStream &&
          existingStreams.micStream.getAudioTracks().some((t) => t.readyState === 'live');

        if (hasLiveMic && existingStreams?.micStream) {
          this.micStream = existingStreams.micStream;
        } else {
          try {
            const micConstraints: MediaTrackConstraints = {
              echoCancellation: audioSettings.echoCancellation,
              noiseSuppression: audioSettings.noiseSuppression,
              autoGainControl: audioSettings.autoGainControl,
            };
            if (audioSettings.micDeviceId) {
              micConstraints.deviceId = { exact: audioSettings.micDeviceId };
            }
            this.micStream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints });
          } catch {
            try {
              this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
            } catch (err) {
              console.warn('Microphone permission denied or device not found:', err);
            }
          }
        }
      }

      // 3. Setup Web Audio Mixer
      this.audioMixer = createAudioMixer(
        this.micStream,
        this.screenStream,
        audioSettings.micVolume,
        audioSettings.systemVolume
      );

      // 4. Wait briefly for settled screen frame dimensions before creating compositor or MediaRecorder
      // (ensures macOS Retina / 16:10 streams never lock MediaRecorder onto a 1920x1080 fallback)
      let resolvedScreenDims: { width: number; height: number } | null = null;
      let displaySurface: string | undefined;
      if ((mode === 'screen' || mode === 'screen_cam') && this.screenStream) {
        const screenTrack = this.screenStream.getVideoTracks()[0];
        displaySurface = (screenTrack?.getSettings() as { displaySurface?: string } | undefined)?.displaySurface;
        resolvedScreenDims = await waitForScreenStreamDimensions(this.screenStream, 450);
      }

      // 5. Setup Video Stream & Compositor
      let finalVideoStream: MediaStream;
      const isFixedMonitorSurface = !displaySurface || displaySurface === 'monitor';

      if (mode === 'audio_only') {
        finalVideoStream = new MediaStream();
      } else if (mode === 'cam_only') {
        finalVideoStream = this.webcamStream || new MediaStream();
      } else if (
        mode === 'screen' &&
        (layout === 'overlay' || layout === 'screen') &&
        aspectRatio === '16:9' &&
        isFixedMonitorSurface &&
        this.screenStream
      ) {
        // Direct hardware passthrough for fixed monitor shares when no camera PiP, background framing, or custom aspect ratio is needed
        finalVideoStream = this.screenStream;
      } else if ((mode === 'screen_cam' || mode === 'screen') && this.screenStream) {
        // Compose Screen (+ Camera if available) into cached-background compositor
        this.compositor = createStreamCompositor(
          this.screenStream,
          this.webcamStream,
          pipConfig,
          videoSettings.fps || 30,
          layout,
          background,
          videoSettings.resolution,
          aspectRatio,
          resolvedScreenDims
        );
        await this.compositor.waitForFirstFrame(350);
        finalVideoStream = this.compositor.stream;
      } else {
        finalVideoStream = this.screenStream || this.webcamStream || new MediaStream();
      }

      // Combine video + mixed audio into one final recording MediaStream
      const finalStream = new MediaStream();
      finalVideoStream.getVideoTracks().forEach((track) => finalStream.addTrack(track));

      const hasMicTrack = !!(this.micStream && this.micStream.getAudioTracks().some((t) => t.readyState === 'live'));
      const hasSystemAudioTrack = !!(this.screenStream && this.screenStream.getAudioTracks().some((t) => t.readyState === 'live'));
      const shouldAttachAudio =
        mode === 'audio_only' ||
        (audioSettings.includeMic && hasMicTrack) ||
        (audioSettings.includeSystemAudio && hasSystemAudioTrack);

      if (shouldAttachAudio && this.audioMixer) {
        this.audioMixer.destinationStream.getAudioTracks().forEach((track) => finalStream.addTrack(track));
      }

      const hasAudioInFinalStream = finalStream.getAudioTracks().length > 0;

      // 4B. Check if zero-lag WebCodecs + OffscreenCanvas Web Worker pipeline is supported
      const primaryVideoTrack =
        this.screenStream?.getVideoTracks()[0] || this.webcamStream?.getVideoTracks()[0] || null;
      const mixedAudioTrack =
        shouldAttachAudio && this.audioMixer
          ? this.audioMixer.destinationStream.getAudioTracks()[0] || null
          : null;

      let targetW = resolvedScreenDims?.width || 1920;
      let targetH = resolvedScreenDims?.height || 1080;
      if (mode === 'cam_only' && this.webcamStream) {
        const camSettings = this.webcamStream.getVideoTracks()[0]?.getSettings();
        targetW = camSettings?.width || 1280;
        targetH = camSettings?.height || 720;
      }
      if (aspectRatio === '9:16') {
        targetW = Math.max(2, Math.floor(((targetH * 9) / 16) / 2) * 2);
      } else if (aspectRatio === '1:1') {
        targetW = Math.max(2, Math.floor(targetH / 2) * 2);
      } else if (aspectRatio === '4:3') {
        targetW = Math.max(2, Math.floor(((targetH * 4) / 3) / 2) * 2);
      } else if (aspectRatio === '4:5') {
        targetW = Math.max(2, Math.floor(((targetH * 4) / 5) / 2) * 2);
      }
      targetW = Math.max(2, targetW - (targetW % 2));
      targetH = Math.max(2, targetH - (targetH % 2));

      const workerSupport =
        mode !== 'audio_only' && primaryVideoTrack
          ? await isWebCodecsWorkerSupported(targetW, targetH, videoSettings.fps || 30)
          : { supported: false, codec: null };

      if (workerSupport.supported && primaryVideoTrack) {
        // Zero-lag WebCodecs + OffscreenCanvas Worker path: bypasses main-thread rAF & MediaRecorder
        if (this.compositor) {
          this.compositor.cleanup();
          this.compositor = null;
        }
        this.workerController = new RecorderWorkerController();
        this.pendingWorkerOptions = {
          width: targetW,
          height: targetH,
          fps: videoSettings.fps || 30,
          bitrateMbps: videoSettings.bitrateMbps || 10,
          screenTrack: this.screenStream?.getVideoTracks()[0] || null,
          camTrack: this.webcamStream?.getVideoTracks()[0] || null,
          audioTrack: mixedAudioTrack,
          layout,
          pipConfig,
          background,
          onError: (err) => this.callbacks.onError(err),
        };
        this.mediaRecorder = null;
        this.recordedChunks = [];
      } else {
        this.workerController = null;
        this.pendingWorkerOptions = null;

        // 5. Setup MediaRecorder with native MP4 preference where supported, falling back to WebM
        let mimeType = 'video/webm';
        if (mode === 'audio_only') {
          mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
        } else {
          const supportedTypes = hasAudioInFinalStream
            ? [
                'video/mp4;codecs=avc1,mp4a.40.2',
                'video/mp4',
                videoSettings.codec,
                'video/webm;codecs=vp9,opus',
                'video/webm;codecs=vp8,opus',
                'video/webm;codecs=h264,opus',
                'video/webm',
              ]
            : [
                'video/mp4;codecs=avc1',
                'video/mp4',
                'video/webm;codecs=vp9',
                'video/webm;codecs=vp8',
                'video/webm',
                videoSettings.codec,
              ];
          for (const t of supportedTypes) {
            if (t && MediaRecorder.isTypeSupported(t)) {
              mimeType = t;
              break;
            }
          }
        }

        const recorderOptions: MediaRecorderOptions = {
          mimeType,
        };

        if (videoSettings.bitrateMbps > 0 && mode !== 'audio_only') {
          recorderOptions.videoBitsPerSecond = videoSettings.bitrateMbps * 1000000;
        }

        this.mediaRecorder = new MediaRecorder(finalStream, recorderOptions);
        this.recordedChunks = [];
      }

      const secondaryMime =
        this.mediaRecorder?.mimeType ||
        (MediaRecorder.isTypeSupported('video/mp4;codecs=avc1,mp4a.40.2')
          ? 'video/mp4;codecs=avc1,mp4a.40.2'
          : MediaRecorder.isTypeSupported('video/webm;codecs=vp9,opus')
          ? 'video/webm;codecs=vp9,opus'
          : 'video/webm');

      // Setup lightweight secondary isolated recorders if both screen and webcam are active
      if (this.screenStream && this.webcamStream) {
        try {
          const isolatedScreenStream = new MediaStream();
          this.screenStream.getVideoTracks().forEach((track) => isolatedScreenStream.addTrack(track));
          if (shouldAttachAudio && this.audioMixer) {
            this.audioMixer.destinationStream.getAudioTracks().forEach((track) => isolatedScreenStream.addTrack(track));
          }
          const screenOpts: MediaRecorderOptions = {
            mimeType: secondaryMime,
            videoBitsPerSecond: Math.min(videoSettings.bitrateMbps || 6, 4) * 1000000,
          };
          this.screenRecorder = new MediaRecorder(isolatedScreenStream, screenOpts);
          this.screenChunks = [];
          this.screenRecorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              this.screenChunks.push(ev.data);
            }
          };
        } catch (e) {
          console.warn('Isolated screen recorder not created:', e);
          this.screenRecorder = null;
        }

        try {
          const isolatedCamStream = new MediaStream();
          this.webcamStream.getVideoTracks().forEach((track) => isolatedCamStream.addTrack(track));
          this.camRecorder = new MediaRecorder(isolatedCamStream, {
            mimeType: secondaryMime,
            videoBitsPerSecond: 1200000,
          });
          this.camChunks = [];
          this.camRecorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) {
              this.camChunks.push(ev.data);
            }
          };
        } catch (e) {
          console.warn('Isolated camera recorder not created:', e);
          this.camRecorder = null;
        }
      } else {
        this.screenRecorder = null;
        this.camRecorder = null;
        this.screenChunks = [];
        this.camChunks = [];
      }

      if (this.mediaRecorder) {
        this.mediaRecorder.ondataavailable = (event) => {
          if (event.data && event.data.size > 0) {
            this.recordedChunks.push(event.data);
            this.bytesRecorded += event.data.size;

            const durationSeconds = (Date.now() - this.startTime - this.totalPausedDuration) / 1000;
            const bitrateMbps = durationSeconds > 0 ? (this.bytesRecorded * 8) / (durationSeconds * 1000000) : 0;
            this.callbacks.onDataChunk(this.bytesRecorded, parseFloat(bitrateMbps.toFixed(2)));
          }
        };

        this.mediaRecorder.onstart = () => {
          this.isRecording = true;
          this.isPaused = false;
          this.startTime = Date.now();
          this.startTimer();

          // Start event and cursor tracking
          try {
            this.cursorTracker.start();
            this.eventTracker.start();
          } catch (e) {
            console.warn('Telemetry tracker error on start:', e);
          }

          this.callbacks.onStateChange('recording');
          logbook.addLog('info', 'media', `MediaRecorder pipeline engaged (${this.mediaRecorder?.mimeType})`, {
            digest: `Hardware encoding stream active at ~${videoSettings.bitrateMbps} Mbps, ${videoSettings.fps} FPS.`,
          });
        };

        this.mediaRecorder.onpause = () => {
          this.isPaused = true;
          this.pausedTime = Date.now();
          try {
            this.cursorTracker.pause();
            this.eventTracker.pause();
          } catch {}
          this.callbacks.onStateChange('paused');
          logbook.addLog('info', 'media', 'Recording session paused by user');
        };

        this.mediaRecorder.onresume = () => {
          this.isPaused = false;
          if (this.pausedTime > 0) {
            this.totalPausedDuration += Date.now() - this.pausedTime;
            this.pausedTime = 0;
          }
          try {
            this.cursorTracker.resume();
            this.eventTracker.resume();
          } catch {}
          this.callbacks.onStateChange('recording');
          logbook.addLog('info', 'media', 'Recording session resumed');
        };

        this.mediaRecorder.onstop = () => {
          this.isRecording = false;
          this.isPaused = false;
          this.stopTimer();
          this.callbacks.onStateChange('stopped');
          logbook.addLog('info', 'media', `MediaRecorder pipeline finalized (${this.recordedChunks.length} chunks buffered)`);
        };

        this.mediaRecorder.onerror = (e) => {
          console.error('MediaRecorder error:', e);
          logbook.addLog('error', 'media', 'MediaRecorder emitted an internal pipeline error', {
            data: e,
            digest: 'MediaRecorder internal stream encoding failure or track discontinuity.',
          });
          this.callbacks.onError(new Error('Recording error occurred'));
        };
      }

      return {
        webcamStream: this.webcamStream,
        screenStream: this.screenStream,
        micStream: this.micStream,
      };
    } catch (err) {
      this.cleanupStreams();
      this.callbacks.onError(err as Error);
      throw err;
    } finally {
      this.isStarting = false;
    }
  }

  public startMediaRecorder(): void {
    if (this.workerController && this.pendingWorkerOptions) {
      const opts = this.pendingWorkerOptions;
      this.pendingWorkerOptions = null;
      this.startTime = Date.now();
      this.isRecording = true;
      this.isPaused = false;
      this.startTimer();
      try {
        this.cursorTracker.start();
        this.eventTracker.start();
      } catch {}
      this.callbacks.onStateChange('recording');
      this.workerController.start(opts).catch((err) => {
        this.callbacks.onError(err instanceof Error ? err : new Error(String(err)));
      });
    } else if (this.mediaRecorder) {
      if (this.mediaRecorder.state === 'inactive') {
        this.mediaRecorder.start(3000);
      }
    } else {
      throw new Error('No media streams prepared for recording.');
    }

    if (this.screenRecorder && this.screenRecorder.state === 'inactive') {
      try {
        this.screenRecorder.start(3000);
      } catch (e) {
        console.warn('screenRecorder start failed:', e);
      }
    }
    if (this.camRecorder && this.camRecorder.state === 'inactive') {
      try {
        this.camRecorder.start(3000);
      } catch (e) {
        console.warn('camRecorder start failed:', e);
      }
    }
  }

  public async startRecording(
    mode: RecordingMode,
    audioSettings: AudioSettings,
    videoSettings: VideoSettings,
    pipConfig: PipConfig
  ): Promise<{ webcamStream: MediaStream | null }> {
    const res = await this.prepareStreams(mode, audioSettings, videoSettings, pipConfig);
    this.startMediaRecorder();
    return { webcamStream: res.webcamStream };
  }

  public pauseRecording(): void {
    if (this.workerController) {
      this.workerController.pause();
      this.isPaused = true;
      this.pausedTime = Date.now();
      try {
        this.cursorTracker.pause();
        this.eventTracker.pause();
      } catch {}
      this.callbacks.onStateChange('paused');
    } else if (this.mediaRecorder && this.mediaRecorder.state === 'recording') {
      this.mediaRecorder.pause();
    }
    if (this.screenRecorder && this.screenRecorder.state === 'recording') {
      try {
        this.screenRecorder.pause();
      } catch (_) {}
    }
    if (this.camRecorder && this.camRecorder.state === 'recording') {
      try {
        this.camRecorder.pause();
      } catch (_) {}
    }
  }

  public resumeRecording(): void {
    if (this.workerController) {
      this.workerController.resume();
      this.isPaused = false;
      if (this.pausedTime > 0) {
        this.totalPausedDuration += Date.now() - this.pausedTime;
        this.pausedTime = 0;
      }
      try {
        this.cursorTracker.resume();
        this.eventTracker.resume();
      } catch {}
      this.callbacks.onStateChange('recording');
    } else if (this.mediaRecorder && this.mediaRecorder.state === 'paused') {
      this.mediaRecorder.resume();
    }
    if (this.screenRecorder && this.screenRecorder.state === 'paused') {
      try {
        this.screenRecorder.resume();
      } catch (_) {}
    }
    if (this.camRecorder && this.camRecorder.state === 'paused') {
      try {
        this.camRecorder.resume();
      } catch (_) {}
    }
  }

  public async stopRecording(flushMs: number = 450): Promise<{
    blob: Blob;
    screenBlob?: Blob;
    camBlob?: Blob;
    duration: number;
    mimeType: string;
    bookmarks: VideoBookmark[];
    metadata: RecordingMetadata;
  }> {
    if (this.stopPromise) {
      return this.stopPromise;
    }
    if (!this.mediaRecorder && !this.workerController) {
      throw new Error('No active recorder found');
    }

    this.stopPromise = (async () => {
      if (flushMs > 0 && this.isRecording && !this.isPaused) {
        await new Promise((resolve) => setTimeout(resolve, flushMs));
      }

      if (!this.mediaRecorder && !this.workerController) {
        throw new Error('No active recorder found');
      }

      const stopSingleRecorder = (rec: MediaRecorder | null): Promise<void> => {
        if (!rec || rec.state === 'inactive') return Promise.resolve();
        return new Promise<void>((res) => {
          let settled = false;
          const finish = () => {
            if (settled) return;
            settled = true;
            rec.removeEventListener('stop', onStop);
            rec.removeEventListener('error', onErr);
            res();
          };
          const onStop = () => finish();
          const onErr = () => finish();
          rec.addEventListener('stop', onStop, { once: true });
          rec.addEventListener('error', onErr, { once: true });
          try {
            if (rec.state === 'recording') {
              rec.requestData();
            }
            rec.stop();
          } catch {
            finish();
          }
          setTimeout(finish, 1500);
        });
      };

      const durationSeconds = Math.max(1, Math.round((Date.now() - this.startTime - this.totalPausedDuration) / 1000));
      const durationMs = Math.max(1000, Date.now() - this.startTime - this.totalPausedDuration);
      const bookmarks = [...this.bookmarks];

      const cursorPoints = this.cursorTracker.stop();
      const events = this.eventTracker.stop();
      const metadata = buildRecordingMetadata(cursorPoints, events.clicks, events.keyboard, bookmarks);

      let actualMimeType = this.mediaRecorder?.mimeType || 'video/webm';
      let fullBlob: Blob;

      if (this.workerController) {
        this.isRecording = false;
        this.isPaused = false;
        this.stopTimer();
        const [workerBlob] = await Promise.all([
          this.workerController.stop(),
          stopSingleRecorder(this.screenRecorder),
          stopSingleRecorder(this.camRecorder),
        ]);
        this.workerController = null;
        actualMimeType = workerBlob.type || 'video/mp4';
        fullBlob = workerBlob;
      } else {
        await Promise.all([
          stopSingleRecorder(this.mediaRecorder),
          stopSingleRecorder(this.screenRecorder),
          stopSingleRecorder(this.camRecorder),
        ]);
        const capturedChunks = [...this.recordedChunks];
        fullBlob = new Blob(capturedChunks, { type: actualMimeType });
      }

      const capturedScreenChunks = [...this.screenChunks];
      const capturedCamChunks = [...this.camChunks];

      this.cleanupStreams();

      if (fullBlob.size === 0) {
        this.callbacks.onStateChange('stopped');
        throw new Error('Recording produced no video data.');
      }

      if (actualMimeType.toLowerCase().includes('webm')) {
        try {
          fullBlob = await fixWebmDuration(fullBlob, durationMs);
        } catch (e) {
          console.warn('WebM duration fix skipped for composite blob:', e);
        }
      }

      let screenBlob: Blob | undefined;
      if (capturedScreenChunks.length > 0) {
        const screenMime = this.screenRecorder?.mimeType || actualMimeType;
        let sBlob = new Blob(capturedScreenChunks, { type: screenMime });
        if (sBlob.size > 0) {
          if (screenMime.toLowerCase().includes('webm')) {
            try {
              sBlob = await fixWebmDuration(sBlob, durationMs);
            } catch (e) {
              console.warn('WebM duration fix skipped for screen track:', e);
            }
          }
          screenBlob = sBlob;
        }
      }

      let camBlob: Blob | undefined;
      if (capturedCamChunks.length > 0) {
        const camMime = this.camRecorder?.mimeType || actualMimeType;
        let cBlob = new Blob(capturedCamChunks, { type: camMime });
        if (cBlob.size > 0) {
          if (camMime.toLowerCase().includes('webm')) {
            try {
              cBlob = await fixWebmDuration(cBlob, durationMs);
            } catch (e) {
              console.warn('WebM duration fix skipped for camera track:', e);
            }
          }
          camBlob = cBlob;
        }
      }

      this.callbacks.onStateChange('stopped');
      return {
        blob: fullBlob,
        screenBlob,
        camBlob,
        duration: durationSeconds,
        mimeType: actualMimeType,
        bookmarks,
        metadata,
      };
    })().finally(() => {
      this.stopPromise = null;
    });

    return this.stopPromise;
  }

  public addBookmark(label?: string): VideoBookmark {
    const currentDuration = Math.max(0, (Date.now() - this.startTime - this.totalPausedDuration) / 1000);
    const newBookmark: VideoBookmark = {
      id: 'bm_' + Date.now(),
      timestamp: currentDuration,
      label: label || `Bookmark @ ${Math.floor(currentDuration / 60)}:${Math.floor(currentDuration % 60).toString().padStart(2, '0')}`,
    };
    this.bookmarks.push(newBookmark);
    this.callbacks.onBookmarkAdded(newBookmark);
    return newBookmark;
  }

  public setMicVolume(vol: number): void {
    if (this.audioMixer) {
      this.audioMixer.setMicVolume(vol);
    }
  }

  public setSystemVolume(vol: number): void {
    if (this.audioMixer) {
      this.audioMixer.setSystemVolume(vol);
    }
  }

  public updatePipConfig(config: PipConfig): void {
    if (this.workerController) {
      this.workerController.updatePip(config);
    }
    if (this.compositor) {
      this.compositor.updatePipConfig(config);
    }
  }

  public updateWebcamStream(stream: MediaStream | null): void {
    this.webcamStream = stream;
    if (this.compositor) {
      this.compositor.updateCameraStream(stream);
    }
  }

  public updateMicStream(stream: MediaStream | null, volume?: number): void {
    this.micStream = stream;
    if (this.audioMixer) {
      this.audioMixer.updateMicStream(stream, volume);
    }
  }

  public getAudioMixer(): AudioMixerController | null {
    return this.audioMixer;
  }

  public getWebcamStream(): MediaStream | null {
    return this.webcamStream;
  }

  private startTimer(): void {
    this.stopTimer();

    const onTick = () => {
      if (this.isRecording && !this.isPaused) {
        const dur = (Date.now() - this.startTime - this.totalPausedDuration) / 1000;
        this.callbacks.onTimeUpdate(dur);
      }
    };

    // Dedicated unthrottled Web Worker heartbeat for timer (falls back to setInterval if unavailable)
    try {
      const script = `
        let id = null;
        self.onmessage = function(e) {
          if (e.data === 'start') {
            if (!id) {
              id = setInterval(function() {
                self.postMessage('tick');
              }, 500);
            }
          } else if (e.data === 'stop') {
            if (id) {
              clearInterval(id);
              id = null;
            }
          }
        };
      `;
      const blob = new Blob([script], { type: 'application/javascript' });
      this.workerBlobUrl = URL.createObjectURL(blob);
      this.timerWorker = new Worker(this.workerBlobUrl);
      this.timerWorker.onmessage = () => onTick();
      this.timerWorker.postMessage('start');
    } catch (_) {
      this.timerInterval = window.setInterval(onTick, 500);
    }
  }

  private stopTimer(): void {
    if (this.timerWorker) {
      try {
        this.timerWorker.postMessage('stop');
        this.timerWorker.terminate();
      } catch (_) {}
      this.timerWorker = null;
    }
    if (this.workerBlobUrl) {
      URL.revokeObjectURL(this.workerBlobUrl);
      this.workerBlobUrl = null;
    }
    if (this.timerInterval !== null) {
      clearInterval(this.timerInterval);
      this.timerInterval = null;
    }
  }

  public updateLayoutAndBackground(layout: CompositionLayout, background?: RecorderBackgroundConfig): void {
    if (this.compositor) {
      this.compositor.updateLayoutAndBackground(layout, background);
    }
  }

  public cleanupStreams(): void {
    this.stopTimer();
    this.isRecording = false;
    this.isPaused = false;
    this.isStarting = false;

    if (this.screenStream) {
      this.screenStream.getTracks().forEach((track) => {
        try {
          track.onended = null;
          track.enabled = false;
          track.stop();
        } catch (_) {}
      });
      this.screenStream = null;
    }

    if (this.webcamStream) {
      this.webcamStream.getTracks().forEach((track) => {
        try {
          track.onended = null;
          track.enabled = false;
          track.stop();
        } catch (_) {}
      });
      this.webcamStream = null;
    }

    if (this.micStream) {
      this.micStream.getTracks().forEach((track) => {
        try {
          track.onended = null;
          track.enabled = false;
          track.stop();
        } catch (_) {}
      });
      this.micStream = null;
    }

    if (this.workerController) {
      try {
        this.workerController.terminate();
      } catch (_) {}
      this.workerController = null;
    }
    this.pendingWorkerOptions = null;

    if (this.compositor) {
      try {
        this.compositor.cleanup();
      } catch (_) {}
      this.compositor = null;
    }

    if (this.audioMixer) {
      try {
        this.audioMixer.cleanup();
      } catch (_) {}
      this.audioMixer = null;
    }

    if (this.mediaRecorder) {
      try {
        if (this.mediaRecorder.stream) {
          this.mediaRecorder.stream.getTracks().forEach((track) => {
            try {
              track.enabled = false;
              track.stop();
            } catch (_) {}
          });
        }
      } catch (_) {}
      this.mediaRecorder.ondataavailable = null;
      this.mediaRecorder.onstart = null;
      this.mediaRecorder.onpause = null;
      this.mediaRecorder.onresume = null;
      this.mediaRecorder.onstop = null;
      this.mediaRecorder.onerror = null;
      if (this.mediaRecorder.state !== 'inactive') {
        try {
          this.mediaRecorder.stop();
        } catch {
          // ignore
        }
      }
      this.mediaRecorder = null;
    }

    if (this.screenRecorder) {
      this.screenRecorder.ondataavailable = null;
      if (this.screenRecorder.state !== 'inactive') {
        try {
          this.screenRecorder.stop();
        } catch (_) {}
      }
      this.screenRecorder = null;
    }

    if (this.camRecorder) {
      this.camRecorder.ondataavailable = null;
      if (this.camRecorder.state !== 'inactive') {
        try {
          this.camRecorder.stop();
        } catch (_) {}
      }
      this.camRecorder = null;
    }

    this.recordedChunks = [];
    this.screenChunks = [];
    this.camChunks = [];
  }
}
