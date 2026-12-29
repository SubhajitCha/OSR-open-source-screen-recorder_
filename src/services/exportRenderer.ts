import { Project } from '../types';
import { extractCutSegments, extractSpeedSegments, extractZoomSegments } from './editorEngine';
import { fixWebmDuration } from './webmDurationFixer';
import { drawCompositionScene } from './layoutRenderer';
import { ensureMp4Blob } from './mp4Converter';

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

export async function renderProjectToVideo(
  project: Project,
  options: ExportOptions,
  onProgress: (prog: ExportProgress) => void
): Promise<Blob> {
  return new Promise(async (resolve, reject) => {
    try {
      onProgress({
        progress: 0,
        renderedSeconds: 0,
        totalSeconds: project.source.duration,
        stage: 'preparing',
      });

      // 1. Create screen video element (keep unmuted so MediaElementAudioSourceNode receives samples;
      //    not connecting audioCtx.destination keeps export silent on speakers)
      const mainBlob = project.source.screenBlob || project.source.videoBlob;
      const video = document.createElement('video');
      const videoUrl = URL.createObjectURL(mainBlob);
      video.src = videoUrl;
      video.muted = false;
      video.volume = 1.0;
      video.playsInline = true;
      video.preload = 'auto';

      await new Promise<void>((res, rej) => {
        if (video.readyState >= 3) {
          res();
          return;
        }
        const onReady = () => {
          video.removeEventListener('canplay', onReady);
          video.removeEventListener('error', onErr);
          res();
        };
        const onErr = () => {
          video.removeEventListener('canplay', onReady);
          video.removeEventListener('error', onErr);
          rej(new Error('Failed to load screen video source for export'));
        };
        video.addEventListener('canplay', onReady, { once: true });
        video.addEventListener('error', onErr, { once: true });
        video.load();
      });

      // Camera video element if multi-track (keep muted like PreviewCanvas for fast video-only decode)
      let camVideo: HTMLVideoElement | null = null;
      let camVideoUrl: string | null = null;
      if (project.source.camBlob) {
        camVideo = document.createElement('video');
        camVideoUrl = URL.createObjectURL(project.source.camBlob);
        camVideo.src = camVideoUrl;
        camVideo.muted = true;
        camVideo.playsInline = true;
        camVideo.preload = 'auto';

        await new Promise<void>((res) => {
          if (!camVideo || camVideo.readyState >= 3) {
            res();
            return;
          }
          const onReady = () => {
            camVideo?.removeEventListener('canplay', onReady);
            camVideo?.removeEventListener('error', onErr);
            res();
          };
          const onErr = () => {
            camVideo?.removeEventListener('canplay', onReady);
            camVideo?.removeEventListener('error', onErr);
            console.warn('Camera video failed to load for export, continuing with screen only');
            res();
          };
          camVideo.addEventListener('canplay', onReady, { once: true });
          camVideo.addEventListener('error', onErr, { once: true });
          camVideo.load();
        });
      }

      const srcWidth = video.videoWidth || project.source.width || 1920;
      const srcHeight = video.videoHeight || project.source.height || 1080;

      // 2. Determine target canvas dimensions
      let outWidth = srcWidth % 2 === 0 ? srcWidth : srcWidth - 1;
      let outHeight = srcHeight % 2 === 0 ? srcHeight : srcHeight - 1;

      const ar = project.appearance.aspectRatio;
      const srcAspect = srcWidth / Math.max(1, srcHeight);

      if (options.resolutionPreset === '1080p') {
        outHeight = 1080;
        outWidth = ar === 'auto' ? Math.max(2, Math.floor((1080 * srcAspect) / 2) * 2) : 1920;
      } else if (options.resolutionPreset === '4k') {
        outHeight = 2160;
        outWidth = ar === 'auto' ? Math.max(2, Math.floor((2160 * srcAspect) / 2) * 2) : 3840;
      } else if (options.resolutionPreset === '720p') {
        outHeight = 720;
        outWidth = ar === 'auto' ? Math.max(2, Math.floor((720 * srcAspect) / 2) * 2) : 1280;
      }

      // Aspect ratio adjustments (rounded to even integers for codecs)
      if (ar === '9:16') {
        outWidth = Math.max(2, Math.floor(((outHeight * 9) / 16) / 2) * 2);
      } else if (ar === '1:1') {
        outWidth = Math.max(2, Math.floor(outHeight / 2) * 2);
      } else if (ar === '4:3') {
        outWidth = Math.max(2, Math.floor(((outHeight * 4) / 3) / 2) * 2);
      }

      // 3. Setup canvas & 2D context
      const canvas = document.createElement('canvas');
      canvas.width = outWidth;
      canvas.height = outHeight;
      const ctx = canvas.getContext('2d', { alpha: false });
      if (!ctx) {
        throw new Error('Canvas 2D context creation failed');
      }

      // 4. Setup MediaStream and MediaRecorder from Canvas
      const fps = options.fps || 60;
      const canvasStream = canvas.captureStream(fps);

      // Extract original audio track from main video into MediaStreamDestination without playing to speakers
      const audioCtx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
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
        if (e.data && e.data.size > 0) {
          chunks.push(e.data);
        }
      };

      const zoomSegments = extractZoomSegments(project.timeline);
      const cutSegments = extractCutSegments(project.timeline);
      const speedSegments = extractSpeedSegments(project.timeline);
      const metadata = project.metadata || { cursor: [], clicks: [], keyboard: [], bookmarks: [] };

      const trimStart = project.source.trimStart ?? 0;
      const trimEnd = project.source.trimEnd ?? project.source.duration;

      // Calculate effective exported duration (excluding cuts & trimmed areas)
      let effectiveDuration = Math.max(0.5, trimEnd - trimStart);
      cutSegments.forEach((cut) => {
        if (cut.end > trimStart && cut.start < trimEnd) {
          const overlapStart = Math.max(trimStart, cut.start);
          const overlapEnd = Math.min(trimEnd, cut.end);
          effectiveDuration -= Math.max(0, overlapEnd - overlapStart);
        }
      });
      effectiveDuration = Math.max(1, effectiveDuration);

      recorder.start(500);

      onProgress({
        progress: 5,
        renderedSeconds: 0,
        totalSeconds: effectiveDuration,
        stage: 'rendering',
      });

      // Seek both videos to trimStart and wait for seek completion before starting playback
      const seekTo = async (el: HTMLVideoElement, t: number) => {
        if (Math.abs(el.currentTime - t) < 0.02) return;
        await new Promise<void>((res) => {
          const done = () => {
            el.removeEventListener('seeked', done);
            res();
          };
          el.addEventListener('seeked', done, { once: true });
          el.currentTime = t;
          setTimeout(done, 400);
        });
      };

      await seekTo(video, trimStart);
      video.playbackRate = 1.0;
      if (camVideo) {
        await seekTo(camVideo, trimStart);
        camVideo.playbackRate = 1.0;
      }

      await Promise.all([
        video.play(),
        camVideo ? camVideo.play().catch(() => {}) : Promise.resolve(),
      ]);

      let isCancelled = false;
      let lastCheckTime = performance.now();
      let lastCamSeekAt = 0;

      const renderFrame = () => {
        if (isCancelled) return;

        let currentTime = video.currentTime;

        // Apply active speed segment playbackRate (exact match, no continuous nudging)
        const activeSpeed = speedSegments.find((s) => currentTime >= s.start && currentTime < s.end);
        const targetRate = activeSpeed ? Math.max(0.25, Math.min(8, activeSpeed.speed)) : 1.0;
        if (Math.abs(video.playbackRate - targetRate) > 0.01) {
          video.playbackRate = targetRate;
        }
        if (camVideo && Math.abs(camVideo.playbackRate - targetRate) > 0.01) {
          camVideo.playbackRate = targetRate;
        }

        // Check if current time falls in a cut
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

        // Re-sync camVideo only on real drift (>0.35s) with a 1s cooldown so decoder never thrashes
        if (camVideo && !camVideo.ended && !camVideo.seeking) {
          const drift = Math.abs(currentTime - camVideo.currentTime);
          const nowMs = performance.now();
          if (drift > 0.35 && nowMs - lastCamSeekAt > 1000) {
            camVideo.currentTime = currentTime;
            lastCamSeekAt = nowMs;
          }
        }

        if (video.ended || currentTime >= trimEnd - 0.05) {
          finishExport();
          return;
        }

        // Draw Frame using Shared Multi-Track Layout Renderer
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

        // Progress notification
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

      const finishExport = async () => {
        isCancelled = true;
        video.pause();
        if (camVideo) {
          camVideo.pause();
        }

        onProgress({
          progress: 96,
          renderedSeconds: Math.round(effectiveDuration),
          totalSeconds: Math.round(effectiveDuration),
          stage: 'finalizing',
        });

        recorder.onstop = async () => {
          URL.revokeObjectURL(videoUrl);
          if (camVideoUrl) {
            URL.revokeObjectURL(camVideoUrl);
          }
          audioCtx.close().catch(() => {});

          let finalBlob = new Blob(chunks, { type: mimeType });
          try {
            finalBlob = await fixWebmDuration(finalBlob, effectiveDuration * 1000);
          } catch {
            // ignore
          }

          if (options.format === 'mp4' && !finalBlob.type.includes('mp4')) {
            onProgress({
              progress: 98,
              renderedSeconds: Math.round(effectiveDuration),
              totalSeconds: Math.round(effectiveDuration),
              stage: 'finalizing',
            });
            try {
              finalBlob = await ensureMp4Blob(finalBlob, {
                fps: options.fps,
                bitrateMbps: options.bitrateMbps,
                bitrateMode: 'variable',
              });
            } catch (convErr) {
              console.warn('MP4 conversion error in exportRenderer:', convErr);
            }
          }

          onProgress({
            progress: 100,
            renderedSeconds: Math.round(effectiveDuration),
            totalSeconds: Math.round(effectiveDuration),
            stage: 'done',
          });

          resolve(finalBlob);
        };

        try {
          recorder.stop();
        } catch {
          const finalBlob = new Blob(chunks, { type: mimeType });
          resolve(finalBlob);
        }
      };
    } catch (err: unknown) {
      const msg = (err as Error)?.message || 'Export rendering failed';
      onProgress({
        progress: 0,
        renderedSeconds: 0,
        totalSeconds: 0,
        stage: 'error',
        errorMessage: msg,
      });
      reject(err);
    }
  });
}
