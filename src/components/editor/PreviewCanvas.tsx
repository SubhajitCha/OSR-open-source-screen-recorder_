import React, { useRef, useEffect, useState, useCallback } from 'react';
import { Project } from '../../types';
import { extractAnnotationItems, extractCutSegments, extractSpeedSegments, extractZoomSegments } from '../../services/editorEngine';
import { drawCompositionScene, mapCanvasPointToScreenNorm } from '../../services/layoutRenderer';
import { generateThumbnailFromBlob } from '../../services/db';

interface PreviewCanvasProps {
  project: Project;
  currentTime: number;
  isPlaying: boolean;
  volume?: number;
  isMuted?: boolean;
  onTimeUpdate: (time: number) => void;
  onPlayingChange?: (playing: boolean) => void;
  onDurationLoaded?: (duration: number) => void;
  selectedZoomId?: string | null;
  onUpdateZoomTarget?: (zoomId: string, targetX: number, targetY: number) => void;
  selectedAnnotationId?: string | null;
  onUpdateAnnotationPosition?: (id: string, x: number, y: number) => void;
  onUpdateAnnotationRect?: (id: string, rect: { x: number; y: number; width: number; height: number }) => void;
  onSelectAnnotation?: (id: string) => void;
  onUpdateCameraPosition?: (xPct: number, yPct: number) => void;
}

export const PreviewCanvas: React.FC<PreviewCanvasProps> = ({
  project,
  currentTime,
  isPlaying,
  volume = 100,
  isMuted = false,
  onTimeUpdate,
  onPlayingChange,
  onDurationLoaded,
  selectedZoomId,
  onUpdateZoomTarget,
  selectedAnnotationId,
  onUpdateAnnotationPosition,
  onUpdateAnnotationRect,
  onSelectAnnotation,
  onUpdateCameraPosition,
}) => {
  const blurDragRef = useRef<{
    id: string;
    mode: 'move' | 'nw' | 'ne' | 'sw' | 'se';
    startNormX: number;
    startNormY: number;
    origX: number;
    origY: number;
    origW: number;
    origH: number;
  } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const camVideoRef = useRef<HTMLVideoElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const lastReportedTimeRef = useRef<number>(-1);
  const isPlayingRef = useRef<boolean>(isPlaying);
  isPlayingRef.current = isPlaying;
  const [videoLoaded, setVideoLoaded] = useState(false);
  const [camVideoLoaded, setCamVideoLoaded] = useState(false);
  const [videoSrc, setVideoSrc] = useState<string>('');
  const [camVideoSrc, setCamVideoSrc] = useState<string>('');
  const [thumbnailUrl, setThumbnailUrl] = useState<string>('');
  const [isDraggingTarget, setIsDraggingTarget] = useState(false);
  const [containerSize, setContainerSize] = useState({ width: 960, height: 540 });

  const zoomSegments = extractZoomSegments(project.timeline);
  const cutSegments = extractCutSegments(project.timeline);
  const speedSegments = extractSpeedSegments(project.timeline);
  const annotationItems = extractAnnotationItems(project.timeline);
  const metadata = project.metadata || { cursor: [], clicks: [], keyboard: [], bookmarks: [] };

  // Generate instant poster thumbnail from videoBlob so canvas is never pitch dark
  useEffect(() => {
    let active = true;
    const blob = project.source.videoBlob;
    if (!blob) return;
    generateThumbnailFromBlob(blob, 0.08)
      .then((thumb) => {
        if (active && thumb) {
          setThumbnailUrl(thumb);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [project.source.videoBlob]);

  // Setup main video object URL (prefer isolated screenBlob if multi-track, else composite videoBlob)
  useEffect(() => {
    setVideoLoaded(false);
    const mainBlob = project.source.screenBlob || project.source.videoBlob;
    if (!mainBlob) {
      setVideoSrc('');
      return;
    }
    const url = URL.createObjectURL(mainBlob);
    setVideoSrc(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [project.source.screenBlob, project.source.videoBlob]);

  // Setup camera video object URL (if isolated camBlob exists)
  useEffect(() => {
    setCamVideoLoaded(false);
    if (!project.source.camBlob) {
      setCamVideoSrc('');
      return;
    }
    const url = URL.createObjectURL(project.source.camBlob);
    setCamVideoSrc(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [project.source.camBlob]);

  // Responsive Container Dimension Observer
  useEffect(() => {
    const updateSize = () => {
      if (containerRef.current) {
        const { clientWidth, clientHeight } = containerRef.current;
        if (clientWidth > 0 && clientHeight > 0) {
          setContainerSize({ width: clientWidth, height: clientHeight });
        }
      }
    };

    updateSize();

    const el = containerRef.current;
    if (!el) return;

    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    window.addEventListener('resize', updateSize);

    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, []);

  // Synchronize audio volume and mute state in real-time
  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.volume = Math.max(0, Math.min(1, volume / 100));
      videoRef.current.muted = isMuted || volume === 0;
    }
  }, [volume, isMuted]);

  // Sync video elements ONLY on explicit user seeks (ignore echoed updates from playback)
  useEffect(() => {
    if (isPlayingRef.current && Math.abs(currentTime - lastReportedTimeRef.current) < 0.08) {
      return;
    }
    const seekThreshold = isPlayingRef.current ? 0.25 : 0.04;
    if (videoRef.current && Math.abs(videoRef.current.currentTime - currentTime) > seekThreshold) {
      try {
        videoRef.current.currentTime = Math.max(0, currentTime);
      } catch (_) {}
    }
    if (camVideoRef.current && Math.abs(camVideoRef.current.currentTime - currentTime) > seekThreshold) {
      try {
        camVideoRef.current.currentTime = Math.max(0, currentTime);
      } catch (_) {}
    }
  }, [currentTime]);

  // Resilient play helper that recovers if Chromium suspended an idle video decoder
  const ensureVideoPlaying = useCallback(
    (vid: HTMLVideoElement | null, isMain: boolean, targetTime: number) => {
      if (!vid) return;
      if (isMain) {
        vid.volume = Math.max(0, Math.min(1, volume / 100));
        vid.muted = isMuted || volume === 0;
      }

      const startPlay = () => {
        if (!isPlayingRef.current) return;
        const playPromise = vid.play();
        if (playPromise !== undefined) {
          playPromise.catch((err) => {
            if (isMain) {
              console.warn('Playback with audio prevented by browser, attempting muted play:', err);
              vid.muted = true;
              vid.play().catch(() => {});
            }
          });
        }
      };

      if (vid.error || vid.readyState === 0) {
        const onReady = () => {
          try {
            vid.currentTime = Math.max(0, targetTime);
          } catch (_) {}
          startPlay();
        };
        vid.addEventListener('canplay', onReady, { once: true });
        try {
          vid.load();
        } catch (_) {}
        return;
      }

      if (vid.readyState < 2) {
        vid.addEventListener('canplay', startPlay, { once: true });
        return;
      }

      startPlay();
    },
    [volume, isMuted]
  );

  // Play / Pause sync across both tracks with audio policy & idle decoder recovery
  useEffect(() => {
    const mainVid = videoRef.current;
    const camVid = camVideoRef.current;

    if (isPlaying) {
      const trimStart = project.source.trimStart ?? 0;
      const rawDur = mainVid?.duration ?? 0;
      const safeDur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : project.source.duration;
      const trimEnd = project.source.trimEnd ?? safeDur;

      let resumeTime = mainVid ? mainVid.currentTime : currentTime;
      if (!Number.isFinite(resumeTime) || resumeTime >= trimEnd - 0.05 || resumeTime < trimStart) {
        resumeTime = trimStart;
        if (mainVid) {
          try {
            mainVid.currentTime = trimStart;
          } catch (_) {}
        }
        if (camVid) {
          try {
            camVid.currentTime = trimStart;
          } catch (_) {}
        }
      }

      if (mainVid) {
        ensureVideoPlaying(mainVid, true, resumeTime);
      }
      if (camVid) {
        ensureVideoPlaying(camVid, false, resumeTime);
      }

      // Watchdog: if Chromium suspended the decoder while paused for 1-2 mins and play() stalled, reload & resume
      const watchdog = window.setTimeout(() => {
        if (!isPlayingRef.current) return;
        const v = videoRef.current;
        if (v && (v.paused || v.readyState < 2)) {
          const t = Number.isFinite(v.currentTime) ? v.currentTime : currentTime;
          const onCanPlay = () => {
            try {
              v.currentTime = Math.max(0, t);
            } catch (_) {}
            if (isPlayingRef.current) {
              v.play().catch(() => {
                v.muted = true;
                v.play().catch(() => {});
              });
            }
          };
          v.addEventListener('canplay', onCanPlay, { once: true });
          try {
            v.load();
          } catch (_) {}
        }
      }, 450);

      return () => window.clearTimeout(watchdog);
    } else {
      mainVid?.pause();
      camVid?.pause();
    }
  }, [isPlaying, videoLoaded, camVideoLoaded, ensureVideoPlaying, project.source.trimStart, project.source.trimEnd, project.source.duration]);

  // Handle video time updates & cuts skipping & trim bounds
  const syncPlaybackTime = useCallback(() => {
    if (!videoRef.current) return;
    let time = videoRef.current.currentTime;

    const trimStart = project.source.trimStart ?? 0;
    const rawDur = videoRef.current.duration;
    const safeDur = Number.isFinite(rawDur) && rawDur > 0 ? rawDur : project.source.duration;
    const trimEnd = project.source.trimEnd ?? safeDur;

    if (time < trimStart) {
      videoRef.current.currentTime = trimStart;
      time = trimStart;
    } else if (trimEnd > trimStart && time >= trimEnd) {
      videoRef.current.currentTime = trimEnd;
      time = trimEnd;
      if (isPlayingRef.current) {
        videoRef.current.pause();
        camVideoRef.current?.pause();
        onPlayingChange?.(false);
      }
    }

    // Keep camera track in lockstep
    if (camVideoRef.current && Math.abs(camVideoRef.current.currentTime - time) > 0.2) {
      try {
        camVideoRef.current.currentTime = time;
      } catch (_) {}
    }

    // Apply active speed segment playbackRate
    const activeSpeed = speedSegments.find((s) => time >= s.start && time < s.end);
    const targetRate = activeSpeed ? Math.max(0.25, Math.min(8, activeSpeed.speed)) : 1.0;
    if (Math.abs(videoRef.current.playbackRate - targetRate) > 0.01) {
      try {
        videoRef.current.playbackRate = targetRate;
      } catch (_) {}
    }
    if (camVideoRef.current && Math.abs(camVideoRef.current.playbackRate - targetRate) > 0.01) {
      try {
        camVideoRef.current.playbackRate = targetRate;
      } catch (_) {}
    }

    // Check non-destructive cuts
    for (const cut of cutSegments) {
      if (time >= cut.start && time < cut.end) {
        const jumpTo = Math.min(trimEnd, cut.end + 0.02);
        videoRef.current.currentTime = jumpTo;
        if (camVideoRef.current) {
          camVideoRef.current.currentTime = jumpTo;
        }
        time = jumpTo;
        break;
      }
    }

    if (Math.abs(time - lastReportedTimeRef.current) >= 0.02) {
      lastReportedTimeRef.current = time;
      onTimeUpdate(time);
    }
  }, [cutSegments, speedSegments, onTimeUpdate, onPlayingChange, project.source.trimStart, project.source.trimEnd, project.source.duration]);

  // Determine native canvas resolution & target aspect ratio
  const ar = project.appearance.aspectRatio;
  let canvasNativeW = 1920;
  let canvasNativeH = 1080;
  let targetRatio = 16 / 9;

  const autoSrcW =
    videoLoaded && videoRef.current?.videoWidth
      ? videoRef.current.videoWidth
      : project.source.width;
  const autoSrcH =
    videoLoaded && videoRef.current?.videoHeight
      ? videoRef.current.videoHeight
      : project.source.height;

  if (ar === 'auto' && autoSrcW > 0 && autoSrcH > 0) {
    canvasNativeW = autoSrcW;
    canvasNativeH = autoSrcH;
    targetRatio = canvasNativeW / canvasNativeH;
  } else if (ar === '9:16') {
    canvasNativeW = 1080;
    canvasNativeH = 1920;
    targetRatio = 9 / 16;
  } else if (ar === '1:1') {
    canvasNativeW = 1440;
    canvasNativeH = 1440;
    targetRatio = 1;
  } else if (ar === '4:3') {
    canvasNativeW = 1920;
    canvasNativeH = 1440;
    targetRatio = 4 / 3;
  }

  // Calculate pixel-perfect display dimensions that fit the viewport with minimal margin
  const availW = Math.max(100, containerSize.width - 12);
  const availH = Math.max(100, containerSize.height - 12);

  let displayW = availW;
  let displayH = availW / targetRatio;
  if (displayH > availH) {
    displayH = availH;
    displayW = availH * targetRatio;
  }

  // Render frame to canvas (only when main video has a decoded frame)
  const renderCanvasFrame = useCallback(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas || !video) return;
    if (video.readyState < 2 || video.videoWidth === 0) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    drawCompositionScene({
      ctx,
      width: canvas.width,
      height: canvas.height,
      screenVideo: video,
      camVideo: camVideoRef.current,
      currentTime: video.currentTime || currentTime,
      project,
      zoomSegments,
      metadata,
      selectedZoomId,
      selectedAnnotationId,
    });
  }, [project, currentTime, zoomSegments, metadata, selectedZoomId, selectedAnnotationId]);

  // Request Animation Frame when playing or currentTime/assets change
  useEffect(() => {
    let animId: number;
    if (isPlaying) {
      const loop = () => {
        syncPlaybackTime();
        renderCanvasFrame();
        animId = requestAnimationFrame(loop);
      };
      animId = requestAnimationFrame(loop);
    } else {
      renderCanvasFrame();
      animId = requestAnimationFrame(() => {
        renderCanvasFrame();
      });
    }
    return () => cancelAnimationFrame(animId);
  }, [isPlaying, syncPlaybackTime, renderCanvasFrame, currentTime, videoLoaded, camVideoLoaded, containerSize]);

  // Helper to map canvas pointer events to normalized video coordinates
  const getNormalizedVideoCoords = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!canvas) return { normX: 0.5, normY: 0.5 };

    const rect = canvas.getBoundingClientRect();
    const clickX = ((e.clientX - rect.left) / rect.width) * canvas.width;
    const clickY = ((e.clientY - rect.top) / rect.height) * canvas.height;

    const scaleFactor = canvas.width / 1920;
    const padX = (project.appearance.padding ?? 32) * scaleFactor;
    const padY = (project.appearance.padding ?? 32) * scaleFactor * (canvas.height / canvas.width > 0.6 ? 1 : 0.8);
    const videoBoxW = canvas.width - padX * 2;
    const videoBoxH = canvas.height - padY * 2;
    const videoBoxX = padX;
    const videoBoxY = padY;

    const vidW = video?.videoWidth || project.source.width || 1920;
    const vidH = video?.videoHeight || project.source.height || 1080;
    const vidRatio = vidW / vidH;
    const boxRatio = videoBoxW / videoBoxH;

    let drawW = videoBoxW;
    let drawH = videoBoxH;
    let drawX = videoBoxX;
    let drawY = videoBoxY;

    if (Math.abs(vidRatio - boxRatio) > 0.01) {
      if (vidRatio > boxRatio) {
        drawW = videoBoxW;
        drawH = videoBoxW / vidRatio;
        drawY = videoBoxY + (videoBoxH - drawH) / 2;
      } else {
        drawH = videoBoxH;
        drawW = videoBoxH * vidRatio;
        drawX = videoBoxX + (videoBoxW - drawW) / 2;
      }
    }

    const normX = Math.max(0.05, Math.min(0.95, (clickX - drawX) / drawW));
    const normY = Math.max(0.05, Math.min(0.95, (clickY - drawY) / drawH));

    return { normX, normY };
  };

  // Handle Dragging Zoom Target Point, Annotation Box (with Blur move/corner-resize), or Custom Camera on the Canvas
  const getCanvasPoint = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      canvasX: ((e.clientX - rect.left) / rect.width) * canvas.width,
      canvasY: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const hasCamActive = Boolean(camVideoRef.current && camVideoLoaded && !project.appearance.cameraHidden);

  const handleCanvasMouseDown = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!canvasRef.current) return;

    // 1. Check if clicking/resizing a screen-relative Blur Region (selected or active at playhead)
    const { canvasX, canvasY } = getCanvasPoint(e);
    const pt = mapCanvasPointToScreenNorm(
      project,
      canvasRef.current.width,
      canvasRef.current.height,
      canvasX,
      canvasY,
      currentTime,
      zoomSegments,
      hasCamActive
    );

    const activeBlurs = annotationItems.filter(
      (a) => a.kind === 'blur' && currentTime >= a.start && currentTime <= a.end
    );
    const selectedBlur = activeBlurs.find((a) => a.id === selectedAnnotationId);

    if (selectedBlur && onUpdateAnnotationRect) {
      const tol = 0.025;
      const x1 = selectedBlur.x;
      const y1 = selectedBlur.y;
      const x2 = selectedBlur.x + selectedBlur.width;
      const y2 = selectedBlur.y + selectedBlur.height;

      let mode: 'move' | 'nw' | 'ne' | 'sw' | 'se' | null = null;
      if (Math.abs(pt.normX - x1) <= tol && Math.abs(pt.normY - y1) <= tol) mode = 'nw';
      else if (Math.abs(pt.normX - x2) <= tol && Math.abs(pt.normY - y1) <= tol) mode = 'ne';
      else if (Math.abs(pt.normX - x1) <= tol && Math.abs(pt.normY - y2) <= tol) mode = 'sw';
      else if (Math.abs(pt.normX - x2) <= tol && Math.abs(pt.normY - y2) <= tol) mode = 'se';
      else if (pt.normX >= x1 && pt.normX <= x2 && pt.normY >= y1 && pt.normY <= y2) mode = 'move';

      if (mode) {
        blurDragRef.current = {
          id: selectedBlur.id,
          mode,
          startNormX: pt.normX,
          startNormY: pt.normY,
          origX: selectedBlur.x,
          origY: selectedBlur.y,
          origW: selectedBlur.width,
          origH: selectedBlur.height,
        };
        setIsDraggingTarget(true);
        return;
      }
    }

    // Allow clicking directly onto any active blur box on the preview to select & drag it
    const hitBlur = [...activeBlurs]
      .reverse()
      .find((b) => pt.normX >= b.x && pt.normX <= b.x + b.width && pt.normY >= b.y && pt.normY <= b.y + b.height);
    if (hitBlur && onUpdateAnnotationRect) {
      onSelectAnnotation?.(hitBlur.id);
      blurDragRef.current = {
        id: hitBlur.id,
        mode: 'move',
        startNormX: pt.normX,
        startNormY: pt.normY,
        origX: hitBlur.x,
        origY: hitBlur.y,
        origW: hitBlur.width,
        origH: hitBlur.height,
      };
      setIsDraggingTarget(true);
      return;
    }

    if (selectedAnnotationId && onUpdateAnnotationPosition) {
      const ann = annotationItems.find((a) => a.id === selectedAnnotationId);
      if (ann && ann.kind !== 'blur') {
        const rect = canvasRef.current.getBoundingClientRect();
        const normX = Math.max(0, Math.min(1 - ann.width, (e.clientX - rect.left) / rect.width - ann.width / 2));
        const normY = Math.max(0, Math.min(1 - ann.height, (e.clientY - rect.top) / rect.height - ann.height / 2));
        onUpdateAnnotationPosition(selectedAnnotationId, parseFloat(normX.toFixed(3)), parseFloat(normY.toFixed(3)));
        setIsDraggingTarget(true);
        return;
      }
    }
    if (selectedZoomId && onUpdateZoomTarget) {
      const { normX, normY } = getNormalizedVideoCoords(e);
      onUpdateZoomTarget(selectedZoomId, parseFloat(normX.toFixed(3)), parseFloat(normY.toFixed(3)));
      setIsDraggingTarget(true);
      return;
    }
    if (project.appearance.cameraPosition === 'custom' && onUpdateCameraPosition) {
      const rect = canvasRef.current.getBoundingClientRect();
      const camWPct = project.appearance.cameraCustomWidth ?? (project.appearance.cameraSize || 24);
      const camHPct = project.appearance.cameraCustomHeight ?? camWPct;
      const xPct = Math.max(0, Math.min(100 - camWPct, ((e.clientX - rect.left) / rect.width) * 100 - camWPct / 2));
      const yPct = Math.max(0, Math.min(100 - camHPct, ((e.clientY - rect.top) / rect.height) * 100 - camHPct / 2));
      onUpdateCameraPosition(parseFloat(xPct.toFixed(1)), parseFloat(yPct.toFixed(1)));
      setIsDraggingTarget(true);
    }
  };

  const handleCanvasMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    if (!isDraggingTarget || !canvasRef.current) return;

    if (blurDragRef.current && onUpdateAnnotationRect) {
      const drag = blurDragRef.current;
      const { canvasX, canvasY } = getCanvasPoint(e);
      const pt = mapCanvasPointToScreenNorm(
        project,
        canvasRef.current.width,
        canvasRef.current.height,
        canvasX,
        canvasY,
        currentTime,
        zoomSegments,
        hasCamActive
      );
      const dx = pt.normX - drag.startNormX;
      const dy = pt.normY - drag.startNormY;
      const minSize = 0.03;

      let nx = drag.origX;
      let ny = drag.origY;
      let nw = drag.origW;
      let nh = drag.origH;

      if (drag.mode === 'move') {
        nx = Math.max(0, Math.min(1 - drag.origW, drag.origX + dx));
        ny = Math.max(0, Math.min(1 - drag.origH, drag.origY + dy));
      } else if (drag.mode === 'nw') {
        nx = Math.max(0, Math.min(drag.origX + drag.origW - minSize, drag.origX + dx));
        ny = Math.max(0, Math.min(drag.origY + drag.origH - minSize, drag.origY + dy));
        nw = drag.origX + drag.origW - nx;
        nh = drag.origY + drag.origH - ny;
      } else if (drag.mode === 'ne') {
        ny = Math.max(0, Math.min(drag.origY + drag.origH - minSize, drag.origY + dy));
        nw = Math.max(minSize, Math.min(1 - drag.origX, drag.origW + dx));
        nh = drag.origY + drag.origH - ny;
      } else if (drag.mode === 'sw') {
        nx = Math.max(0, Math.min(drag.origX + drag.origW - minSize, drag.origX + dx));
        nw = drag.origX + drag.origW - nx;
        nh = Math.max(minSize, Math.min(1 - drag.origY, drag.origH + dy));
      } else if (drag.mode === 'se') {
        nw = Math.max(minSize, Math.min(1 - drag.origX, drag.origW + dx));
        nh = Math.max(minSize, Math.min(1 - drag.origY, drag.origH + dy));
      }

      onUpdateAnnotationRect(drag.id, {
        x: parseFloat(nx.toFixed(3)),
        y: parseFloat(ny.toFixed(3)),
        width: parseFloat(nw.toFixed(3)),
        height: parseFloat(nh.toFixed(3)),
      });
      return;
    }

    if (selectedAnnotationId && onUpdateAnnotationPosition) {
      const ann = annotationItems.find((a) => a.id === selectedAnnotationId);
      if (ann && ann.kind !== 'blur') {
        const rect = canvasRef.current.getBoundingClientRect();
        const normX = Math.max(0, Math.min(1 - ann.width, (e.clientX - rect.left) / rect.width - ann.width / 2));
        const normY = Math.max(0, Math.min(1 - ann.height, (e.clientY - rect.top) / rect.height - ann.height / 2));
        onUpdateAnnotationPosition(selectedAnnotationId, parseFloat(normX.toFixed(3)), parseFloat(normY.toFixed(3)));
        return;
      }
    }
    if (selectedZoomId && onUpdateZoomTarget) {
      const { normX, normY } = getNormalizedVideoCoords(e);
      onUpdateZoomTarget(selectedZoomId, parseFloat(normX.toFixed(3)), parseFloat(normY.toFixed(3)));
      return;
    }
    if (project.appearance.cameraPosition === 'custom' && onUpdateCameraPosition) {
      const rect = canvasRef.current.getBoundingClientRect();
      const camWPct = project.appearance.cameraCustomWidth ?? (project.appearance.cameraSize || 24);
      const camHPct = project.appearance.cameraCustomHeight ?? camWPct;
      const xPct = Math.max(0, Math.min(100 - camWPct, ((e.clientX - rect.left) / rect.width) * 100 - camWPct / 2));
      const yPct = Math.max(0, Math.min(100 - camHPct, ((e.clientY - rect.top) / rect.height) * 100 - camHPct / 2));
      onUpdateCameraPosition(parseFloat(xPct.toFixed(1)), parseFloat(yPct.toFixed(1)));
    }
  };

  const handleCanvasMouseUp = () => {
    blurDragRef.current = null;
    setIsDraggingTarget(false);
  };

  return (
    <div
      ref={containerRef}
      className="w-full h-full flex items-center justify-center p-1 select-none relative overflow-hidden min-h-0 min-w-0"
      onMouseUp={handleCanvasMouseUp}
      onMouseLeave={handleCanvasMouseUp}
    >
      {/* Offscreen Main Video Source Element (opacity 0.001 keeps Chromium hardware decoder active) */}
      {videoSrc ? (
        <video
          ref={videoRef}
          src={videoSrc}
          className="fixed top-0 left-0 w-0.5 h-0.5 opacity-[0.001] pointer-events-none"
          playsInline
          preload="auto"
          onLoadedMetadata={() => {
            if (videoRef.current) {
              if (videoRef.current.duration && isFinite(videoRef.current.duration)) {
                onDurationLoaded?.(videoRef.current.duration);
              }
              videoRef.current.volume = Math.max(0, Math.min(1, volume / 100));
              videoRef.current.muted = isMuted || volume === 0;

              // Immediately prime the decoder to the initial frame so canvas is never black
              const initialSeek = currentTime > 0 ? currentTime : 0.05;
              try {
                videoRef.current.currentTime = initialSeek;
              } catch (_) {}
            }
          }}
          onLoadedData={() => {
            if (videoRef.current && videoRef.current.readyState >= 2) {
              setVideoLoaded(true);
              renderCanvasFrame();
            }
          }}
          onCanPlay={() => {
            if (videoRef.current && videoRef.current.readyState >= 2) {
              setVideoLoaded(true);
              renderCanvasFrame();
            }
          }}
          onSeeked={() => {
            if (videoRef.current && videoRef.current.readyState >= 2) {
              setVideoLoaded(true);
              renderCanvasFrame();
            }
          }}
          onTimeUpdate={syncPlaybackTime}
          onEnded={() => {
            onPlayingChange?.(false);
            onTimeUpdate(project.source.duration);
          }}
        />
      ) : null}

      {/* Offscreen Camera Video Source Element (for multi-track) */}
      {camVideoSrc ? (
        <video
          ref={camVideoRef}
          src={camVideoSrc}
          className="fixed top-0 left-0 w-0.5 h-0.5 opacity-[0.001] pointer-events-none"
          playsInline
          muted
          preload="auto"
          onLoadedMetadata={() => {
            if (camVideoRef.current) {
              const initialSeek = currentTime > 0 ? currentTime : 0.05;
              try {
                camVideoRef.current.currentTime = initialSeek;
              } catch (_) {}
            }
          }}
          onLoadedData={() => {
            if (camVideoRef.current && camVideoRef.current.readyState >= 2) {
              setCamVideoLoaded(true);
              renderCanvasFrame();
            }
          }}
          onCanPlay={() => {
            if (camVideoRef.current && camVideoRef.current.readyState >= 2) {
              setCamVideoLoaded(true);
              renderCanvasFrame();
            }
          }}
          onSeeked={() => {
            if (camVideoRef.current && camVideoRef.current.readyState >= 2) {
              setCamVideoLoaded(true);
              renderCanvasFrame();
            }
          }}
        />
      ) : null}

      {/* Main Responsive Fitted Render Canvas Container */}
      <div
        className="relative rounded-2xl overflow-hidden shadow-2xl ring-1 ring-black/10 dark:ring-white/15 bg-[#12161E] flex items-center justify-center transition-all duration-150"
        style={{
          width: `${Math.round(displayW)}px`,
          height: `${Math.round(displayH)}px`,
        }}
      >
        <canvas
          ref={canvasRef}
          width={canvasNativeW}
          height={canvasNativeH}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'fill',
          }}
          className={`block w-full h-full ${
            selectedZoomId || selectedAnnotationId
              ? 'cursor-crosshair'
              : project.appearance.cameraPosition === 'custom'
              ? 'cursor-move'
              : 'cursor-default'
          }`}
          onMouseDown={handleCanvasMouseDown}
          onMouseMove={handleCanvasMouseMove}
        />

        {/* Instant Fallback Poster / Loading Overlay until video decoder presents first frame */}
        {!videoLoaded && (
          <div className="absolute inset-0 flex items-center justify-center bg-[#12161E] z-20 pointer-events-none transition-opacity duration-200">
            {thumbnailUrl ? (
              <img
                src={thumbnailUrl}
                alt="Video preview thumbnail"
                className="w-full h-full object-contain"
              />
            ) : (
              <div className="flex flex-col items-center gap-2.5">
                <div className="w-8 h-8 rounded-full border-2 border-red-500/30 border-t-red-500 animate-spin" />
                <span className="text-xs text-zinc-400 font-medium tracking-wide">Loading video preview...</span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
