import React, { useRef, useState, useEffect, useMemo, useCallback } from 'react';
import {
  Film01Icon,
  Search01Icon,
  Add01Icon,
  ArrowDown01Icon,
  ArrowUp01Icon,
} from 'hugeicons-react';
import { ZoomIn, ZoomOut, Scissors, Gauge, MessageSquarePlus } from 'lucide-react';
import { Project, ZoomSegment } from '../../types';
import { extractAnnotationItems, extractCutSegments, extractSpeedSegments, extractZoomSegments } from '../../services/editorEngine';
import { extractAudioWaveform } from '../../services/waveformExtractor';
import { useLanguage } from '../../context/LanguageContext';

interface TimelineProps {
  project: Project;
  currentTime: number;
  duration: number;
  isPlaying?: boolean;
  onSeek: (time: number) => void;
  onTogglePlay?: () => void;
  onAddZoom?: () => void;
  onAddZoomAtTime?: (time: number, targetX?: number, targetY?: number) => void;
  onSplitClip?: () => void;
  selectedZoomId?: string | null;
  onSelectZoom?: (zoomId: string | null) => void;
  selectedItemId?: string | null;
  onSelectItem?: (id: string | null) => void;
  onRemoveTimelineItem?: (id: string) => void;
  onUpdateZoomSegment?: (id: string, updates: Partial<ZoomSegment>) => void;
  onUpdateCutSegment?: (id: string, updates: { start?: number; end?: number }) => void;
  onAddSpeedAtTime?: (time: number, speed?: number) => void;
  onUpdateSpeedSegment?: (id: string, updates: { start?: number; end?: number; speed?: number }) => void;
  selectedSpeedId?: string | null;
  onSelectSpeed?: (id: string | null) => void;
  onUpdateAnnotationSegment?: (id: string, updates: { start?: number; end?: number }) => void;
  selectedAnnotationId?: string | null;
  onSelectAnnotation?: (id: string | null) => void;
  onUpdateTrim?: (start: number, end: number) => void;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
  height?: number;
  onStartResizeDrag?: (e: React.MouseEvent) => void;
}

interface DragState {
  type:
    | 'trim-start'
    | 'trim-end'
    | 'zoom-start'
    | 'zoom-end'
    | 'zoom-move'
    | 'cut-start'
    | 'cut-end'
    | 'cut-move'
    | 'speed-start'
    | 'speed-end'
    | 'speed-move'
    | 'ann-start'
    | 'ann-end'
    | 'ann-move'
    | 'scrub';
  id?: string;
  initialStartX: number;
  initialStart: number;
  initialEnd: number;
}

interface ZoomHoverState {
  time: number;
  percent: number;
}

const MIN_TIMELINE_ZOOM = 1;
const MAX_TIMELINE_ZOOM = 8;

export const Timeline: React.FC<TimelineProps> = ({
  project,
  currentTime,
  duration,
  onSeek,
  onAddZoom,
  onSplitClip,
  onRemoveTimelineItem,
  onUpdateTrim,
  selectedZoomId,
  onSelectZoom,
  selectedItemId,
  onSelectItem,
  onUpdateZoomSegment,
  onUpdateCutSegment,
  onAddSpeedAtTime,
  onUpdateSpeedSegment,
  selectedSpeedId,
  onSelectSpeed,
  onUpdateAnnotationSegment,
  selectedAnnotationId,
  onSelectAnnotation,
  onAddZoomAtTime,
  isCollapsed = false,
  onToggleCollapse,
  height = 200,
  onStartResizeDrag,
}) => {
  const { t } = useLanguage();
  const scrollViewportRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const zoomTrackRef = useRef<HTMLDivElement | null>(null);
  const speedTrackRef = useRef<HTMLDivElement | null>(null);

  const [dragState, setDragState] = useState<DragState | null>(null);
  const [snapGuideTime, setSnapGuideTime] = useState<number | null>(null);
  const [zoomHover, setZoomHover] = useState<ZoomHoverState | null>(null);
  const [timelineHoverTime, setTimelineHoverTime] = useState<number | null>(null);
  const [timelineHoverPercent, setTimelineHoverPercent] = useState<number | null>(null);
  const [timelineZoom, setTimelineZoom] = useState<number>(1);
  const [waveformPeaks, setWaveformPeaks] = useState<number[]>([]);
  const [isAnnotateCollapsed, setIsAnnotateCollapsed] = useState<boolean>(false);

  // Scaled track heights when resized (compact by default so preview stage stays large)
  const videoTrackHeightPx = height ? Math.max(40, Math.min(72, Math.round(height * 0.36))) : 48;
  const zoomTrackHeightPx = height ? Math.max(30, Math.min(54, Math.round(height * 0.25))) : 34;

  const safeDuration = Math.max(1, duration || project.source.duration || 1);
  const cutSegments = extractCutSegments(project.timeline);
  const zoomSegments = extractZoomSegments(project.timeline);
  const speedSegments = extractSpeedSegments(project.timeline);
  const annotationItems = extractAnnotationItems(project.timeline);
  const bookmarks = project.bookmarks || [];

  const trimStart = project.source.trimStart ?? 0;
  const trimEnd = project.source.trimEnd ?? safeDuration;
  const defaultZoomDuration = project.appearance?.autoZoomDuration || 2.5;

  // Decode real audio waveform once per videoBlob
  useEffect(() => {
    let cancelled = false;
    extractAudioWaveform(project.source.videoBlob, 180)
      .then((peaks) => {
        if (!cancelled) setWaveformPeaks(peaks);
      })
      .catch(() => {
        if (!cancelled) setWaveformPeaks([]);
      });
    return () => {
      cancelled = true;
    };
  }, [project.source.videoBlob]);

  // Subtle fallback bars if video has no audio track
  const displayWaveform = useMemo(() => {
    if (waveformPeaks.length > 0) return waveformPeaks;
    return Array.from({ length: 64 }, () => 0.14);
  }, [waveformPeaks]);

  // Magnetic snapping helper
  const snapThreshold = useMemo(() => {
    return Math.min(0.4, Math.max(0.05, (safeDuration / timelineZoom) * 0.012));
  }, [safeDuration, timelineZoom]);

  const getSnapTargets = useCallback(
    (excludeId?: string, includeTrim = true): number[] => {
      const targets: number[] = [0, safeDuration, currentTime];
      if (includeTrim) {
        targets.push(trimStart, trimEnd);
      }
      bookmarks.forEach((b) => targets.push(b.timestamp));
      cutSegments.forEach((c) => {
        if (c.id !== excludeId) targets.push(c.start, c.end);
      });
      zoomSegments.forEach((z) => {
        if (z.id !== excludeId) targets.push(z.start, z.end);
      });
      return targets;
    },
    [safeDuration, currentTime, trimStart, trimEnd, bookmarks, cutSegments, zoomSegments]
  );

  const applySnap = useCallback(
    (rawTime: number, targets: number[]): { value: number; snappedTo: number | null } => {
      let best = rawTime;
      let bestDist = snapThreshold;
      let snappedTo: number | null = null;
      for (const target of targets) {
        const dist = Math.abs(rawTime - target);
        if (dist < bestDist) {
          bestDist = dist;
          best = target;
          snappedTo = target;
        }
      }
      return { value: best, snappedTo };
    },
    [snapThreshold]
  );

  // Format time helpers
  const formatTimecode = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const remainderSecs = Math.floor(secs % 60);
    const tenths = Math.floor((secs % 1) * 10);
    return `${mins.toString().padStart(2, '0')}:${remainderSecs.toString().padStart(2, '0')}.${tenths}`;
  };

  const formatShortTime = (secs: number) => {
    const mins = Math.floor(secs / 60);
    const rem = Math.floor(secs % 60);
    return `${mins}:${rem.toString().padStart(2, '0')}`;
  };

  // Ctrl/Cmd + Wheel zoom on timeline
  const handleWheelZoom = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!e.ctrlKey && !e.metaKey) return;
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.25 : 0.8;
    setTimelineZoom((prev) =>
      Math.max(MIN_TIMELINE_ZOOM, Math.min(MAX_TIMELINE_ZOOM, parseFloat((prev * factor).toFixed(2))))
    );
  };

  // Scrubber dragging & seeking
  const handleTimelineClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragState || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const clickX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const targetTime = (clickX / rect.width) * safeDuration;
    onSeek(parseFloat(targetTime.toFixed(2)));
  };

  // Timeline-wide hover tracker for ghost playhead
  const handleTimelineMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!containerRef.current || dragState) return;
    const rect = containerRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const percent = (x / rect.width) * 100;
    const time = (x / rect.width) * safeDuration;
    setTimelineHoverPercent(percent);
    setTimelineHoverTime(parseFloat(time.toFixed(2)));
  };

  const handleTimelineMouseLeave = () => {
    setTimelineHoverTime(null);
    setTimelineHoverPercent(null);
  };

  // Zoom track hover handler
  const handleZoomTrackMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragState || !zoomTrackRef.current) return;
    const rect = zoomTrackRef.current.getBoundingClientRect();
    const offsetX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const percent = (offsetX / rect.width) * 100;
    const time = (offsetX / rect.width) * safeDuration;
    setZoomHover({
      time: parseFloat(time.toFixed(2)),
      percent,
    });
  };

  const handleZoomTrackMouseLeave = () => {
    setZoomHover(null);
  };

  // Click on Zoom Track adds a zoom segment at that point
  const handleZoomTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (dragState || !onAddZoomAtTime || !zoomTrackRef.current) return;
    const rect = zoomTrackRef.current.getBoundingClientRect();
    const offsetX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
    const targetTime = (offsetX / rect.width) * safeDuration;
    onAddZoomAtTime(parseFloat(targetTime.toFixed(2)));
  };

  // Drag & Resize Listeners for Trim, Cuts, Zooms, and Scrubbing
  useEffect(() => {
    if (!dragState) return;

    const handleMouseMove = (e: MouseEvent) => {
      if (!containerRef.current) return;
      const rect = containerRef.current.getBoundingClientRect();
      const deltaX = e.clientX - dragState.initialStartX;
      const deltaTime = (deltaX / rect.width) * safeDuration;

      if (dragState.type === 'trim-start') {
        const rawStart = Math.max(0, Math.min(dragState.initialEnd - 0.3, dragState.initialStart + deltaTime));
        const { value, snappedTo } = applySnap(rawStart, getSnapTargets(undefined, false));
        const clamped = Math.max(0, Math.min(dragState.initialEnd - 0.3, value));
        setSnapGuideTime(snappedTo);
        onUpdateTrim?.(parseFloat(clamped.toFixed(2)), dragState.initialEnd);
      } else if (dragState.type === 'trim-end') {
        const rawEnd = Math.max(dragState.initialStart + 0.3, Math.min(safeDuration, dragState.initialEnd + deltaTime));
        const { value, snappedTo } = applySnap(rawEnd, getSnapTargets(undefined, false));
        const clamped = Math.max(dragState.initialStart + 0.3, Math.min(safeDuration, value));
        setSnapGuideTime(snappedTo);
        onUpdateTrim?.(dragState.initialStart, parseFloat(clamped.toFixed(2)));
      } else if (dragState.type === 'cut-start' && dragState.id && onUpdateCutSegment) {
        const rawStart = Math.max(0, Math.min(dragState.initialEnd - 0.2, dragState.initialStart + deltaTime));
        const { value, snappedTo } = applySnap(rawStart, getSnapTargets(dragState.id));
        const clamped = Math.max(0, Math.min(dragState.initialEnd - 0.2, value));
        setSnapGuideTime(snappedTo);
        onUpdateCutSegment(dragState.id, { start: parseFloat(clamped.toFixed(2)) });
      } else if (dragState.type === 'cut-end' && dragState.id && onUpdateCutSegment) {
        const rawEnd = Math.max(dragState.initialStart + 0.2, Math.min(safeDuration, dragState.initialEnd + deltaTime));
        const { value, snappedTo } = applySnap(rawEnd, getSnapTargets(dragState.id));
        const clamped = Math.max(dragState.initialStart + 0.2, Math.min(safeDuration, value));
        setSnapGuideTime(snappedTo);
        onUpdateCutSegment(dragState.id, { end: parseFloat(clamped.toFixed(2)) });
      } else if (dragState.type === 'cut-move' && dragState.id && onUpdateCutSegment) {
        const segDuration = dragState.initialEnd - dragState.initialStart;
        const rawStart = Math.max(0, Math.min(safeDuration - segDuration, dragState.initialStart + deltaTime));
        const { value, snappedTo } = applySnap(rawStart, getSnapTargets(dragState.id));
        const clampedStart = Math.max(0, Math.min(safeDuration - segDuration, value));
        setSnapGuideTime(snappedTo);
        onUpdateCutSegment(dragState.id, {
          start: parseFloat(clampedStart.toFixed(2)),
          end: parseFloat((clampedStart + segDuration).toFixed(2)),
        });
      } else if (dragState.type === 'zoom-start' && dragState.id && onUpdateZoomSegment) {
        const rawStart = Math.max(0, Math.min(dragState.initialEnd - 0.3, dragState.initialStart + deltaTime));
        const { value, snappedTo } = applySnap(rawStart, getSnapTargets(dragState.id));
        const clamped = Math.max(0, Math.min(dragState.initialEnd - 0.3, value));
        setSnapGuideTime(snappedTo);
        onUpdateZoomSegment(dragState.id, { start: parseFloat(clamped.toFixed(2)) });
      } else if (dragState.type === 'zoom-end' && dragState.id && onUpdateZoomSegment) {
        const rawEnd = Math.max(dragState.initialStart + 0.3, Math.min(safeDuration, dragState.initialEnd + deltaTime));
        const { value, snappedTo } = applySnap(rawEnd, getSnapTargets(dragState.id));
        const clamped = Math.max(dragState.initialStart + 0.3, Math.min(safeDuration, value));
        setSnapGuideTime(snappedTo);
        onUpdateZoomSegment(dragState.id, { end: parseFloat(clamped.toFixed(2)) });
      } else if (dragState.type === 'zoom-move' && dragState.id && onUpdateZoomSegment) {
        const segDuration = dragState.initialEnd - dragState.initialStart;
        const rawStart = Math.max(0, Math.min(safeDuration - segDuration, dragState.initialStart + deltaTime));
        const { value, snappedTo } = applySnap(rawStart, getSnapTargets(dragState.id));
        const clampedStart = Math.max(0, Math.min(safeDuration - segDuration, value));
        setSnapGuideTime(snappedTo);
        onUpdateZoomSegment(dragState.id, {
          start: parseFloat(clampedStart.toFixed(2)),
          end: parseFloat((clampedStart + segDuration).toFixed(2)),
        });
      } else if (dragState.type === 'speed-start' && dragState.id && onUpdateSpeedSegment) {
        const rawStart = Math.max(0, Math.min(dragState.initialEnd - 0.3, dragState.initialStart + deltaTime));
        const { value, snappedTo } = applySnap(rawStart, getSnapTargets(dragState.id));
        const clamped = Math.max(0, Math.min(dragState.initialEnd - 0.3, value));
        setSnapGuideTime(snappedTo);
        onUpdateSpeedSegment(dragState.id, { start: parseFloat(clamped.toFixed(2)) });
      } else if (dragState.type === 'speed-end' && dragState.id && onUpdateSpeedSegment) {
        const rawEnd = Math.max(dragState.initialStart + 0.3, Math.min(safeDuration, dragState.initialEnd + deltaTime));
        const { value, snappedTo } = applySnap(rawEnd, getSnapTargets(dragState.id));
        const clamped = Math.max(dragState.initialStart + 0.3, Math.min(safeDuration, value));
        setSnapGuideTime(snappedTo);
        onUpdateSpeedSegment(dragState.id, { end: parseFloat(clamped.toFixed(2)) });
      } else if (dragState.type === 'speed-move' && dragState.id && onUpdateSpeedSegment) {
        const segDuration = dragState.initialEnd - dragState.initialStart;
        const rawStart = Math.max(0, Math.min(safeDuration - segDuration, dragState.initialStart + deltaTime));
        const { value, snappedTo } = applySnap(rawStart, getSnapTargets(dragState.id));
        const clampedStart = Math.max(0, Math.min(safeDuration - segDuration, value));
        setSnapGuideTime(snappedTo);
        onUpdateSpeedSegment(dragState.id, {
          start: parseFloat(clampedStart.toFixed(2)),
          end: parseFloat((clampedStart + segDuration).toFixed(2)),
        });
      } else if (dragState.type === 'ann-start' && dragState.id && onUpdateAnnotationSegment) {
        const rawStart = Math.max(0, Math.min(dragState.initialEnd - 0.3, dragState.initialStart + deltaTime));
        const { value, snappedTo } = applySnap(rawStart, getSnapTargets(dragState.id));
        const clamped = Math.max(0, Math.min(dragState.initialEnd - 0.3, value));
        setSnapGuideTime(snappedTo);
        onUpdateAnnotationSegment(dragState.id, { start: parseFloat(clamped.toFixed(2)) });
      } else if (dragState.type === 'ann-end' && dragState.id && onUpdateAnnotationSegment) {
        const rawEnd = Math.max(dragState.initialStart + 0.3, Math.min(safeDuration, dragState.initialEnd + deltaTime));
        const { value, snappedTo } = applySnap(rawEnd, getSnapTargets(dragState.id));
        const clamped = Math.max(dragState.initialStart + 0.3, Math.min(safeDuration, value));
        setSnapGuideTime(snappedTo);
        onUpdateAnnotationSegment(dragState.id, { end: parseFloat(clamped.toFixed(2)) });
      } else if (dragState.type === 'ann-move' && dragState.id && onUpdateAnnotationSegment) {
        const segDuration = dragState.initialEnd - dragState.initialStart;
        const rawStart = Math.max(0, Math.min(safeDuration - segDuration, dragState.initialStart + deltaTime));
        const { value, snappedTo } = applySnap(rawStart, getSnapTargets(dragState.id));
        const clampedStart = Math.max(0, Math.min(safeDuration - segDuration, value));
        setSnapGuideTime(snappedTo);
        onUpdateAnnotationSegment(dragState.id, {
          start: parseFloat(clampedStart.toFixed(2)),
          end: parseFloat((clampedStart + segDuration).toFixed(2)),
        });
      } else if (dragState.type === 'scrub') {
        const clickX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
        const targetTime = (clickX / rect.width) * safeDuration;
        setSnapGuideTime(null);
        onSeek(parseFloat(targetTime.toFixed(2)));
      }
    };

    const handleMouseUp = () => {
      setDragState(null);
      setSnapGuideTime(null);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [dragState, safeDuration, onUpdateTrim, onUpdateZoomSegment, onUpdateCutSegment, onUpdateSpeedSegment, onUpdateAnnotationSegment, onSeek, applySnap, getSnapTargets]);

  const playheadPercent = Math.min(100, Math.max(0, (currentTime / safeDuration) * 100));

  // Auto-scroll horizontally when zoomed in so the playhead stays visible
  useEffect(() => {
    if (timelineZoom <= 1 || !scrollViewportRef.current) return;
    const vp = scrollViewportRef.current;
    const totalW = vp.scrollWidth;
    const playheadX = (playheadPercent / 100) * totalW;
    const viewLeft = vp.scrollLeft;
    const viewRight = viewLeft + vp.clientWidth;
    if (playheadX < viewLeft + 24 || playheadX > viewRight - 24) {
      vp.scrollTo({
        left: Math.max(0, playheadX - vp.clientWidth * 0.35),
        behavior: 'smooth',
      });
    }
  }, [playheadPercent, timelineZoom]);

  // Generate precision ruler ticks scaled by timelineZoom
  const rulerData = useMemo(() => {
    const baseMajor = safeDuration <= 10 ? 5 : safeDuration <= 30 ? 6 : safeDuration <= 90 ? 8 : 10;
    const majorCount = Math.min(60, Math.round(baseMajor * timelineZoom));
    const ticks: { time: number; percent: number; label: string; isMajor: boolean }[] = [];

    for (let i = 0; i <= majorCount; i++) {
      const majorTime = (safeDuration / majorCount) * i;
      ticks.push({
        time: majorTime,
        percent: (majorTime / safeDuration) * 100,
        label: formatShortTime(majorTime),
        isMajor: true,
      });

      if (i < majorCount) {
        const subCount = 3;
        for (let s = 1; s <= subCount; s++) {
          const subTime = majorTime + (safeDuration / majorCount / (subCount + 1)) * s;
          ticks.push({
            time: subTime,
            percent: (subTime / safeDuration) * 100,
            label: '',
            isMajor: false,
          });
        }
      }
    }
    return ticks;
  }, [safeDuration, timelineZoom]);

  return (
    <div className="w-full bg-[#f3f5f8] dark:bg-[#1E232E] border-t-2 border-slate-300 dark:border-white/10 px-4 py-2 select-none flex flex-col gap-1.5 text-slate-800 dark:text-[#EDEDED] font-sans transition-colors relative shadow-[0_-6px_20px_rgba(0,0,0,0.06)] dark:shadow-none">
      {/* Top Edge Resize Drag Handle with Snatch-to-minimize support */}
      {onStartResizeDrag && (
        <div
          onMouseDown={onStartResizeDrag}
          onDoubleClick={onToggleCollapse}
          className="absolute -top-2 left-0 right-0 h-4 cursor-row-resize flex items-center justify-center group z-30 select-none"
          aria-label={
            isCollapsed
              ? 'Drag upward to expand timeline (or double-click)'
              : 'Drag to resize timeline height (or double-click to minimize)'
          }
        >
          <div className="w-16 h-1 bg-slate-300 dark:bg-zinc-600 group-hover:bg-[#D90000] group-hover:h-1.5 active:bg-[#D90000] rounded-full transition-all flex items-center justify-center">
            <div className="w-4 h-0.5 bg-white/40 rounded-full opacity-0 group-hover:opacity-100 transition-opacity" />
          </div>
        </div>
      )}

      {/* Top Timeline Bar: Metadata, Split, Zoom & Timecode */}
      <div className="flex items-center justify-between gap-3 text-xs">
        {/* Left: Track Indicator & Quick Cut Action */}
        <div className="flex items-center gap-2">
          <div className="relative group">
            <button
              type="button"
              onClick={onToggleCollapse}
              className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-white dark:bg-[#252C3B] hover:bg-slate-100 dark:hover:bg-[#2B3242] border border-slate-300 dark:border-white/10 text-slate-800 dark:text-zinc-200 font-bold text-[11px] shadow-2xs transition-colors cursor-pointer"
              aria-label={isCollapsed ? 'Expand Timeline' : 'Minimize Timeline'}
            >
              <span className="tracking-wide uppercase">{t.editor?.timeline || 'TIMELINE'}</span>
              {isCollapsed ? (
                <ArrowUp01Icon className="w-3.5 h-3.5 text-[#D90000]" />
              ) : (
                <ArrowDown01Icon className="w-3.5 h-3.5 text-slate-500 dark:text-zinc-400" />
              )}
            </button>
          </div>

          {onSplitClip && !isCollapsed && (
            <button
              type="button"
              onClick={onSplitClip}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white dark:bg-[#252C3B] hover:bg-slate-100 dark:hover:bg-[#2B3242] border border-slate-300 dark:border-white/10 text-slate-700 dark:text-zinc-200 font-semibold text-[11px] transition-colors cursor-pointer"
              title="Add Cut Segment at Playhead (S)"
            >
              <Scissors className="w-3 h-3 text-[#D90000]" />
              <span>Cut</span>
            </button>
          )}

          {onAddZoom && !isCollapsed && (
            <button
              type="button"
              onClick={onAddZoom}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white dark:bg-[#252C3B] hover:bg-slate-100 dark:hover:bg-[#2B3242] border border-slate-300 dark:border-white/10 text-slate-700 dark:text-zinc-200 font-semibold text-[11px] transition-colors cursor-pointer"
              title="Add Zoom Segment at Playhead"
            >
              <Search01Icon className="w-3 h-3 text-[#D90000]" />
              <span>+ Zoom</span>
            </button>
          )}

          {onAddSpeedAtTime && !isCollapsed && (
            <button
              type="button"
              onClick={() => onAddSpeedAtTime(currentTime, 2)}
              className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white dark:bg-[#252C3B] hover:bg-slate-100 dark:hover:bg-[#2B3242] border border-slate-300 dark:border-white/10 text-slate-700 dark:text-zinc-200 font-semibold text-[11px] transition-colors cursor-pointer"
              title="Add 2× Speed Segment at Playhead"
            >
              <Gauge className="w-3 h-3 text-amber-500" />
              <span>+ Speed</span>
            </button>
          )}

          <span className="hidden xl:inline-block text-[11px] text-slate-500 dark:text-zinc-400 font-medium">
            Drag handles to trim/cut • Ctrl+Scroll to zoom timeline
          </span>
        </div>

        {/* Right: Timeline Zoom Controls + Digital Timecode Capsule */}
        <div className="flex items-center gap-2">
          {!isCollapsed && (
            <div className="flex items-center gap-1 bg-white dark:bg-[#252C3B] px-2 py-0.5 rounded-full border border-slate-200 dark:border-white/10 shadow-2xs">
              <button
                type="button"
                onClick={() =>
                  setTimelineZoom((z) => Math.max(MIN_TIMELINE_ZOOM, parseFloat((z / 1.4).toFixed(2))))
                }
                disabled={timelineZoom <= MIN_TIMELINE_ZOOM}
                className="p-1 text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white disabled:opacity-35 cursor-pointer"
                aria-label="Zoom out timeline"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setTimelineZoom(1)}
                className="px-1.5 text-[10px] font-mono font-bold text-slate-700 dark:text-zinc-300 hover:text-[#D90000] cursor-pointer"
                title="Reset timeline zoom to Fit (1x)"
              >
                {timelineZoom === 1 ? 'Fit' : `${timelineZoom.toFixed(1)}×`}
              </button>
              <button
                type="button"
                onClick={() =>
                  setTimelineZoom((z) => Math.min(MAX_TIMELINE_ZOOM, parseFloat((z * 1.4).toFixed(2))))
                }
                disabled={timelineZoom >= MAX_TIMELINE_ZOOM}
                className="p-1 text-slate-500 hover:text-slate-900 dark:text-zinc-400 dark:hover:text-white disabled:opacity-35 cursor-pointer"
                aria-label="Zoom in timeline"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-center gap-2 bg-white dark:bg-[#252C3B] px-3.5 py-1 rounded-full border border-slate-200 dark:border-white/10 shadow-2xs">
            <div className="flex items-center gap-1 font-mono text-xs">
              <span className="font-black text-[#D90000] dark:text-[#FF6666] tracking-tight">
                {formatTimecode(currentTime)}
              </span>
              <span className="text-slate-300 dark:text-zinc-600 font-light">/</span>
              <span className="font-semibold text-slate-500 dark:text-zinc-400">
                {formatTimecode(safeDuration)}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Mini Scrubber container when collapsed */}
      <div
        className={`transition-all duration-300 ${
          isCollapsed
            ? 'max-h-12 opacity-100 ease-out py-0.5'
            : 'max-h-0 opacity-0 overflow-hidden pointer-events-none ease-in'
        }`}
      >
        <div
          ref={isCollapsed ? containerRef : undefined}
          onClick={handleTimelineClick}
          className="relative h-3.5 bg-slate-200/90 dark:bg-[#252C3B] rounded-full overflow-hidden cursor-pointer group shadow-inner"
          aria-label="Click to seek on minimized timeline"
        >
          <div
            className="absolute top-0 bottom-0 left-0 bg-[#D90000] rounded-full transition-all"
            style={{ width: `${playheadPercent}%` }}
          />
          <div
            className="absolute top-0 bottom-0 w-2.5 bg-white rounded-full shadow -translate-x-1/2"
            style={{ left: `${playheadPercent}%` }}
          />
        </div>
      </div>

      {/* Expanded Multi-Track Timeline Canvas (capped height with internal vertical scroll so preview stays large) */}
      <div
        className={`transition-all duration-300 overflow-hidden ${
          isCollapsed
            ? 'max-h-0 opacity-0 pointer-events-none ease-out scale-[0.99] origin-bottom'
            : 'max-h-[34vh] opacity-100 ease-in scale-100'
        }`}
      >
        <div
          ref={scrollViewportRef}
          onWheel={handleWheelZoom}
          className="bg-[#e9ecf2] dark:bg-[#151922] rounded-2xl border border-slate-300/80 dark:border-white/10 max-h-[32vh] overflow-x-auto overflow-y-auto shadow-inner px-2.5 pt-2 pb-2 relative"
        >
          {/* Main interactive scaled container */}
          <div
            ref={!isCollapsed ? containerRef : undefined}
            onClick={handleTimelineClick}
            onMouseMove={handleTimelineMouseMove}
            onMouseLeave={handleTimelineMouseLeave}
            style={{ width: `${timelineZoom * 100}%`, minWidth: '100%' }}
            className="relative cursor-pointer select-none overflow-visible flex flex-col gap-2"
          >
            {/* 1. TOP PRECISION RULER (sticky when vertically scrolling stacked lanes) */}
            <div className="sticky top-0 z-30 bg-[#e9ecf2] dark:bg-[#151922] h-5 w-full mb-1 pointer-events-none select-none border-b border-slate-300/70 dark:border-white/10">
              {rulerData.map((tick, i) => (
                <div
                  key={i}
                  className="absolute flex flex-col items-center -translate-x-1/2 bottom-0"
                  style={{ left: `${tick.percent}%` }}
                >
                  {tick.isMajor ? (
                    <>
                      <span className="text-[9px] font-mono font-semibold text-slate-500 dark:text-zinc-400 tracking-tighter">
                        {tick.label}
                      </span>
                      <div className="w-[1px] h-2 bg-slate-400/90 dark:bg-zinc-600 mt-0.5" />
                    </>
                  ) : (
                    <div className="w-[1px] h-1 bg-slate-300/90 dark:bg-zinc-800 mb-0" />
                  )}
                </div>
              ))}

              {/* Bookmark Markers on Ruler */}
              {bookmarks.map((bm) => {
                const pct = Math.min(100, Math.max(0, (bm.timestamp / safeDuration) * 100));
                return (
                  <button
                    key={bm.id}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSeek(bm.timestamp);
                    }}
                    style={{ left: `${pct}%` }}
                    className="absolute bottom-0 -translate-x-1/2 w-2.5 h-2.5 rounded-full bg-amber-400 border border-white dark:border-slate-900 shadow-xs pointer-events-auto cursor-pointer hover:scale-125 transition-transform"
                    title={`${bm.label || 'Bookmark'} (${formatShortTime(bm.timestamp)})`}
                  />
                );
              })}
            </div>

            {/* 2. MAGNETIC SNAP GUIDE LINE */}
            {snapGuideTime !== null && (
              <div
                className="absolute top-0 bottom-0 w-[1.5px] bg-[#D90000] z-40 pointer-events-none shadow-[0_0_8px_rgba(217,0,0,0.75)]"
                style={{ left: `${(snapGuideTime / safeDuration) * 100}%` }}
              />
            )}

            {/* 3. GHOST HOVER PLAYHEAD */}
            {timelineHoverPercent !== null && !dragState && (
              <div
                className="absolute top-0 bottom-0 w-[1px] bg-slate-400/60 dark:bg-zinc-500/60 pointer-events-none z-30"
                style={{ left: `${timelineHoverPercent}%` }}
              >
                <div className="absolute -top-5 left-1/2 -translate-x-1/2 px-1.5 py-0.5 rounded bg-black/80 text-white font-mono text-[9px] whitespace-nowrap shadow-sm">
                  {timelineHoverTime !== null ? formatTimecode(timelineHoverTime) : ''}
                </div>
              </div>
            )}

            {/* 4. ACTIVE PLAYHEAD NEEDLE */}
            <div
              className="absolute top-0 bottom-0 w-[2px] bg-[#D90000] z-40 pointer-events-none shadow-[0_0_10px_rgba(217,0,0,0.7)] flex flex-col items-center"
              style={{ left: `${playheadPercent}%` }}
            >
              <div
                onMouseDown={(e) => {
                  e.stopPropagation();
                  setDragState({
                    type: 'scrub',
                    initialStartX: e.clientX,
                    initialStart: currentTime,
                    initialEnd: currentTime,
                  });
                }}
                className="w-3.5 h-3.5 bg-[#D90000] rounded-b-md shadow-md -mt-5 cursor-ew-resize pointer-events-auto flex items-center justify-center transition-transform hover:scale-110"
                aria-label={`Playhead: ${formatTimecode(currentTime)} (drag to scrub)`}
              >
                <div className="w-1 h-1 rounded-full bg-white shadow-xs" />
              </div>
            </div>

            {/* ============================================================ */}
            {/* TRACK 1: VIDEO & REAL AUDIO WAVEFORM TRACK                   */}
            {/* ============================================================ */}
            <div className="relative group">
              <div className="sticky left-3 w-fit flex items-center gap-1.5 text-[10px] font-bold text-slate-500 dark:text-zinc-500 pointer-events-none select-none z-10 mb-0.5">
                <Film01Icon className="w-3 h-3 text-[#5B8F0F]" />
                <span className="tracking-widest uppercase font-mono">VIDEO</span>
              </div>

              <div
                style={{ height: `${videoTrackHeightPx}px` }}
                className="rounded-xl bg-slate-300/60 dark:bg-[#1F2533] border border-slate-300/90 dark:border-white/10 relative overflow-hidden flex items-center shadow-inner"
              >
                {/* Real Decoded Audio Waveform across full source duration */}
                <div className="absolute inset-0 flex items-center justify-between gap-[1px] px-1 pointer-events-none opacity-35 dark:opacity-45">
                  {displayWaveform.map((val, idx) => (
                    <div
                      key={idx}
                      className="flex-1 bg-[#5B8F0F] rounded-full"
                      style={{ height: `${Math.round(val * 78)}%` }}
                    />
                  ))}
                </div>

                {/* Active Video Clip Range */}
                <div
                  className="absolute top-0 bottom-0 bg-gradient-to-r from-[#5B8F0F]/25 via-[#5B8F0F]/15 to-[#5B8F0F]/25 dark:from-[#5B8F0F]/30 dark:via-[#5B8F0F]/15 dark:to-[#5B8F0F]/30 border-y-2 border-[#5B8F0F] flex items-center px-4 overflow-hidden"
                  style={{
                    left: `${(trimStart / safeDuration) * 100}%`,
                    width: `${((trimEnd - trimStart) / safeDuration) * 100}%`,
                  }}
                >
                  <div className="relative z-10 flex items-center gap-2 pointer-events-none truncate bg-white/75 dark:bg-[#181D27]/85 px-2.5 py-1 rounded-md border border-black/5 dark:border-white/10 shadow-2xs">
                    <div className="w-2 h-2 rounded-full bg-[#5B8F0F] shadow-xs" />
                    <span className="text-[11px] font-bold text-slate-900 dark:text-zinc-100 truncate">
                      {t.editor?.activeVideo || 'Active Video'} ({formatShortTime(trimEnd - trimStart)})
                    </span>
                  </div>
                </div>

                {/* Trimmed Region: Left */}
                {trimStart > 0 && (
                  <div
                    className="absolute top-0 bottom-0 left-0 bg-black/70 backdrop-blur-2xs z-20 flex items-center justify-center border-r-2 border-[#D90000]"
                    style={{
                      width: `${(trimStart / safeDuration) * 100}%`,
                      backgroundImage:
                        'repeating-linear-gradient(45deg, rgba(0,0,0,0.15), rgba(0,0,0,0.15) 10px, rgba(217,0,0,0.08) 10px, rgba(217,0,0,0.08) 20px)',
                    }}
                  >
                    <span className="text-[9px] font-bold text-white uppercase tracking-wider bg-[#D90000]/90 px-1.5 py-0.5 rounded shadow-sm">
                      Trimmed
                    </span>
                  </div>
                )}

                {/* Left Trim Handle */}
                <div
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setDragState({
                      type: 'trim-start',
                      initialStartX: e.clientX,
                      initialStart: trimStart,
                      initialEnd: trimEnd,
                    });
                  }}
                  className="absolute top-0 bottom-0 w-4 hover:w-4.5 bg-[#5B8F0F] hover:bg-[#7a9d47] cursor-ew-resize flex items-center justify-center transition-all z-30 shadow-md rounded-l-lg"
                  style={{ left: `calc(${(trimStart / safeDuration) * 100}% - 2px)` }}
                  aria-label={`Drag to trim video start (${trimStart.toFixed(1)}s)`}
                >
                  <div className="flex items-center gap-0.5 pointer-events-none">
                    <div className="w-[1.5px] h-4 bg-white/90 rounded-full" />
                    <div className="w-[1.5px] h-4 bg-white/90 rounded-full" />
                  </div>
                </div>

                {/* Trimmed Region: Right */}
                {trimEnd < safeDuration && (
                  <div
                    className="absolute top-0 bottom-0 right-0 bg-black/70 backdrop-blur-2xs z-20 flex items-center justify-center border-l-2 border-[#D90000]"
                    style={{
                      width: `${((safeDuration - trimEnd) / safeDuration) * 100}%`,
                      backgroundImage:
                        'repeating-linear-gradient(45deg, rgba(0,0,0,0.15), rgba(0,0,0,0.15) 10px, rgba(217,0,0,0.08) 10px, rgba(217,0,0,0.08) 20px)',
                    }}
                  >
                    <span className="text-[9px] font-bold text-white uppercase tracking-wider bg-[#D90000]/90 px-1.5 py-0.5 rounded shadow-sm">
                      Trimmed
                    </span>
                  </div>
                )}

                {/* Right Trim Handle */}
                <div
                  onMouseDown={(e) => {
                    e.stopPropagation();
                    setDragState({
                      type: 'trim-end',
                      initialStartX: e.clientX,
                      initialStart: trimStart,
                      initialEnd: trimEnd,
                    });
                  }}
                  className="absolute top-0 bottom-0 w-4 hover:w-4.5 bg-[#5B8F0F] hover:bg-[#7a9d47] cursor-ew-resize flex items-center justify-center transition-all z-30 shadow-md rounded-r-lg"
                  style={{ left: `calc(${(trimEnd / safeDuration) * 100}% - 14px)` }}
                  aria-label={`Drag to trim video end (${trimEnd.toFixed(1)}s)`}
                >
                  <div className="flex items-center gap-0.5 pointer-events-none">
                    <div className="w-[1.5px] h-4 bg-white/90 rounded-full" />
                    <div className="w-[1.5px] h-4 bg-white/90 rounded-full" />
                  </div>
                </div>

                {/* Interactive Cut Segments (Selectable, Draggable, Resizable) */}
                {cutSegments.map((cut) => {
                  const left = (cut.start / safeDuration) * 100;
                  const width = Math.max(1.5, ((cut.end - cut.start) / safeDuration) * 100);
                  const isSelected = selectedItemId === cut.id;
                  return (
                    <div
                      key={cut.id}
                      style={{ left: `${left}%`, width: `${width}%` }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectItem?.(cut.id);
                        onSeek(cut.start);
                      }}
                      onMouseDown={(e) => {
                        e.stopPropagation();
                        onSelectItem?.(cut.id);
                        setDragState({
                          type: 'cut-move',
                          id: cut.id,
                          initialStartX: e.clientX,
                          initialStart: cut.start,
                          initialEnd: cut.end,
                        });
                      }}
                      className={`absolute top-0 bottom-0 bg-[#D90000]/45 border-x-2 border-[#D90000] flex items-center justify-center group/cut z-25 cursor-grab active:cursor-grabbing ${
                        isSelected ? 'ring-2 ring-white/80 z-30' : ''
                      }`}
                      aria-label={`Cut segment (${cut.start.toFixed(1)}s - ${cut.end.toFixed(1)}s)`}
                    >
                      {/* Left Cut Resize Handle */}
                      <div
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onSelectItem?.(cut.id);
                          setDragState({
                            type: 'cut-start',
                            id: cut.id,
                            initialStartX: e.clientX,
                            initialStart: cut.start,
                            initialEnd: cut.end,
                          });
                        }}
                        className="absolute -left-1 top-0 bottom-0 w-2.5 bg-[#D90000] cursor-ew-resize opacity-0 group-hover/cut:opacity-100 transition-opacity"
                      />

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveTimelineItem?.(cut.id);
                        }}
                        className="text-[9px] font-bold text-white bg-[#D90000] px-1.5 py-0.5 rounded shadow-sm opacity-90 group-hover/cut:opacity-100 cursor-pointer"
                        title="Remove Cut Segment"
                      >
                        Cut ×
                      </button>

                      {/* Right Cut Resize Handle */}
                      <div
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onSelectItem?.(cut.id);
                          setDragState({
                            type: 'cut-end',
                            id: cut.id,
                            initialStartX: e.clientX,
                            initialStart: cut.start,
                            initialEnd: cut.end,
                          });
                        }}
                        className="absolute -right-1 top-0 bottom-0 w-2.5 bg-[#D90000] cursor-ew-resize opacity-0 group-hover/cut:opacity-100 transition-opacity"
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* ============================================================ */}
            {/* TRACK 2: ZOOM TRACK (DYNAMIC - ONLY SHOWN WHEN ZOOM EXISTS)  */}
            {/* ============================================================ */}
            {zoomSegments.length > 0 && (
              <div className="relative group">
                <div className="sticky left-3 w-fit flex items-center gap-1.5 text-[10px] font-bold text-slate-500 dark:text-zinc-400 pointer-events-none select-none z-10 mb-0.5">
                  <Search01Icon className="w-3 h-3 text-[#D90000]" />
                  <span className="tracking-widest uppercase font-mono">{t.editor?.zoom || 'ZOOM'}</span>
                </div>

                <div
                  ref={zoomTrackRef}
                  onClick={handleZoomTrackClick}
                  onMouseMove={handleZoomTrackMouseMove}
                  onMouseLeave={handleZoomTrackMouseLeave}
                  style={{ height: `${zoomTrackHeightPx}px` }}
                  className="rounded-xl bg-slate-300/40 dark:bg-[#1B202B] border border-slate-300/80 dark:border-white/10 relative overflow-visible flex items-center shadow-xs cursor-crosshair hover:border-[#D90000]/40 transition-colors"
                  aria-label="Click anywhere to add a Zoom effect at that point"
                >
                  <div className="absolute left-16 right-4 top-1/2 h-[1px] border-b border-dashed border-slate-300/80 dark:border-white/10 pointer-events-none" />

                  {zoomHover && !dragState && (
                    <div
                      className="absolute top-1 bottom-1 rounded-lg border-2 border-dashed border-[#D90000]/70 bg-[#D90000]/10 pointer-events-none z-25 flex items-center justify-center overflow-visible"
                      style={{
                        left: `${zoomHover.percent}%`,
                        width: `${Math.min(100 - zoomHover.percent, (defaultZoomDuration / safeDuration) * 100)}%`,
                      }}
                    >
                      <div className="absolute -top-7 left-0 -translate-x-1/2 px-2 py-0.5 rounded-full bg-[#D90000] text-white text-[10px] font-bold shadow-lg flex items-center gap-1 whitespace-nowrap z-50 border border-white/20">
                        <Add01Icon className="w-2.5 h-2.5" />
                        <span>Add Zoom ({formatShortTime(zoomHover.time)})</span>
                      </div>
                    </div>
                  )}

                  {zoomSegments.map((zoom) => {
                    const isSelected = selectedZoomId === zoom.id || selectedItemId === zoom.id;
                    const leftPercent = (zoom.start / safeDuration) * 100;
                    const widthPercent = Math.max(2, ((zoom.end - zoom.start) / safeDuration) * 100);

                    return (
                      <div
                        key={zoom.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectZoom?.(zoom.id);
                          onSelectItem?.(zoom.id);
                          onSeek(zoom.start);
                        }}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onSelectZoom?.(zoom.id);
                          onSelectItem?.(zoom.id);
                          setDragState({
                            type: 'zoom-move',
                            id: zoom.id,
                            initialStartX: e.clientX,
                            initialStart: zoom.start,
                            initialEnd: zoom.end,
                          });
                        }}
                        style={{ left: `${leftPercent}%`, width: `${widthPercent}%` }}
                        className={`absolute top-1 bottom-1 rounded-lg px-2 flex items-center justify-between cursor-grab active:cursor-grabbing select-none group/segment shadow-xs ${
                          isSelected
                            ? 'bg-gradient-to-r from-[#D90000] to-[#E11D48] text-white border border-[#D90000] ring-2 ring-[#D90000]/50 shadow-md z-30'
                            : 'bg-gradient-to-r from-[#D90000]/85 to-[#E11D48]/85 hover:from-[#D90000] hover:to-[#E11D48] text-white border border-[#D90000]/60 z-20'
                        }`}
                        aria-label={`Zoom: ${zoom.scale.toFixed(1)}× (${zoom.start.toFixed(1)}s - ${zoom.end.toFixed(1)}s) • Drag to reposition`}
                      >
                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDragState({
                              type: 'zoom-start',
                              id: zoom.id,
                              initialStartX: e.clientX,
                              initialStart: zoom.start,
                              initialEnd: zoom.end,
                            });
                          }}
                          className="absolute -left-1 top-0 bottom-0 w-2.5 hover:w-3.5 bg-black/30 dark:bg-white/40 rounded-l cursor-ew-resize opacity-0 group-hover/segment:opacity-100 transition-opacity flex items-center justify-center"
                          aria-label="Drag to adjust zoom start"
                        >
                          <div className="w-[1px] h-3 bg-white/90" />
                        </div>

                        <div className="flex items-center gap-1.5 min-w-0 overflow-hidden pointer-events-none">
                          <Search01Icon className="w-3 h-3 shrink-0 opacity-90" />
                          <span className="text-[10px] font-black tracking-tight truncate">
                            {zoom.scale.toFixed(1)}×
                          </span>
                          <span className="text-[9px] opacity-80 font-mono hidden md:inline truncate">
                            ({(zoom.end - zoom.start).toFixed(1)}s)
                          </span>
                        </div>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveTimelineItem?.(zoom.id);
                          }}
                          className="w-4 h-4 rounded-full flex items-center justify-center text-[11px] font-black opacity-0 group-hover/segment:opacity-100 hover:bg-black/20 text-white transition-opacity ml-1 cursor-pointer shrink-0"
                          aria-label="Remove zoom segment"
                        >
                          ×
                        </button>

                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDragState({
                              type: 'zoom-end',
                              id: zoom.id,
                              initialStartX: e.clientX,
                              initialStart: zoom.start,
                              initialEnd: zoom.end,
                            });
                          }}
                          className="absolute -right-1 top-0 bottom-0 w-2.5 hover:w-3.5 bg-black/30 dark:bg-white/40 rounded-r cursor-ew-resize opacity-0 group-hover/segment:opacity-100 transition-opacity flex items-center justify-center"
                          aria-label="Drag to adjust zoom end"
                        >
                          <div className="w-[1px] h-3 bg-white/90" />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ============================================================ */}
            {/* TRACK 3: SPEED RAMP TRACK (DYNAMIC - ONLY SHOWN WHEN EXISTS) */}
            {/* ============================================================ */}
            {speedSegments.length > 0 && (
              <div className="relative group">
                <div className="sticky left-3 w-fit flex items-center gap-1.5 text-[10px] font-bold text-slate-500 dark:text-zinc-400 pointer-events-none select-none z-10 mb-0.5">
                  <Gauge className="w-3 h-3 text-amber-500" />
                  <span className="tracking-widest uppercase font-mono">SPEED</span>
                </div>

                <div
                  ref={speedTrackRef}
                  onClick={(e) => {
                    if (dragState || !onAddSpeedAtTime || !speedTrackRef.current) return;
                    const rect = speedTrackRef.current.getBoundingClientRect();
                    const offsetX = Math.max(0, Math.min(rect.width, e.clientX - rect.left));
                    const targetTime = (offsetX / rect.width) * safeDuration;
                    onAddSpeedAtTime(parseFloat(targetTime.toFixed(2)), 2);
                  }}
                  style={{ height: '32px' }}
                  className="rounded-xl bg-slate-300/40 dark:bg-[#1B202B] border border-slate-300/80 dark:border-white/10 relative overflow-visible flex items-center shadow-xs cursor-crosshair hover:border-amber-500/40 transition-colors"
                  aria-label="Click anywhere to add a 2x Speed segment"
                >
                  {speedSegments.map((seg) => {
                    const isSelected = selectedSpeedId === seg.id || selectedItemId === seg.id;
                    const leftPercent = (seg.start / safeDuration) * 100;
                    const widthPercent = Math.max(2, ((seg.end - seg.start) / safeDuration) * 100);
                    return (
                      <div
                        key={seg.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectSpeed?.(seg.id);
                          onSelectItem?.(seg.id);
                          onSeek(seg.start);
                        }}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onSelectSpeed?.(seg.id);
                          onSelectItem?.(seg.id);
                          setDragState({
                            type: 'speed-move',
                            id: seg.id,
                            initialStartX: e.clientX,
                            initialStart: seg.start,
                            initialEnd: seg.end,
                          });
                        }}
                        style={{ left: `${leftPercent}%`, width: `${widthPercent}%` }}
                        className={`absolute top-1 bottom-1 rounded-lg px-2 flex items-center justify-between cursor-grab active:cursor-grabbing select-none group/segment shadow-xs ${
                          isSelected
                            ? 'bg-amber-500 text-slate-950 ring-2 ring-amber-300 z-30'
                            : 'bg-amber-500/85 hover:bg-amber-500 text-slate-950 z-20'
                        }`}
                      >
                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDragState({
                              type: 'speed-start',
                              id: seg.id,
                              initialStartX: e.clientX,
                              initialStart: seg.start,
                              initialEnd: seg.end,
                            });
                          }}
                          className="absolute -left-1 top-0 bottom-0 w-2 bg-black/30 rounded-l cursor-ew-resize opacity-0 group-hover/segment:opacity-100"
                        />
                        <span className="text-[10px] font-black truncate pointer-events-none">
                          {seg.speed}×
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveTimelineItem?.(seg.id);
                          }}
                          className="w-3.5 h-3.5 rounded-full flex items-center justify-center text-[10px] font-black opacity-0 group-hover/segment:opacity-100 hover:bg-black/20 cursor-pointer shrink-0"
                          aria-label="Remove speed segment"
                        >
                          ×
                        </button>
                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDragState({
                              type: 'speed-end',
                              id: seg.id,
                              initialStartX: e.clientX,
                              initialStart: seg.start,
                              initialEnd: seg.end,
                            });
                          }}
                          className="absolute -right-1 top-0 bottom-0 w-2 bg-black/30 rounded-r cursor-ew-resize opacity-0 group-hover/segment:opacity-100"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* ============================================================ */}
            {/* TRACK 4: ANNOTATIONS & PRIVACY BLUR TRACK (AUTO-LANE PACKED) */}
            {/* ============================================================ */}
            {annotationItems.length > 0 && (() => {
              const laneEnds: number[] = [];
              const packedAnnotations = [...annotationItems]
                .sort((a, b) => a.start - b.start)
                .map((ann) => {
                  let lane = laneEnds.findIndex((end) => end <= ann.start + 0.01);
                  if (lane === -1) {
                    lane = laneEnds.length;
                    laneEnds.push(ann.end);
                  } else {
                    laneEnds[lane] = ann.end;
                  }
                  return { ...ann, lane };
                });
              const laneCount = Math.max(1, laneEnds.length);
              const laneHeight = 20;
              const trackHeight = isAnnotateCollapsed
                ? 24
                : laneCount * laneHeight + (laneCount - 1) * 3 + 8;

              return (
              <div className="relative group">
                <div className="sticky left-3 w-fit flex items-center gap-1.5 text-[10px] font-bold text-slate-500 dark:text-zinc-400 select-none z-10 mb-0.5">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsAnnotateCollapsed((prev) => !prev);
                    }}
                    className="flex items-center gap-1 hover:text-slate-800 dark:hover:text-white cursor-pointer transition-colors"
                    title={isAnnotateCollapsed ? 'Expand annotation lanes' : 'Collapse annotation lanes'}
                  >
                    <MessageSquarePlus className="w-3 h-3 text-[#D90000]" />
                    <span className="tracking-widest uppercase font-mono">
                      ANNOTATE ({annotationItems.length})
                    </span>
                    <span className="text-[9px] leading-none">{isAnnotateCollapsed ? '▸' : '▾'}</span>
                  </button>
                </div>

                <div
                  style={{ height: `${trackHeight}px` }}
                  className="rounded-xl bg-slate-300/40 dark:bg-[#1B202B] border border-slate-300/80 dark:border-white/10 relative overflow-visible shadow-xs"
                >
                  {packedAnnotations.map((ann) => {
                    const isSelected = selectedAnnotationId === ann.id || selectedItemId === ann.id;
                    const leftPercent = (ann.start / safeDuration) * 100;
                    const widthPercent = Math.max(2, ((ann.end - ann.start) / safeDuration) * 100);
                    const topPx = isAnnotateCollapsed ? 3 : 4 + ann.lane * (laneHeight + 3);
                    const itemHeight = isAnnotateCollapsed ? 18 : laneHeight;
                    return (
                      <div
                        key={ann.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectAnnotation?.(ann.id);
                          onSelectItem?.(ann.id);
                          onSeek(ann.start);
                        }}
                        onMouseDown={(e) => {
                          e.stopPropagation();
                          onSelectAnnotation?.(ann.id);
                          onSelectItem?.(ann.id);
                          setDragState({
                            type: 'ann-move',
                            id: ann.id,
                            initialStartX: e.clientX,
                            initialStart: ann.start,
                            initialEnd: ann.end,
                          });
                        }}
                        style={{
                          left: `${leftPercent}%`,
                          width: `${widthPercent}%`,
                          top: `${topPx}px`,
                          height: `${itemHeight}px`,
                        }}
                        className={`absolute rounded-lg px-2 flex items-center justify-between cursor-grab active:cursor-grabbing select-none group/segment shadow-xs ${
                          isSelected
                            ? 'bg-[#D90000] text-white ring-2 ring-[#D90000]/35 z-30'
                            : isAnnotateCollapsed
                            ? 'bg-slate-700/70 dark:bg-[#2F374A]/80 hover:bg-slate-800 text-white z-20'
                            : 'bg-slate-700 dark:bg-[#2F374A] hover:bg-slate-800 dark:hover:bg-[#3A445C] text-white z-20'
                        }`}
                      >
                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDragState({
                              type: 'ann-start',
                              id: ann.id,
                              initialStartX: e.clientX,
                              initialStart: ann.start,
                              initialEnd: ann.end,
                            });
                          }}
                          className="absolute -left-1 top-0 bottom-0 w-2 bg-black/30 rounded-l cursor-ew-resize opacity-0 group-hover/segment:opacity-100"
                        />
                        <span className="text-[10px] font-bold truncate pointer-events-none">
                          {ann.kind === 'blur' ? 'Blur' : ann.kind === 'arrow' ? 'Arrow' : ann.text || 'Text'}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onRemoveTimelineItem?.(ann.id);
                          }}
                          className="w-3.5 h-3.5 rounded-full flex items-center justify-center text-[10px] font-black opacity-0 group-hover/segment:opacity-100 hover:bg-black/20 cursor-pointer shrink-0"
                          aria-label="Remove annotation"
                        >
                          ×
                        </button>
                        <div
                          onMouseDown={(e) => {
                            e.stopPropagation();
                            setDragState({
                              type: 'ann-end',
                              id: ann.id,
                              initialStartX: e.clientX,
                              initialStart: ann.start,
                              initialEnd: ann.end,
                            });
                          }}
                          className="absolute -right-1 top-0 bottom-0 w-2 bg-black/30 rounded-r cursor-ew-resize opacity-0 group-hover/segment:opacity-100"
                        />
                      </div>
                    );
                  })}
                </div>
              </div>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
};
