import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  PlayIcon,
  PauseIcon,
  Film01Icon,
  RotateLeft01Icon,
  SparklesIcon,
  ScissorIcon,
  ZoomIcon,
  VolumeHighIcon,
  ArrowRight01Icon,
  ArrowLeft01Icon,
  MagicWand01Icon,
  Share01Icon,
  Maximize01Icon,
  Minimize01Icon,
  FlashIcon,
} from 'hugeicons-react';
import { Undo2, Redo2 } from 'lucide-react';
import {
  AnnotationItem,
  AnnotationKind,
  AppearanceSettings,
  CaptionSegment,
  CompositionLayout,
  PipConfig,
  Project,
  RecorderBackgroundConfig,
  RecordingMetadata,
  TimelineItem,
  VideoBookmark,
  ZoomSegment,
} from '../../types';
import {
  createInitialProject,
  extractCutSegments,
  extractZoomSegments,
} from '../../services/editorEngine';
import { generateAutoZoomSegments } from '../../services/zoomEngine';
import { PreviewCanvas } from './PreviewCanvas';
import { Timeline } from './Timeline';
import { Inspector } from './Inspector';
import { ExportModal } from './ExportModal';
import { YouTubeUploadModal } from '../YouTubeUploadModal';
import { saveRecordingToDB, generateThumbnailFromBlob, saveActiveEditingSession } from '../../services/db';
import { SavedRecording } from '../../types';

interface VideoEditorProps {
  videoBlob: Blob;
  screenBlob?: Blob;
  camBlob?: Blob;
  duration: number;
  mimeType: string;
  bookmarks: VideoBookmark[];
  metadata?: RecordingMetadata;
  initialProject?: Project;
  layout?: CompositionLayout;
  background?: RecorderBackgroundConfig;
  pipConfig?: PipConfig;
  onRecordAnother: () => void;
  onSavedToLibrary: () => void;
}

export const VideoEditor: React.FC<VideoEditorProps> = ({
  videoBlob,
  screenBlob,
  camBlob,
  duration,
  mimeType,
  bookmarks,
  metadata,
  initialProject,
  layout = 'overlay',
  background,
  pipConfig,
  onRecordAnother,
  onSavedToLibrary,
}) => {
  // Initialize Project Model
  const [project, setProject] = useState<Project>(() => {
    if (initialProject) return initialProject;
    const safeMetadata = metadata || {
      cursor: [],
      clicks: [],
      keyboard: [],
      bookmarks: bookmarks || [],
    };
    const isEndToEnd = layout === 'overlay';
    const pipSizePct =
      pipConfig?.size === 'small' ? 16 : pipConfig?.size === 'large' ? 34 : 24;
    const initialAppearance: Partial<AppearanceSettings> = {
      layout,
      padding: isEndToEnd ? 0 : layout === 'framed' ? 44 : 32,
      borderRadius: isEndToEnd ? 0 : 16,
      shadow: isEndToEnd ? 0 : 25,
      ...(background?.value ? { background: background.value } : {}),
      ...(pipConfig
        ? {
            cameraPosition: pipConfig.position,
            cameraShape: pipConfig.shape,
            cameraSize: pipSizePct,
            cameraHidden: !pipConfig.enabled,
            cameraCustomX: pipConfig.customX,
            cameraCustomY: pipConfig.customY,
            cameraCustomWidth: pipConfig.customWidth,
            cameraCustomHeight: pipConfig.customHeight,
            cameraMirror: pipConfig.mirror,
            cameraBorderWidth: pipConfig.borderWidth,
            cameraBorderColor: pipConfig.borderColor,
          }
        : {}),
    };
    return createInitialProject(
      videoBlob,
      duration,
      mimeType,
      safeMetadata,
      bookmarks || [],
      initialAppearance,
      screenBlob,
      camBlob
    );
  });

  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [selectedZoomId, setSelectedZoomId] = useState<string | null>(null);
  const [selectedSpeedId, setSelectedSpeedId] = useState<string | null>(null);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const initialAppearanceRef = useRef<AppearanceSettings>(project.appearance);

  // Temporary in-memory snapshot of custom recorded layout (cleared on refresh / tab close)
  const [customLayoutSnapshot, setCustomLayoutSnapshot] = useState<Partial<AppearanceSettings> | null>(() => {
    const app = project.appearance;
    if (app.cameraPosition === 'custom' || (app.cameraCustomX !== undefined && app.cameraCustomY !== undefined)) {
      return {
        layout: app.layout,
        padding: app.padding,
        borderRadius: app.borderRadius,
        shadow: app.shadow,
        cameraPosition: app.cameraPosition,
        cameraShape: app.cameraShape,
        cameraSize: app.cameraSize,
        cameraHidden: app.cameraHidden,
        cameraCustomX: app.cameraCustomX,
        cameraCustomY: app.cameraCustomY,
        cameraCustomWidth: app.cameraCustomWidth,
        cameraCustomHeight: app.cameraCustomHeight,
        cameraMirror: app.cameraMirror,
        cameraBorderWidth: app.cameraBorderWidth,
        cameraBorderColor: app.cameraBorderColor,
      };
    }
    return null;
  });
  const [isExportModalOpen, setIsExportModalOpen] = useState<boolean>(false);
  const [isYouTubeModalOpen, setIsYouTubeModalOpen] = useState<boolean>(false);
  const [isQuickSaving, setIsQuickSaving] = useState<boolean>(false);
  const [isQuickSaved, setIsQuickSaved] = useState<boolean>(false);
  const [volume, setVolume] = useState<number>(100);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  // Undo / Redo history stacks (coalesces rapid drag updates within 350ms)
  const historyPastRef = useRef<Project[]>([]);
  const historyFutureRef = useRef<Project[]>([]);
  const lastHistoryPushRef = useRef<number>(0);
  const [canUndo, setCanUndo] = useState<boolean>(false);
  const [canRedo, setCanRedo] = useState<boolean>(false);

  const commitProjectChange = useCallback((updater: (prev: Project) => Project) => {
    setProject((prev) => {
      const next = updater(prev);
      if (next === prev) return prev;
      const now = Date.now();
      if (now - lastHistoryPushRef.current > 350 || historyPastRef.current.length === 0) {
        historyPastRef.current = [...historyPastRef.current.slice(-49), prev];
      }
      lastHistoryPushRef.current = now;
      historyFutureRef.current = [];
      setCanUndo(historyPastRef.current.length > 0);
      setCanRedo(false);
      return next;
    });
  }, []);

  const handleUndo = useCallback(() => {
    if (historyPastRef.current.length === 0) return;
    setProject((current) => {
      const prev = historyPastRef.current[historyPastRef.current.length - 1];
      historyPastRef.current = historyPastRef.current.slice(0, -1);
      historyFutureRef.current = [current, ...historyFutureRef.current.slice(0, 49)];
      setCanUndo(historyPastRef.current.length > 0);
      setCanRedo(historyFutureRef.current.length > 0);
      return prev;
    });
  }, []);

  const handleRedo = useCallback(() => {
    if (historyFutureRef.current.length === 0) return;
    setProject((current) => {
      const next = historyFutureRef.current[0];
      historyFutureRef.current = historyFutureRef.current.slice(1);
      historyPastRef.current = [...historyPastRef.current.slice(-49), current];
      setCanUndo(historyPastRef.current.length > 0);
      setCanRedo(historyFutureRef.current.length > 0);
      return next;
    });
  }, []);

  // Panel sizing & minimizing states
  const [toolsWidth, setToolsWidth] = useState<number>(320);
  const [isToolsCollapsed, setIsToolsCollapsed] = useState<boolean>(false);
  const [isDraggingToolsResize, setIsDraggingToolsResize] = useState<boolean>(false);

  const [timelineHeight, setTimelineHeight] = useState<number>(125);
  const [isTimelineCollapsed, setIsTimelineCollapsed] = useState<boolean>(false);
  const [isDraggingTimelineResize, setIsDraggingTimelineResize] = useState<boolean>(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);

  // Tools panel horizontal resize listener (right-docked inspector)
  useEffect(() => {
    if (!isDraggingToolsResize) return;
    const handleMouseMove = (e: MouseEvent) => {
      const newWidth = Math.max(260, Math.min(480, window.innerWidth - e.clientX));
      setToolsWidth(newWidth);
    };
    const handleMouseUp = () => {
      setIsDraggingToolsResize(false);
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDraggingToolsResize]);

  // Reference to preserve last expanded height when collapsed
  const lastExpandedTimelineHeightRef = useRef<number>(125);

  // Smooth timeline vertical resize listener (no snap-to-collapse)
  useEffect(() => {
    if (!isDraggingTimelineResize) return;
    const handleMouseMove = (e: MouseEvent) => {
      const rawHeight = window.innerHeight - e.clientY;
      setIsTimelineCollapsed(false);
      const newHeight = Math.max(84, Math.min(420, rawHeight));
      setTimelineHeight(newHeight);
      lastExpandedTimelineHeightRef.current = newHeight;
    };
    const handleMouseUp = () => {
      setIsDraggingTimelineResize(false);
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [isDraggingTimelineResize]);

  // Listen for export, YouTube, and record-again triggers from top header
  useEffect(() => {
    const handleOpenExport = () => setIsExportModalOpen(true);
    const handleOpenYouTube = () => setIsYouTubeModalOpen(true);
    const handleRecordAgain = () => onRecordAnother();

    window.addEventListener('open-editor-export-modal', handleOpenExport);
    window.addEventListener('open-editor-youtube-modal', handleOpenYouTube);
    window.addEventListener('open-editor-record-again', handleRecordAgain);
    return () => {
      window.removeEventListener('open-editor-export-modal', handleOpenExport);
      window.removeEventListener('open-editor-youtube-modal', handleOpenYouTube);
      window.removeEventListener('open-editor-record-again', handleRecordAgain);
    };
  }, [onRecordAnother]);

  // Auto-sync current editing draft to IndexedDB session
  useEffect(() => {
    const timer = setTimeout(() => {
      saveActiveEditingSession({
        blob: videoBlob,
        duration: project.source.duration,
        mimeType: project.source.mimeType,
        bookmarks: project.bookmarks,
        metadata: project.metadata,
        project,
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [project, videoBlob]);

  // Play / Pause Toggle
  const togglePlay = useCallback(() => {
    const willPlay = !isPlaying;
    if (willPlay) {
      const trimEnd = project.source.trimEnd ?? project.source.duration;
      const trimStart = project.source.trimStart ?? 0;
      if (currentTime >= trimEnd - 0.1) {
        setCurrentTime(trimStart);
      }
    }
    setIsPlaying(willPlay);
  }, [isPlaying, currentTime, project.source.duration, project.source.trimEnd, project.source.trimStart]);

  // Toggle Fullscreen Viewport Mode
  const toggleFullscreen = useCallback(() => {
    if (viewportRef.current) {
      if (!document.fullscreenElement) {
        viewportRef.current.requestFullscreen().catch(() => {
          setIsFullscreen((prev) => !prev);
        });
      } else {
        document.exitFullscreen().catch(() => {
          setIsFullscreen(false);
        });
      }
    } else {
      setIsFullscreen((prev) => !prev);
    }
  }, []);

  useEffect(() => {
    const handleFsChange = () => {
      setIsFullscreen(!!document.fullscreenElement);
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    return () => document.removeEventListener('fullscreenchange', handleFsChange);
  }, []);

  // Update Appearance Settings
  const handleUpdateAppearance = (updates: Partial<AppearanceSettings>) => {
    commitProjectChange((prev) => ({
      ...prev,
      appearance: { ...prev.appearance, ...updates },
    }));
  };

  // Add Zoom Segment at current playhead
  const handleAddZoomAtPlayhead = () => {
    const start = Math.max(0, currentTime - 0.2);
    const end = Math.min(project.source.duration, start + (project.appearance.autoZoomDuration || 2.5));
    const newZoomId = `zoom_manual_${Date.now()}`;

    const newZoomItem: TimelineItem = {
      id: newZoomId,
      type: 'zoom',
      start: parseFloat(start.toFixed(2)),
      end: parseFloat(end.toFixed(2)),
      properties: {
        targetX: 0.5,
        targetY: 0.5,
        scale: project.appearance.autoZoomScale || 1.6,
        easing: project.appearance.zoomEasing || 'easeInOut',
        motionBlur: project.appearance.zoomMotionBlur ?? true,
        motionBlurIntensity: project.appearance.zoomMotionBlurIntensity ?? 70,
      },
    };

    commitProjectChange((prev) => ({
      ...prev,
      timeline: [...prev.timeline, newZoomItem],
    }));

    setSelectedZoomId(newZoomId);
    setSelectedItemId(newZoomId);
  };

  // Add Zoom Segment at specific time & target coordinates (for clicks & track clicking)
  const handleAddZoomAtTime = (time: number, targetX = 0.5, targetY = 0.5) => {
    const start = Math.max(0, time - 0.2);
    const end = Math.min(project.source.duration, start + (project.appearance.autoZoomDuration || 2.5));
    const newZoomId = `zoom_${Date.now()}_${Math.random().toString(36).substr(2, 4)}`;

    const newZoomItem: TimelineItem = {
      id: newZoomId,
      type: 'zoom',
      start: parseFloat(start.toFixed(2)),
      end: parseFloat(end.toFixed(2)),
      properties: {
        targetX: parseFloat(targetX.toFixed(3)),
        targetY: parseFloat(targetY.toFixed(3)),
        scale: project.appearance.autoZoomScale || 1.6,
        easing: project.appearance.zoomEasing || 'easeInOut',
        motionBlur: project.appearance.zoomMotionBlur ?? true,
        motionBlurIntensity: project.appearance.zoomMotionBlurIntensity ?? 70,
      },
    };

    commitProjectChange((prev) => ({
      ...prev,
      timeline: [...prev.timeline, newZoomItem],
    }));

    setSelectedZoomId(newZoomId);
    setSelectedItemId(newZoomId);
    setCurrentTime(parseFloat(time.toFixed(2)));
  };

  // Update Trim bounds (Trim In / Trim Out)
  const handleUpdateTrim = (newTrimStart: number, newTrimEnd: number) => {
    const validStart = Math.max(0, Math.min(newTrimStart, project.source.duration - 0.2));
    const validEnd = Math.max(validStart + 0.2, Math.min(newTrimEnd, project.source.duration));
    commitProjectChange((prev) => ({
      ...prev,
      source: {
        ...prev.source,
        trimStart: parseFloat(validStart.toFixed(2)),
        trimEnd: parseFloat(validEnd.toFixed(2)),
      },
    }));
    if (currentTime < validStart) setCurrentTime(validStart);
    if (currentTime > validEnd) setCurrentTime(validEnd);
  };

  // Update a Cut Segment's bounds
  const handleUpdateCutSegment = (cutId: string, updates: { start?: number; end?: number }) => {
    commitProjectChange((prev) => ({
      ...prev,
      timeline: prev.timeline.map((item) => {
        if (item.id === cutId && item.type === 'cut') {
          return {
            ...item,
            start: updates.start !== undefined ? updates.start : item.start,
            end: updates.end !== undefined ? updates.end : item.end,
          };
        }
        return item;
      }),
    }));
  };

  // Add Speed Ramp Segment
  const handleAddSpeedAtTime = (time: number, speed = 2) => {
    const start = Math.max(0, time);
    const end = Math.min(project.source.duration, start + 3);
    if (end - start < 0.3) return;
    const newId = `speed_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newItem: TimelineItem = {
      id: newId,
      type: 'speed',
      start: parseFloat(start.toFixed(2)),
      end: parseFloat(end.toFixed(2)),
      properties: { speed },
    };
    commitProjectChange((prev) => ({
      ...prev,
      timeline: [...prev.timeline, newItem],
    }));
    setSelectedSpeedId(newId);
    setSelectedZoomId(null);
    setSelectedAnnotationId(null);
    setSelectedItemId(newId);
  };

  // Update Speed Ramp Segment
  const handleUpdateSpeedSegment = (id: string, updates: { start?: number; end?: number; speed?: number }) => {
    commitProjectChange((prev) => ({
      ...prev,
      timeline: prev.timeline.map((item) => {
        if (item.id === id && item.type === 'speed') {
          return {
            ...item,
            start: updates.start !== undefined ? updates.start : item.start,
            end: updates.end !== undefined ? updates.end : item.end,
            properties: {
              ...item.properties,
              ...(updates.speed !== undefined ? { speed: updates.speed } : {}),
            },
          };
        }
        return item;
      }),
    }));
  };

  // Add Annotation / Privacy Blur Overlay
  const handleAddAnnotation = (kind: AnnotationKind) => {
    const start = Math.max(0, currentTime);
    const end = Math.min(project.source.duration, start + 3);
    const newId = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newItem: TimelineItem = {
      id: newId,
      type: 'annotation',
      start: parseFloat(start.toFixed(2)),
      end: parseFloat(Math.max(start + 0.5, end).toFixed(2)),
      properties: {
        kind,
        x: 0.36,
        y: 0.4,
        width: kind === 'arrow' ? 0.18 : 0.28,
        height: kind === 'arrow' ? 0.08 : 0.12,
        text: kind === 'text' ? 'Callout' : '',
        color: '#ffffff',
        bgColor: '#D90000',
        fontSize: 28,
        blurAmount: 18,
        blurStyle: 'blur',
        borderRadius: 10,
      },
    };
    commitProjectChange((prev) => ({
      ...prev,
      timeline: [...prev.timeline, newItem],
    }));
    setSelectedAnnotationId(newId);
    setSelectedZoomId(null);
    setSelectedSpeedId(null);
    setSelectedItemId(newId);
  };

  // Update Annotation / Blur Overlay
  const handleUpdateAnnotation = (id: string, updates: Partial<AnnotationItem>) => {
    commitProjectChange((prev) => ({
      ...prev,
      timeline: prev.timeline.map((item) => {
        if (item.id === id && item.type === 'annotation') {
          return {
            ...item,
            start: updates.start !== undefined ? updates.start : item.start,
            end: updates.end !== undefined ? updates.end : item.end,
            properties: {
              ...item.properties,
              ...(updates.kind !== undefined ? { kind: updates.kind } : {}),
              ...(updates.x !== undefined ? { x: updates.x } : {}),
              ...(updates.y !== undefined ? { y: updates.y } : {}),
              ...(updates.width !== undefined ? { width: updates.width } : {}),
              ...(updates.height !== undefined ? { height: updates.height } : {}),
              ...(updates.text !== undefined ? { text: updates.text } : {}),
              ...(updates.color !== undefined ? { color: updates.color } : {}),
              ...(updates.bgColor !== undefined ? { bgColor: updates.bgColor } : {}),
              ...(updates.fontSize !== undefined ? { fontSize: updates.fontSize } : {}),
              ...(updates.blurAmount !== undefined ? { blurAmount: updates.blurAmount } : {}),
              ...(updates.blurStyle !== undefined ? { blurStyle: updates.blurStyle } : {}),
              ...(updates.borderRadius !== undefined ? { borderRadius: updates.borderRadius } : {}),
            },
          };
        }
        return item;
      }),
    }));
  };

  // Update a Zoom Segment's target, scale, easing, or motion blur
  const handleUpdateZoomSegment = (zoomId: string, updates: Partial<ZoomSegment>) => {
    commitProjectChange((prev) => ({
      ...prev,
      timeline: prev.timeline.map((item) => {
        if (item.id === zoomId && item.type === 'zoom') {
          return {
            ...item,
            start: updates.start !== undefined ? updates.start : item.start,
            end: updates.end !== undefined ? updates.end : item.end,
            properties: {
              ...item.properties,
              ...(updates.targetX !== undefined ? { targetX: updates.targetX } : {}),
              ...(updates.targetY !== undefined ? { targetY: updates.targetY } : {}),
              ...(updates.scale !== undefined ? { scale: updates.scale } : {}),
              ...(updates.easing !== undefined ? { easing: updates.easing } : {}),
              ...(updates.motionBlur !== undefined ? { motionBlur: updates.motionBlur } : {}),
              ...(updates.motionBlurIntensity !== undefined ? { motionBlurIntensity: updates.motionBlurIntensity } : {}),
            },
          };
        }
        return item;
      }),
    }));
  };

  // Update zoom target coordinates by dragging on canvas
  const handleUpdateZoomTarget = (zoomId: string, targetX: number, targetY: number) => {
    handleUpdateZoomSegment(zoomId, { targetX, targetY });
  };

  // AI Auto-Detection of Zooms from recording interactions, clicks, and dwell telemetry
  const handleAutoDetectZooms = () => {
    const detected = generateAutoZoomSegments(
      project.metadata || { cursor: [], clicks: [], keyboard: [], bookmarks: [] },
      project.source.duration,
      project.appearance.autoZoomScale,
      project.appearance.autoZoomDuration
    );

    if (detected.length === 0) {
      alert('No significant interaction hotspots detected to auto-zoom.');
      return;
    }

    const newTimelineItems: TimelineItem[] = detected.map((z) => ({
      id: z.id,
      type: 'zoom',
      start: z.start,
      end: z.end,
      properties: {
        targetX: z.targetX,
        targetY: z.targetY,
        scale: z.scale,
        easing: z.easing,
      },
    }));

    // Filter out previous zoom items and append newly detected
    setProject((prev) => ({
      ...prev,
      timeline: [...prev.timeline.filter((item) => item.type !== 'zoom'), ...newTimelineItems],
    }));

    if (detected.length > 0) {
      setSelectedZoomId(detected[0].id);
      setCurrentTime(detected[0].start);
    }
  };

  // Split Clip at current playhead position
  const handleSplitClip = () => {
    if (currentTime <= 0.2 || currentTime >= project.source.duration - 0.2) return;

    // Check if there's already a cut starting here
    const newCutId = `cut_${Date.now()}`;
    const cutEnd = Math.min(project.source.duration, currentTime + 1.5);

    const newCutItem: TimelineItem = {
      id: newCutId,
      type: 'cut',
      start: parseFloat(currentTime.toFixed(2)),
      end: parseFloat(cutEnd.toFixed(2)),
      properties: {},
    };

    commitProjectChange((prev) => ({
      ...prev,
      timeline: [...prev.timeline, newCutItem],
    }));
    setSelectedItemId(newCutId);
  };

  // Remove Timeline Item
  const handleRemoveTimelineItem = (id: string) => {
    commitProjectChange((prev) => ({
      ...prev,
      timeline: prev.timeline.filter((item) => item.id !== id),
    }));
    if (selectedZoomId === id) {
      setSelectedZoomId(null);
    }
    if (selectedSpeedId === id) {
      setSelectedSpeedId(null);
    }
    if (selectedAnnotationId === id) {
      setSelectedAnnotationId(null);
    }
    if (selectedItemId === id) {
      setSelectedItemId(null);
    }
  };

  const handleSetCaptions = (segments: CaptionSegment[]) => {
    const captionItems = segments.map((seg) => ({
      id: seg.id,
      type: 'caption' as const,
      start: seg.start,
      end: seg.end,
      properties: {
        text: seg.text,
        words: seg.words || [],
      },
    }));
    commitProjectChange((prev) => ({
      ...prev,
      appearance: {
        ...prev.appearance,
        captionsEnabled: true,
      },
      timeline: [...prev.timeline.filter((item) => item.type !== 'caption'), ...captionItems],
    }));
  };

  const handleUpdateCaptionText = (id: string, text: string) => {
    commitProjectChange((prev) => ({
      ...prev,
      timeline: prev.timeline.map((item) =>
        item.id === id ? { ...item, properties: { ...item.properties, text } } : item
      ),
    }));
  };

  const handleCutTimeRange = (start: number, end: number) => {
    if (end <= start) return;
    commitProjectChange((prev) => ({
      ...prev,
      timeline: [
        ...prev.timeline,
        {
          id: `cut_tx_${Date.now()}`,
          type: 'cut' as const,
          start,
          end,
          properties: {},
        },
      ],
    }));
  };

  // Quick Draft Save
  const handleQuickSave = async () => {
    try {
      setIsQuickSaving(true);
      const thumb = await generateThumbnailFromBlob(project.source.videoBlob);
      const record: SavedRecording = {
        id: project.id,
        title: project.title,
        blob: project.source.videoBlob,
        mimeType: project.source.mimeType,
        duration: project.source.duration,
        size: project.source.videoBlob.size,
        createdAt: project.createdAt || Date.now(),
        thumbnailUrl: thumb,
        mode: 'screen_cam',
        resolution: `${project.source.width}x${project.source.height}`,
        fps: project.source.fps,
        bookmarks: project.bookmarks,
        tags: ['draft'],
        metadata: project.metadata,
        project,
      };
      await saveRecordingToDB(record);
      setIsQuickSaved(true);
      setTimeout(() => setIsQuickSaved(false), 3000);
    } catch (err) {
      console.error('Failed to quick-save:', err);
    } finally {
      setIsQuickSaving(false);
    }
  };

  // Keyboard Shortcuts (Space, Arrow keys, Undo/Redo, Delete, S cut, I/O trim, F fullscreen)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }

      const isMod = e.ctrlKey || e.metaKey;
      if (isMod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
        return;
      }
      if (isMod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.code === 'Space') {
        e.preventDefault();
        togglePlay();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setCurrentTime((t) => Math.max(0, t - (e.shiftKey ? 5 : 1)));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setCurrentTime((t) => Math.min(project.source.duration, t + (e.shiftKey ? 5 : 1)));
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedItemId) {
        e.preventDefault();
        handleRemoveTimelineItem(selectedItemId);
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        handleSplitClip();
      } else if (e.key === 'i' || e.key === 'I') {
        e.preventDefault();
        handleUpdateTrim(currentTime, project.source.trimEnd ?? project.source.duration);
      } else if (e.key === 'o' || e.key === 'O') {
        e.preventDefault();
        handleUpdateTrim(project.source.trimStart ?? 0, currentTime);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        toggleFullscreen();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    togglePlay,
    toggleFullscreen,
    project.source.duration,
    project.source.trimStart,
    project.source.trimEnd,
    currentTime,
    selectedItemId,
    handleUndo,
    handleRedo,
  ]);

  return (
    <div className="flex-1 flex flex-col h-[calc(100vh-2.75rem)] sm:h-[calc(100vh-3rem)] bg-slate-100 dark:bg-[#161A22] text-slate-900 dark:text-[#EDEDED] overflow-hidden select-none font-sans transition-colors">
      {/* Main Studio Middle Area (Center-Left Preview Viewport + Right Inspector) */}
      <div className="flex-1 flex overflow-hidden min-h-0 min-w-0">
        {/* Center-Left: Video Viewport + Transport Scrubber Bar */}
        <div
          ref={viewportRef}
          className={`flex-1 flex flex-col overflow-hidden bg-slate-200/60 dark:bg-[#141820] relative min-h-0 min-w-0 transition-colors ${
            isFullscreen ? 'fixed inset-0 z-50 bg-[#12161E]' : ''
          }`}
        >
          {/* Main Video Viewport Canvas */}
          <div className="flex-1 flex items-center justify-center p-1.5 overflow-hidden relative min-h-0 min-w-0 w-full h-full">
            {/* Quick Button to Re-expand Studio Inspector if collapsed */}
            {isToolsCollapsed && (
              <button
                type="button"
                onClick={() => setIsToolsCollapsed(false)}
                className="absolute top-4 right-4 z-40 flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/90 dark:bg-[#232936]/95 hover:bg-white dark:hover:bg-[#2B3242] text-slate-800 dark:text-zinc-200 text-xs font-bold shadow-lg border border-slate-200 dark:border-white/15 backdrop-blur-md transition-all cursor-pointer hover:scale-105"
                aria-label="Expand Studio Inspector"
              >
                <ArrowLeft01Icon className="w-3.5 h-3.5 text-[#D90000]" />
                <span>Studio Inspector</span>
              </button>
            )}

            <PreviewCanvas
              project={project}
              currentTime={currentTime}
              isPlaying={isPlaying}
              volume={volume}
              isMuted={isMuted}
              onTimeUpdate={(t) => setCurrentTime(t)}
              onPlayingChange={(playing) => setIsPlaying(playing)}
              selectedZoomId={selectedZoomId}
              onUpdateZoomTarget={handleUpdateZoomTarget}
              selectedAnnotationId={selectedAnnotationId}
              onUpdateAnnotationPosition={(id, x, y) => handleUpdateAnnotation(id, { x, y })}
              onUpdateAnnotationRect={(id, r) => handleUpdateAnnotation(id, r)}
              onSelectAnnotation={(id) => {
                setSelectedAnnotationId(id);
                setSelectedZoomId(null);
                setSelectedSpeedId(null);
                setSelectedItemId(id);
              }}
              onUpdateCameraPosition={(xPct, yPct) =>
                handleUpdateAppearance({
                  cameraPosition: 'custom',
                  cameraCustomX: xPct,
                  cameraCustomY: yPct,
                })
              }
            />

            {/* Floating Fullscreen Exit Button */}
            {isFullscreen && (
              <div className="absolute top-4 right-4 z-40">
                <button
                  onClick={toggleFullscreen}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-black/75 hover:bg-black/90 text-white text-xs font-semibold backdrop-blur-md border border-white/20 shadow-lg cursor-pointer transition-all"
                  aria-label="Exit Fullscreen (ESC / F)"
                >
                  <Minimize01Icon className="w-4 h-4 text-blue-400" />
                  <span>Exit Fullscreen (ESC)</span>
                </button>
              </div>
            )}
          </div>

          {/* Under-Preview Video Transport & Scrubber Bar */}
          <div className="h-10 bg-white dark:bg-[#1E232E] border-t border-slate-200 dark:border-white/10 px-4 flex items-center justify-between shrink-0 select-none transition-colors">
            {/* Left Transport Info + Undo/Redo */}
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
              <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#252C3B] border border-slate-200 dark:border-white/10 font-mono text-[10px] text-slate-700 dark:text-zinc-300">
                {project.source.width}×{project.source.height}
              </span>
              <span className="hidden sm:inline font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                {project.appearance.aspectRatio}
              </span>
              <div className="flex items-center gap-1 ml-1 pl-2 border-l border-slate-200 dark:border-white/10">
                <button
                  type="button"
                  onClick={handleUndo}
                  disabled={!canUndo}
                  title="Undo (Ctrl/Cmd+Z)"
                  aria-label="Undo"
                  className="p-1.5 rounded-lg text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#2B3242] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <Undo2 className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={handleRedo}
                  disabled={!canRedo}
                  title="Redo (Ctrl/Cmd+Shift+Z)"
                  aria-label="Redo"
                  className="p-1.5 rounded-lg text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#2B3242] disabled:opacity-35 disabled:cursor-not-allowed cursor-pointer transition-colors"
                >
                  <Redo2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Center Playback Transport Buttons */}
            <div className="flex items-center gap-3">
              <div className="relative group">
                <button
                  onClick={() => setCurrentTime((t) => Math.max(0, t - 5))}
                  className="p-1.5 rounded-lg text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#2B3242] transition-colors cursor-pointer"
                  aria-label="Rewind 5s"
                >
                  <ArrowLeft01Icon className="w-4 h-4" />
                </button>
                <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-all duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1 rounded-lg bg-slate-900/95 dark:bg-white/95 text-white dark:text-slate-950 text-xs font-semibold shadow-xl whitespace-nowrap z-50 border border-white/10 dark:border-black/10">
                  Rewind 5s
                </div>
              </div>

              <div className="relative group">
                <button
                  onClick={togglePlay}
                  className="w-8 h-8 rounded-full bg-[#D90000] hover:bg-[#b80000] text-white flex items-center justify-center shadow-md shadow-[#D90000]/25 transition-transform active:scale-95 cursor-pointer font-bold"
                  aria-label="Play / Pause (Space)"
                >
                  {isPlaying ? <PauseIcon className="w-4 h-4" /> : <PlayIcon className="w-4 h-4 ml-0.5" />}
                </button>
                <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-all duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1 rounded-lg bg-slate-900/95 dark:bg-white/95 text-white dark:text-slate-950 text-xs font-semibold shadow-xl whitespace-nowrap z-50 border border-white/10 dark:border-black/10">
                  {isPlaying ? 'Pause (Space)' : 'Play (Space)'}
                </div>
              </div>

              <div className="relative group">
                <button
                  onClick={() => setCurrentTime((t) => Math.min(project.source.duration, t + 5))}
                  className="p-1.5 rounded-lg text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#2B3242] transition-colors cursor-pointer"
                  aria-label="Forward 5s"
                >
                  <ArrowRight01Icon className="w-4 h-4" />
                </button>
                <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-all duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1 rounded-lg bg-slate-900/95 dark:bg-white/95 text-white dark:text-slate-950 text-xs font-semibold shadow-xl whitespace-nowrap z-50 border border-white/10 dark:border-black/10">
                  Forward 5s
                </div>
              </div>
            </div>

            {/* Right Transport Controls (Volume + Maximize Fullscreen) */}
            <div className="flex items-center gap-3 text-xs">
              <div className="flex items-center gap-2">
                <div className="relative group flex items-center">
                  <button
                    onClick={() => setIsMuted((m) => !m)}
                    className="text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white transition-colors cursor-pointer"
                    aria-label={isMuted ? 'Unmute' : 'Mute'}
                  >
                    <VolumeHighIcon className="w-4 h-4" />
                  </button>
                  <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-all duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2.5 py-1 rounded-lg bg-slate-900/95 dark:bg-white/95 text-white dark:text-slate-950 text-xs font-semibold shadow-xl whitespace-nowrap z-50 border border-white/10 dark:border-black/10">
                    {isMuted ? 'Unmute' : 'Mute'}
                  </div>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={isMuted ? 0 : volume}
                  onChange={(e) => {
                    setVolume(parseInt(e.target.value, 10));
                    setIsMuted(false);
                  }}
                  className="w-16 h-1 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000]"
                />
              </div>

              {/* Maximize Fullscreen Button beside Volume */}
              <div className="relative group">
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#2B3242] transition-colors cursor-pointer"
                  aria-label={isFullscreen ? 'Exit Fullscreen (F)' : 'Maximize Video (F)'}
                >
                  {isFullscreen ? (
                    <Minimize01Icon className="w-4 h-4 text-[#D90000]" />
                  ) : (
                    <Maximize01Icon className="w-4 h-4" />
                  )}
                </button>
                <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-all duration-150 absolute bottom-full right-0 mb-2 px-2.5 py-1 rounded-lg bg-slate-900/95 dark:bg-white/95 text-white dark:text-slate-950 text-xs font-semibold shadow-xl whitespace-nowrap z-50 border border-white/10 dark:border-black/10">
                  {isFullscreen ? 'Exit Fullscreen (F)' : 'Maximize Video (F)'}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Panel Resize Drag Handle */}
        {!isToolsCollapsed && (
          <div
            onMouseDown={(e) => {
              e.preventDefault();
              setIsDraggingToolsResize(true);
            }}
            className="w-1.5 hover:w-2 -mr-1 z-20 cursor-col-resize hover:bg-[#D90000]/60 active:bg-[#D90000] transition-colors flex items-center justify-center group shrink-0 select-none"
            aria-label="Drag to resize studio inspector"
          >
            <div className="w-[2px] h-6 bg-slate-300 dark:bg-zinc-700 group-hover:bg-[#D90000] rounded-full transition-colors" />
          </div>
        )}

        {/* Right Sidebar: OpenScreen-style Tabbed Inspector */}
        <Inspector
          project={project}
          onUpdateAppearance={handleUpdateAppearance}
          selectedZoomId={selectedZoomId}
          onAddZoomAtPlayhead={handleAddZoomAtPlayhead}
          onUpdateZoomSegment={handleUpdateZoomSegment}
          onRemoveZoomSegment={handleRemoveTimelineItem}
          selectedSpeedId={selectedSpeedId}
          onAddSpeedAtTime={handleAddSpeedAtTime}
          onUpdateSpeedSegment={handleUpdateSpeedSegment}
          onRemoveTimelineItem={handleRemoveTimelineItem}
          selectedAnnotationId={selectedAnnotationId}
          onSelectAnnotation={(id) => {
            setSelectedAnnotationId(id);
            setSelectedZoomId(null);
            setSelectedSpeedId(null);
            setSelectedItemId(id);
          }}
          onAddAnnotation={handleAddAnnotation}
          onUpdateAnnotation={handleUpdateAnnotation}
          customLayoutSnapshot={customLayoutSnapshot}
          onRestoreCustomLayout={() => {
            if (customLayoutSnapshot) {
              handleUpdateAppearance(customLayoutSnapshot);
            }
          }}
          currentTime={currentTime}
          onSetCaptions={handleSetCaptions}
          onUpdateCaptionText={handleUpdateCaptionText}
          onCutTimeRange={handleCutTimeRange}
          onSeekToTime={(t) => setCurrentTime(t)}
          width={toolsWidth}
          isCollapsed={isToolsCollapsed}
          onToggleCollapse={() => setIsToolsCollapsed((prev) => !prev)}
        />
      </div>

      {/* Bottom Multi-Track Timeline with Resize and Minimize Support */}
      <Timeline
        project={project}
        currentTime={currentTime}
        duration={project.source.duration}
        isPlaying={isPlaying}
        onSeek={(t) => setCurrentTime(t)}
        onTogglePlay={togglePlay}
        onAddZoom={handleAddZoomAtPlayhead}
        onAddZoomAtTime={handleAddZoomAtTime}
        onSplitClip={handleSplitClip}
        selectedZoomId={selectedZoomId}
        onSelectZoom={(id) => {
          setSelectedZoomId(id);
          if (id) {
            setSelectedSpeedId(null);
            setSelectedAnnotationId(null);
          }
        }}
        selectedSpeedId={selectedSpeedId}
        onSelectSpeed={(id) => {
          setSelectedSpeedId(id);
          if (id) {
            setSelectedZoomId(null);
            setSelectedAnnotationId(null);
          }
        }}
        selectedAnnotationId={selectedAnnotationId}
        onSelectAnnotation={(id) => {
          setSelectedAnnotationId(id);
          if (id) {
            setSelectedZoomId(null);
            setSelectedSpeedId(null);
          }
        }}
        selectedItemId={selectedItemId}
        onSelectItem={(id) => setSelectedItemId(id)}
        onRemoveTimelineItem={handleRemoveTimelineItem}
        onUpdateZoomSegment={handleUpdateZoomSegment}
        onUpdateCutSegment={handleUpdateCutSegment}
        onAddSpeedAtTime={handleAddSpeedAtTime}
        onUpdateSpeedSegment={handleUpdateSpeedSegment}
        onUpdateAnnotationSegment={(id, updates) => handleUpdateAnnotation(id, updates)}
        onUpdateTrim={handleUpdateTrim}
        isCollapsed={isTimelineCollapsed}
        onToggleCollapse={() => {
          setIsTimelineCollapsed((prev) => {
            if (!prev) {
              lastExpandedTimelineHeightRef.current = timelineHeight;
              return true;
            } else {
              setTimelineHeight(lastExpandedTimelineHeightRef.current || 200);
              return false;
            }
          });
        }}
        height={timelineHeight}
        onStartResizeDrag={(e) => {
          e.preventDefault();
          setIsDraggingTimelineResize(true);
        }}
      />

      {/* Export Studio Modal */}
      {isExportModalOpen && (
        <ExportModal
          project={project}
          initialAppearance={initialAppearanceRef.current}
          onClose={() => setIsExportModalOpen(false)}
          onSavedToLibrary={() => {
            setIsExportModalOpen(false);
            onSavedToLibrary();
          }}
        />
      )}
      <YouTubeUploadModal
        isOpen={isYouTubeModalOpen}
        onClose={() => setIsYouTubeModalOpen(false)}
        videoBlob={videoBlob}
        defaultTitle={project.title}
      />
    </div>
  );
};
