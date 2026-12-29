import React, { useState, useEffect, useRef } from 'react';
import {
  Layers01Icon,
  ColorsIcon,
  Tick01Icon,
  ArrowRight01Icon,
  RotateLeft01Icon,
  Search01Icon,
} from 'hugeicons-react';
import { Crop, Gauge, MessageSquarePlus, EyeOff, Type, ArrowRight, Trash2, Plus, Captions, Scissors, Download, Sparkles } from 'lucide-react';
import {
  AnnotationItem,
  AnnotationKind,
  AppearanceSettings,
  AspectRatioType,
  CaptionPositionType,
  CaptionSegment,
  CaptionStyleType,
  CompositionLayout,
  Project,
  ZoomEasingType,
  ZoomSegment,
} from '../../types';
import { BACKGROUND_PRESETS, DEFAULT_BACKGROUND_VALUE } from '../../services/backgroundPresets';
import {
  extractAnnotationItems,
  extractCaptionSegments,
  extractSpeedSegments,
  extractZoomSegments,
} from '../../services/editorEngine';
import {
  downloadSubtitleFile,
  exportCaptionsAsSrt,
  exportCaptionsAsVtt,
  generateCaptionsWithWhisper,
  WhisperModelChoice,
  WhisperProgressUpdate,
} from '../../services/captionService';
import { useLanguage } from '../../context/LanguageContext';

const EASING_OPTIONS: { id: ZoomEasingType; label: string; desc: string }[] = [
  { id: 'easeInOut', label: 'Smooth', desc: 'Quintic curve' },
  { id: 'easeOut', label: 'Snappy', desc: 'Fast decel' },
  { id: 'spring', label: 'Spring', desc: 'Elastic bounce' },
  { id: 'cubic', label: 'Cubic', desc: 'Standard ease' },
  { id: 'linear', label: 'Linear', desc: 'Constant' },
];

const BORDER_PRESET_COLORS = ['#ffffff', '#D90000', '#38bdf8', '#5B8F0F', '#111827'];

const BorderColorControl: React.FC<{
  color: string;
  placeholder?: string;
  onChange: (nextColor: string) => void;
}> = ({ color, placeholder = '#38BDF8', onChange }) => {
  const [hexDraft, setHexDraft] = useState<string>(color.startsWith('#') ? color : '');

  useEffect(() => {
    if (color.startsWith('#')) {
      setHexDraft(color);
    }
  }, [color]);

  const pickerValue = /^#[0-9A-Fa-f]{6}$/.test(color) ? color : '#38bdf8';

  return (
    <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
      {BORDER_PRESET_COLORS.map((col) => (
        <button
          key={col}
          type="button"
          onClick={() => {
            setHexDraft(col);
            onChange(col);
          }}
          className={`w-4.5 h-4.5 rounded-full border cursor-pointer transition-transform ${
            color.toLowerCase() === col.toLowerCase()
              ? 'ring-2 ring-[#D90000] scale-110'
              : 'border-slate-300 dark:border-white/25'
          }`}
          style={{ backgroundColor: col }}
          aria-label={`Set border color ${col}`}
        />
      ))}

      {/* Rainbow Gradient Free-Flow Color Picker Circle */}
      <label
        className="relative w-5 h-5 rounded-full cursor-pointer border border-white/60 dark:border-white/30 shadow-xs hover:scale-110 transition-transform overflow-hidden shrink-0"
        style={{
          background:
            'conic-gradient(from 0deg, #ff0000, #ffff00, #00ff00, #00ffff, #0000ff, #ff00ff, #ff0000)',
        }}
        title="Pick custom color"
      >
        <input
          type="color"
          value={pickerValue}
          onChange={(e) => {
            setHexDraft(e.target.value);
            onChange(e.target.value);
          }}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          aria-label="Free-flow border color picker"
        />
      </label>

      {/* Hex Color Input */}
      <input
        type="text"
        value={hexDraft}
        maxLength={7}
        placeholder={placeholder}
        onChange={(e) => {
          const val = e.target.value;
          setHexDraft(val);
          if (/^#([0-9A-Fa-f]{3}|[0-9A-Fa-f]{6})$/.test(val)) {
            onChange(val);
          }
        }}
        className="w-20 px-2 py-0.5 rounded-md bg-white dark:bg-[#1B202B] border border-slate-200 dark:border-white/15 font-mono text-[10px] text-slate-800 dark:text-zinc-100 placeholder:text-slate-400 focus:outline-none focus:border-[#D90000]"
        aria-label="Border hex color"
      />
    </div>
  );
};

interface InspectorProps {
  project: Project;
  onUpdateAppearance: (updates: Partial<AppearanceSettings>) => void;
  selectedZoomId?: string | null;
  onAddZoomAtPlayhead?: () => void;
  onUpdateZoomSegment?: (zoomId: string, updates: Partial<ZoomSegment>) => void;
  onRemoveZoomSegment?: (zoomId: string) => void;
  onAutoDetectZooms?: () => void;
  selectedSpeedId?: string | null;
  onAddSpeedAtTime?: (time: number, speed?: number) => void;
  onUpdateSpeedSegment?: (id: string, updates: { start?: number; end?: number; speed?: number }) => void;
  onRemoveTimelineItem?: (id: string) => void;
  selectedAnnotationId?: string | null;
  onSelectAnnotation?: (id: string) => void;
  onAddAnnotation?: (kind: AnnotationKind) => void;
  onUpdateAnnotation?: (id: string, updates: Partial<AnnotationItem>) => void;
  customLayoutSnapshot?: Partial<AppearanceSettings> | null;
  onRestoreCustomLayout?: () => void;
  onSetCaptions?: (captions: CaptionSegment[]) => void;
  onUpdateCaptionText?: (id: string, text: string) => void;
  onCutTimeRange?: (start: number, end: number) => void;
  onSeekToTime?: (time: number) => void;
  currentTime?: number;
  width?: number;
  isCollapsed?: boolean;
  onToggleCollapse?: () => void;
}

export const Inspector: React.FC<InspectorProps> = ({
  project,
  onUpdateAppearance,
  selectedZoomId,
  onAddZoomAtPlayhead,
  onUpdateZoomSegment,
  onRemoveZoomSegment,
  onAutoDetectZooms,
  selectedSpeedId,
  onAddSpeedAtTime,
  onUpdateSpeedSegment,
  onRemoveTimelineItem,
  selectedAnnotationId,
  onSelectAnnotation,
  onAddAnnotation,
  onUpdateAnnotation,
  customLayoutSnapshot,
  onRestoreCustomLayout,
  onSetCaptions,
  onUpdateCaptionText,
  onCutTimeRange,
  onSeekToTime,
  currentTime = 0,
  width = 320,
  isCollapsed = false,
  onToggleCollapse,
}) => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'canvas' | 'speed' | 'zoom' | 'captions' | 'annotate'>('canvas');

  const [whisperModel, setWhisperModel] = useState<WhisperModelChoice>(
    'onnx-community/whisper-tiny.en_timestamped'
  );
  const [captionProgress, setCaptionProgress] = useState<WhisperProgressUpdate | null>(null);
  const [isGeneratingCaptions, setIsGeneratingCaptions] = useState(false);
  const [captionError, setCaptionError] = useState<string | null>(null);

  const [activeBgCategory, setActiveBgCategory] = useState<'apple' | 'grain' | 'gradient' | 'minimal'>('apple');
  const [customImages, setCustomImages] = useState<{ id: string; name: string; value: string }[]>([]);
  const bgFileInputRef = useRef<HTMLInputElement | null>(null);

  const zoomSectionRef = useRef<HTMLDivElement | null>(null);

  // Automatically switch tab whenever a timeline segment is selected
  useEffect(() => {
    if (selectedZoomId) {
      setActiveTab('zoom');
      const timer = setTimeout(() => {
        zoomSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }, 60);
      return () => clearTimeout(timer);
    }
  }, [selectedZoomId]);

  useEffect(() => {
    if (selectedSpeedId) setActiveTab('speed');
  }, [selectedSpeedId]);

  useEffect(() => {
    if (selectedAnnotationId) setActiveTab('annotate');
  }, [selectedAnnotationId]);

  const { appearance } = project;
  const currentLayout: CompositionLayout = appearance.layout || (appearance.padding === 0 ? 'overlay' : 'framed');
  const isUsingCustomLayout =
    appearance.cameraPosition === 'custom' ||
    (appearance.cameraCustomX !== undefined && appearance.cameraCustomY !== undefined);
  const crop = appearance.crop || { x: 0, y: 0, width: 1, height: 1 };

  const zoomSegments = extractZoomSegments(project.timeline);
  const selectedZoom = selectedZoomId ? zoomSegments.find((z) => z.id === selectedZoomId) : null;
  const speedSegments = extractSpeedSegments(project.timeline);
  const selectedSpeed = selectedSpeedId ? speedSegments.find((s) => s.id === selectedSpeedId) : null;
  const annotationItems = extractAnnotationItems(project.timeline);
  const selectedAnnotation = selectedAnnotationId
    ? annotationItems.find((a) => a.id === selectedAnnotationId)
    : null;

  const layoutPresets: {
    id: CompositionLayout;
    title: string;
    caption: string;
    type: 'end-to-end' | 'corner-cam' | 'spaced' | 'beside' | 'bottom-center';
  }[] = [
    {
      id: 'overlay',
      title: 'End to End',
      caption: 'Full screen · Corner edge',
      type: 'end-to-end',
    },
    {
      id: 'corner-cam',
      title: 'Floating Corner',
      caption: 'Floating cam · Inset',
      type: 'corner-cam',
    },
    {
      id: 'framed',
      title: 'Spacing Around',
      caption: 'Visible background · Spaced',
      type: 'spaced',
    },
    {
      id: 'bottom-center',
      title: 'Bottom Center',
      caption: 'Centered cam · Straddle',
      type: 'bottom-center',
    },
    {
      id: 'split',
      title: 'Beside',
      caption: 'Camera beside screen',
      type: 'beside',
    },
  ];

  const handleSelectLayout = (layoutId: CompositionLayout) => {
    if (layoutId === 'overlay') {
      onUpdateAppearance({
        layout: layoutId,
        padding: 0,
        borderRadius: 0,
        shadow: 0,
        cameraPosition: 'bottom-right',
        cameraCustomX: undefined,
        cameraCustomY: undefined,
        cameraCustomWidth: undefined,
        cameraCustomHeight: undefined,
      });
    } else if (layoutId === 'corner-cam') {
      onUpdateAppearance({
        layout: layoutId,
        padding: 0,
        borderRadius: 0,
        shadow: 0,
        cameraPosition: 'bottom-right',
        cameraCustomX: undefined,
        cameraCustomY: undefined,
        cameraCustomWidth: undefined,
        cameraCustomHeight: undefined,
      });
    } else if (layoutId === 'framed') {
      onUpdateAppearance({
        layout: layoutId,
        padding: 32,
        borderRadius: 16,
        shadow: 25,
        cameraPosition: 'bottom-left',
        cameraCustomX: undefined,
        cameraCustomY: undefined,
        cameraCustomWidth: undefined,
        cameraCustomHeight: undefined,
      });
    } else if (layoutId === 'bottom-center') {
      onUpdateAppearance({
        layout: layoutId,
        padding: 32,
        borderRadius: 16,
        shadow: 25,
        cameraSize: 12,
        cameraPosition: 'bottom-right',
        cameraCustomX: undefined,
        cameraCustomY: undefined,
        cameraCustomWidth: undefined,
        cameraCustomHeight: undefined,
      });
    } else if (layoutId === 'split') {
      onUpdateAppearance({
        layout: layoutId,
        padding: 24,
        borderRadius: 16,
        shadow: 25,
      });
    }
  };

  const bgCategories = [
    { id: 'apple', label: 'Image', icon: '🖼' },
    { id: 'grain', label: 'Grain', icon: '✦' },
    { id: 'gradient', label: 'Gradient', icon: '◈' },
    { id: 'minimal', label: 'Minimal', icon: '◻' },
  ] as const;

  const filteredBgPresets = BACKGROUND_PRESETS.filter((p) => p.category === activeBgCategory);

  const handleUploadCustomImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const value = `url("${dataUrl}")`;
      const id = `custom_img_${Date.now()}`;
      setCustomImages((prev) => [...prev, { id, name: file.name, value }]);
      onUpdateAppearance({ background: value });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <aside
      style={{ width: isCollapsed ? 0 : width }}
      className={`shrink-0 bg-white dark:bg-[#1E232E] border-l border-slate-200 dark:border-white/10 flex flex-row h-full overflow-hidden select-none text-slate-800 dark:text-[#EDEDED] font-sans transition-[width] duration-300 ${
        isCollapsed ? 'w-0 border-l-0 pointer-events-none ease-out' : 'ease-in'
      } relative`}
    >
      {/* Left Side Minimize Rail */}
      {onToggleCollapse && (
        <button
          type="button"
          onClick={onToggleCollapse}
          className="w-5 shrink-0 border-r border-slate-200 dark:border-white/10 bg-slate-50/90 dark:bg-[#191E28] hover:bg-slate-100 dark:hover:bg-[#232936] text-slate-400 hover:text-slate-800 dark:text-zinc-500 dark:hover:text-zinc-200 transition-colors cursor-pointer flex items-center justify-center"
          aria-label="Collapse Inspector"
          title="Collapse Inspector"
        >
          <ArrowRight01Icon className="w-3.5 h-3.5" />
        </button>
      )}

      {/* Main Inspector Column */}
      <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
      {/* Compact Studio Tab Bar */}
      <div className="px-2.5 pt-2 pb-1.5 bg-white dark:bg-[#1E232E] border-b border-slate-100 dark:border-white/5 shrink-0">
        <div className="bg-slate-100/90 dark:bg-[#171B24] p-1 rounded-xl grid grid-cols-5 gap-0.5">
          {[
            { id: 'canvas' as const, label: 'Canvas', icon: Layers01Icon },
            { id: 'speed' as const, label: 'Crop/Spd', icon: Gauge },
            { id: 'zoom' as const, label: 'Zoom', icon: Search01Icon },
            { id: 'captions' as const, label: 'Captions', icon: Captions },
            { id: 'annotate' as const, label: 'Annotate', icon: MessageSquarePlus },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex flex-col items-center justify-center gap-0.5 py-1.5 px-1 rounded-lg text-[10px] font-semibold transition-all cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-[#252B3B] text-slate-900 dark:text-white shadow-xs font-bold'
                    : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-[#D90000]' : ''}`} />
                <span className="leading-tight">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tab Body */}
      <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5 text-xs">
        {/* TAB 1: CANVAS (LAYOUT + BACKDROP) */}
        {activeTab === 'canvas' && (
          <div className="space-y-2.5">
          <div className="bg-slate-50 dark:bg-[#232936]/75 rounded-xl border border-slate-200 dark:border-white/10 overflow-hidden shadow-xs">
            <div className="p-2.5 space-y-2.5">
              {/* Layout Grid */}
              <div className="grid grid-cols-2 gap-2">
                {layoutPresets.map((item) => {
                  const isSelected = !isUsingCustomLayout && currentLayout === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handleSelectLayout(item.id)}
                      className={`group relative flex flex-col p-2 rounded-xl text-left transition-all cursor-pointer border ${
                        isSelected
                          ? 'bg-[#5B8F0F]/10 border-[#5B8F0F] ring-2 ring-[#5B8F0F]/25 shadow-xs'
                          : 'bg-white dark:bg-[#2B3242] border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20'
                      }`}
                    >
                      {/* Graphical Layout Diagram */}
                      <div
                        className="relative w-full h-12 rounded-lg overflow-hidden border border-black/10 dark:border-white/10 mb-1.5 flex items-center justify-center transition-transform group-hover:scale-[1.02]"
                        style={{
                          background:
                            item.type === 'end-to-end' || item.type === 'corner-cam'
                              ? '#1e293b'
                              : (typeof appearance.background === 'string' ? appearance.background : DEFAULT_BACKGROUND_VALUE),
                        }}
                      >
                        {/* 1. End to End (Screen edge-to-edge, camera sitting flush at corner) */}
                        {item.type === 'end-to-end' && (
                          <div className="relative w-full h-full bg-white dark:bg-[#252C3B] flex flex-col items-center justify-center p-1.5">
                            <div className="w-8 h-1 rounded-full bg-slate-300 dark:bg-zinc-500/70 mb-1" />
                            <div className="w-5 h-1 rounded-full bg-slate-200 dark:bg-zinc-600/70" />

                            <div className="absolute bottom-0 right-0 w-4.5 h-4.5 rounded-tl-md bg-slate-900 text-white border-t border-l border-white/20 flex items-center justify-center shadow-xs">
                              <svg viewBox="0 0 24 24" fill="currentColor" className="w-2.5 h-2.5 text-[#bef264]">
                                <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                              </svg>
                            </div>
                          </div>
                        )}

                        {/* 2. Floating Corner (Screen edge-to-edge, floating camera with margin) */}
                        {item.type === 'corner-cam' && (
                          <div className="relative w-full h-full bg-white dark:bg-[#252C3B] flex flex-col items-center justify-center p-1.5">
                            <div className="w-8 h-1 rounded-full bg-slate-300 dark:bg-zinc-500/70 mb-1" />
                            <div className="w-5 h-1 rounded-full bg-slate-200 dark:bg-zinc-600/70" />

                            <div className="absolute bottom-1 right-1.5 w-4 h-4 rounded-md bg-slate-900 text-white border border-white/20 flex items-center justify-center shadow-md">
                              <svg viewBox="0 0 24 24" fill="currentColor" className="w-2 h-2 text-[#bef264]">
                                <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                              </svg>
                            </div>
                          </div>
                        )}

                        {/* 3. Spacing Around (Framed with visible background, corner camera) */}
                        {item.type === 'spaced' && (
                          <div className="relative w-full h-full flex items-center justify-center p-1.5">
                            <div className="w-[82%] h-[82%] rounded-md bg-white dark:bg-[#1B202B] border border-black/10 dark:border-white/10 shadow-sm flex flex-col items-center justify-center">
                              <div className="w-6 h-1 rounded-full bg-slate-300 dark:bg-zinc-500/70 mb-0.5" />
                              <div className="w-4 h-1 rounded-full bg-slate-200 dark:bg-zinc-600/70" />
                            </div>

                            <div className="absolute bottom-1 left-1.5 w-4.5 h-4.5 rounded-md bg-slate-900 text-white border border-white/20 flex items-center justify-center shadow-xs">
                              <svg viewBox="0 0 24 24" fill="currentColor" className="w-2.5 h-2.5">
                                <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                              </svg>
                            </div>
                          </div>
                        )}

                        {/* 4. Beside (Camera sits beside the screen) */}
                        {item.type === 'beside' && (
                          <div className="relative w-full h-full flex items-center justify-between p-1.5 gap-1">
                            <div className="w-[28%] h-[82%] rounded-md bg-slate-900 text-white border border-white/20 flex items-center justify-center shadow-xs">
                              <svg viewBox="0 0 24 24" fill="currentColor" className="w-3 h-3 text-[#bef264]">
                                <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                              </svg>
                            </div>

                            <div className="flex-1 h-[82%] rounded-md bg-white dark:bg-[#1B202B] border border-black/10 dark:border-white/10 shadow-sm flex flex-col items-center justify-center">
                              <div className="w-7 h-1 rounded-full bg-slate-300 dark:bg-zinc-500/70 mb-0.5" />
                              <div className="w-4 h-1 rounded-full bg-slate-200 dark:bg-zinc-600/70" />
                            </div>
                          </div>
                        )}

                        {item.type === 'bottom-center' && (
                          <div className="relative w-full h-full flex items-center justify-center p-1.5">
                            <div className="w-[84%] h-[82%] rounded-md bg-white dark:bg-[#1B202B] border border-black/10 dark:border-white/10 shadow-sm flex flex-col items-center justify-center">
                              <div className="w-6 h-1 rounded-full bg-slate-300 dark:bg-zinc-500/70 mb-0.5" />
                              <div className="w-4 h-1 rounded-full bg-slate-200 dark:bg-zinc-600/70" />
                            </div>

                            <div className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-4 h-4 rounded-md bg-slate-900 text-white border border-white/25 flex items-center justify-center shadow-sm">
                              <svg viewBox="0 0 24 24" fill="currentColor" className="w-2.5 h-2.5 text-[#bef264]">
                                <path d="M12 12c2.21 0 4-1.79 4-4s-1.79-4-4-4-4 1.79-4 4 1.79 4 4 4zm0 2c-2.67 0-8 1.34-8 4v2h16v-2c0-2.66-5.33-4-8-4z" />
                              </svg>
                            </div>
                          </div>
                        )}

                        {/* Active Selection Indicator */}
                        {isSelected && (
                          <div className="absolute top-1 right-1 z-10 w-3.5 h-3.5 rounded-full bg-[#f97316] text-white flex items-center justify-center shadow-xs">
                            <Tick01Icon className="w-2.5 h-2.5" />
                          </div>
                        )}
                      </div>

                      <span className="font-bold text-[11px] text-slate-900 dark:text-white truncate">
                        {item.title}
                      </span>
                      <span className="text-[9px] text-slate-500 dark:text-zinc-400 truncate">
                        {item.caption}
                      </span>
                    </button>
                  );
                })}

                {/* Temporary Custom (Recorded) Layout Card */}
                {customLayoutSnapshot && onRestoreCustomLayout && (
                  <button
                    type="button"
                    onClick={onRestoreCustomLayout}
                    className={`col-span-2 group relative flex items-center gap-2.5 p-2 rounded-xl text-left transition-all cursor-pointer border ${
                      isUsingCustomLayout
                        ? 'bg-[#5B8F0F]/10 border-[#5B8F0F] ring-2 ring-[#5B8F0F]/25 shadow-xs'
                        : 'bg-white dark:bg-[#2B3242] border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20'
                    }`}
                  >
                    <div
                      className="relative w-14 h-10 shrink-0 rounded-lg overflow-hidden border border-black/10 dark:border-white/10"
                      style={{
                        background:
                          typeof appearance.background === 'string'
                            ? appearance.background
                            : DEFAULT_BACKGROUND_VALUE,
                      }}
                    >
                      <div className="absolute inset-1 rounded bg-white/90 dark:bg-[#1B202B]/90 border border-black/10 dark:border-white/10" />
                      <div
                        className="absolute w-3.5 h-3.5 rounded-sm bg-[#D90000] border border-white/80 shadow-xs"
                        style={{
                          left: `${Math.min(72, Math.max(4, customLayoutSnapshot.cameraCustomX ?? 42))}%`,
                          top: `${Math.min(62, Math.max(6, customLayoutSnapshot.cameraCustomY ?? 38))}%`,
                        }}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-bold text-[11px] text-slate-900 dark:text-white leading-tight truncate">
                          Custom (Recorded)
                        </span>
                        {isUsingCustomLayout && (
                          <div className="w-4 h-4 rounded-full bg-[#5B8F0F] text-white flex items-center justify-center shrink-0">
                            <Tick01Icon className="w-2.5 h-2.5" />
                          </div>
                        )}
                      </div>
                      <span className="text-[9px] text-slate-500 dark:text-zinc-400 mt-0.5 block leading-tight truncate">
                        Original manual placement · Session only
                      </span>
                    </div>
                  </button>
                )}
              </div>

              {/* Aspect Ratio Buttons */}
              <div>
                <label className="block text-[10px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider mb-1.5">
                  Aspect Ratio
                </label>
                <div className="grid grid-cols-5 gap-1">
                  {(['auto', '16:9', '9:16', '1:1', '4:3'] as AspectRatioType[]).map((ratio) => (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => onUpdateAppearance({ aspectRatio: ratio })}
                      className={`py-1 rounded-lg text-[11px] font-semibold border transition-all cursor-pointer ${
                        appearance.aspectRatio === ratio
                          ? 'bg-[#D90000] border-[#D90000] text-white font-bold shadow-xs'
                          : 'bg-white dark:bg-[#2B3242] border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#353E54]'
                      }`}
                    >
                      {ratio === 'auto' ? 'Auto' : ratio}
                    </button>
                  ))}
                </div>
              </div>

              {/* Canvas Padding Slider */}
              <div>
                <div className="flex justify-between items-center mb-1">
                  <span className="text-[11px] text-slate-600 dark:text-zinc-400">Canvas Padding</span>
                  <span className="font-mono text-[11px] text-[#5B8F0F] font-bold">
                    {appearance.padding}px
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="64"
                  step="2"
                  value={appearance.padding}
                  onChange={(e) => onUpdateAppearance({ padding: parseInt(e.target.value, 10) })}
                  className="w-full h-1.5 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000] focus:outline-none"
                />
              </div>

              {/* Corner Rounding Slider */}
              <div>
                <div className="flex justify-between items-center mb-1">
                  <span className="text-[11px] text-slate-600 dark:text-zinc-400">Corner Radius</span>
                  <span className="font-mono text-[11px] text-[#5B8F0F] font-bold">
                    {appearance.borderRadius}px
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="32"
                  step="2"
                  value={appearance.borderRadius}
                  onChange={(e) => onUpdateAppearance({ borderRadius: parseInt(e.target.value, 10) })}
                  className="w-full h-1.5 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000] focus:outline-none"
                />
              </div>

              {/* Screen Border Width & Color */}
              <div className="space-y-1.5 pt-2 border-t border-slate-200/80 dark:border-white/10">
                <div className="flex justify-between items-center">
                  <span className="text-[11px] text-slate-600 dark:text-zinc-400">Screen Border</span>
                  <span className="font-mono text-[11px] text-slate-700 dark:text-zinc-300 font-bold">
                    {appearance.screenBorderWidth ?? (currentLayout === 'overlay' || currentLayout === 'corner-cam' ? 0 : 2)}px
                  </span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="12"
                  step="1"
                  value={appearance.screenBorderWidth ?? (currentLayout === 'overlay' || currentLayout === 'corner-cam' ? 0 : 2)}
                  onChange={(e) =>
                    onUpdateAppearance({ screenBorderWidth: parseInt(e.target.value, 10) })
                  }
                  className="w-full h-1.5 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000]"
                />
                {(appearance.screenBorderWidth ?? (currentLayout === 'overlay' || currentLayout === 'corner-cam' ? 0 : 2)) > 0 && (
                  <BorderColorControl
                    color={appearance.screenBorderColor || '#ffffff'}
                    placeholder="#FFFFFF"
                    onChange={(col) => onUpdateAppearance({ screenBorderColor: col })}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Segregated Presenter Camera Box */}
          {(currentLayout === 'corner-cam' || project.source.camBlob) && (
            <div className="bg-slate-50 dark:bg-[#232936]/75 rounded-xl border border-slate-200 dark:border-white/10 p-3 space-y-2.5 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold text-slate-600 dark:text-zinc-300 uppercase tracking-wider">
                  Presenter Camera
                </span>
                    <button
                      type="button"
                      onClick={() => onUpdateAppearance({ cameraHidden: !appearance.cameraHidden })}
                      className={`text-[10px] font-semibold px-2 py-0.5 rounded cursor-pointer border transition-colors ${
                        appearance.cameraHidden
                          ? 'bg-rose-500/10 text-rose-500 border-rose-500/30'
                          : 'bg-[#5B8F0F]/10 text-[#5B8F0F] border-[#5B8F0F]/30'
                      }`}
                    >
                      {appearance.cameraHidden ? 'Hidden' : 'Visible'}
                    </button>
                  </div>

                  {!appearance.cameraHidden && (
                    <>
                      {/* Camera Position: Compact Visual 4-Corner Grid + Custom Placement */}
                      <div>
                        <span className="block text-[10px] text-slate-600 dark:text-zinc-400 mb-1.5">Position</span>
                        <div className="flex items-stretch gap-2">
                          {/* Compact 2x2 Visual Screen Corner Grid */}
                          <div
                            className="relative w-24 h-14 shrink-0 rounded-lg bg-slate-200/80 dark:bg-[#151922] border border-slate-300 dark:border-white/15 grid grid-cols-2 grid-rows-2 p-1 gap-1 shadow-inner"
                            aria-label="Camera corner placement grid"
                          >
                            {(
                              [
                                { id: 'top-left', align: 'items-start justify-start', label: 'Top Left' },
                                { id: 'top-right', align: 'items-start justify-end', label: 'Top Right' },
                                { id: 'bottom-left', align: 'items-end justify-start', label: 'Bottom Left' },
                                { id: 'bottom-right', align: 'items-end justify-end', label: 'Bottom Right' },
                              ] as const
                            ).map((corner) => {
                              const activePos = appearance.cameraPosition || 'bottom-right';
                              const isActive = activePos === corner.id;
                              return (
                                <button
                                  key={corner.id}
                                  type="button"
                                  title={corner.label}
                                  aria-label={`Place camera at ${corner.label}`}
                                  onClick={() =>
                                    onUpdateAppearance({
                                      cameraPosition: corner.id,
                                      cameraCustomX: undefined,
                                      cameraCustomY: undefined,
                                      cameraCustomWidth: undefined,
                                      cameraCustomHeight: undefined,
                                    })
                                  }
                                  className={`flex ${corner.align} p-0.5 rounded transition-colors cursor-pointer ${
                                    isActive
                                      ? 'bg-[#D90000]/15'
                                      : 'hover:bg-slate-300/70 dark:hover:bg-white/10'
                                  }`}
                                >
                                  <span
                                    className={`w-3.5 h-2.5 rounded-[3px] transition-all ${
                                      isActive
                                        ? 'bg-[#D90000] ring-1 ring-white/80 shadow-xs scale-105'
                                        : 'bg-slate-400/50 dark:bg-zinc-600/70'
                                    }`}
                                  />
                                </button>
                              );
                            })}
                          </div>

                          {/* Custom Placement Button */}
                          <div className="flex-1 flex flex-col justify-between gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                if (
                                  customLayoutSnapshot &&
                                  customLayoutSnapshot.cameraCustomX !== undefined &&
                                  customLayoutSnapshot.cameraCustomY !== undefined &&
                                  appearance.cameraPosition !== 'custom'
                                ) {
                                  onUpdateAppearance({
                                    cameraPosition: 'custom',
                                    cameraCustomX: customLayoutSnapshot.cameraCustomX,
                                    cameraCustomY: customLayoutSnapshot.cameraCustomY,
                                    cameraCustomWidth: customLayoutSnapshot.cameraCustomWidth,
                                    cameraCustomHeight: customLayoutSnapshot.cameraCustomHeight,
                                  });
                                } else {
                                  onUpdateAppearance({
                                    cameraPosition: 'custom',
                                    cameraCustomX: appearance.cameraCustomX ?? 38,
                                    cameraCustomY: appearance.cameraCustomY ?? 36,
                                  });
                                }
                              }}
                              className={`flex-1 px-2.5 py-1.5 rounded-lg text-[10px] font-bold border transition-all cursor-pointer flex items-center justify-center text-center leading-tight ${
                                appearance.cameraPosition === 'custom'
                                  ? 'bg-[#D90000] border-[#D90000] text-white shadow-xs'
                                  : 'bg-white dark:bg-[#2B3242] border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-200 hover:border-[#D90000]/50'
                              }`}
                            >
                              Custom Placement
                            </button>
                            {appearance.cameraPosition === 'custom' && (
                              <span className="text-[9px] text-slate-500 dark:text-zinc-400 text-center leading-tight">
                                Drag camera on preview
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Camera Shape */}
                      <div>
                        <span className="block text-[10px] text-slate-600 dark:text-zinc-400 mb-1">Shape</span>
                        <div className="grid grid-cols-3 gap-1">
                          {[
                            { id: 'circle', label: 'Circle' },
                            { id: 'squircle', label: 'Squircle' },
                            { id: 'square', label: 'Square' },
                          ].map((sh) => (
                            <button
                              key={sh.id}
                              type="button"
                              onClick={() =>
                                onUpdateAppearance({
                                  cameraShape: sh.id as 'circle' | 'squircle' | 'square',
                                })
                              }
                              className={`py-1 text-[10px] font-semibold rounded border transition-all cursor-pointer ${
                                (appearance.cameraShape || 'circle') === sh.id
                                  ? 'bg-[#5B8F0F] border-[#5B8F0F] text-white font-bold'
                                  : 'bg-white dark:bg-[#2B3242] border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-300'
                              }`}
                            >
                              {sh.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      {/* Camera Size Slider */}
                      <div>
                        <div className="flex justify-between items-center mb-1">
                          <span className="text-[10px] text-slate-600 dark:text-zinc-400">Size</span>
                          <span className="font-mono text-[10px] text-[#5B8F0F] font-bold">
                            {appearance.cameraSize || 25}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min="5"
                          max="40"
                          step="1"
                          value={appearance.cameraSize || 25}
                          onChange={(e) => onUpdateAppearance({ cameraSize: parseInt(e.target.value, 10) })}
                          className="w-full h-1 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000]"
                        />
                      </div>

                      {/* Camera Border Width & Color */}
                      <div className="space-y-1.5 pt-1 border-t border-slate-200/70 dark:border-white/10">
                        <div className="flex justify-between items-center">
                          <span className="text-[10px] text-slate-600 dark:text-zinc-400">Border</span>
                          <span className="font-mono text-[10px] text-slate-700 dark:text-zinc-300 font-bold">
                            {appearance.cameraBorderWidth ?? 3}px
                          </span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="10"
                          step="1"
                          value={appearance.cameraBorderWidth ?? 3}
                          onChange={(e) =>
                            onUpdateAppearance({ cameraBorderWidth: parseInt(e.target.value, 10) })
                          }
                          className="w-full h-1 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000]"
                        />
                        {(appearance.cameraBorderWidth ?? 3) > 0 && (
                          <BorderColorControl
                            color={appearance.cameraBorderColor || '#38bdf8'}
                            placeholder="#38BDF8"
                            onChange={(col) => onUpdateAppearance({ cameraBorderColor: col })}
                          />
                        )}
                      </div>
                    </>
                  )}
            </div>
          )}

          <div className="bg-slate-50 dark:bg-[#232936]/75 rounded-xl border border-slate-200 dark:border-white/10 overflow-hidden shadow-xs">
            <div className="p-3 space-y-3">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 dark:text-zinc-200">
                <ColorsIcon className="w-3.5 h-3.5 text-[#D90000]" />
                <span>{t.editor?.canvasBackground || 'Canvas Background'}</span>
              </div>
              {/* Category Tabs */}
              <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/70 dark:bg-[#1B202B] border border-slate-300/60 dark:border-white/10">
                {bgCategories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setActiveBgCategory(cat.id)}
                    className={`flex-1 py-1 px-1 rounded-md text-[10px] font-semibold transition-all cursor-pointer truncate text-center ${
                      activeBgCategory === cat.id
                        ? 'bg-white dark:bg-[#31394D] text-slate-900 dark:text-white shadow-xs font-bold'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    <span className="mr-1 opacity-75">{cat.icon}</span>
                    <span>{cat.label}</span>
                  </button>
                ))}
              </div>

              {/* Presets Grid (Square Image Swatches + Add Image button in Image tab) */}
              <div className={`grid gap-2 max-h-56 overflow-y-auto pr-0.5 ${activeBgCategory === 'apple' ? 'grid-cols-4' : 'grid-cols-2'}`}>
                {filteredBgPresets.map((preset) => {
                  const isSelected = appearance.background === preset.value;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onUpdateAppearance({ background: preset.value })}
                      title={preset.name}
                      className={`group relative flex flex-col rounded-xl border transition-all cursor-pointer text-left overflow-hidden ${
                        activeBgCategory === 'apple' ? 'p-0.5 aspect-square' : 'p-1.5'
                      } ${
                        isSelected
                          ? 'border-[#5B8F0F] ring-2 ring-[#5B8F0F]/40 bg-[#5B8F0F]/10 shadow-xs'
                          : 'border-slate-200 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 bg-white dark:bg-[#2B3242]'
                      }`}
                      aria-label={preset.name}
                    >
                      <div
                        className={`w-full rounded-lg border border-black/10 dark:border-white/10 relative overflow-hidden bg-cover bg-center ${
                          activeBgCategory === 'apple' ? 'h-full' : 'h-11 mb-1.5'
                        }`}
                        style={{
                          background: preset.value.startsWith('http') || preset.value.startsWith('data:')
                            ? `url(${preset.value}) center/cover no-repeat`
                            : preset.value,
                        }}
                      >
                        {isSelected && (
                          <div className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#5B8F0F] text-white flex items-center justify-center shadow-xs">
                            <Tick01Icon className="w-2.5 h-2.5" />
                          </div>
                        )}
                      </div>
                      {activeBgCategory !== 'apple' && (
                        <span className="font-semibold text-[10px] text-slate-800 dark:text-zinc-200 truncate w-full">
                          {preset.name}
                        </span>
                      )}
                    </button>
                  );
                })}

                {activeBgCategory === 'apple' &&
                  customImages.map((img) => {
                    const isSelected = appearance.background === img.value;
                    return (
                      <button
                        key={img.id}
                        type="button"
                        onClick={() => onUpdateAppearance({ background: img.value })}
                        title={img.name}
                        className={`relative p-0.5 aspect-square rounded-xl border transition-all cursor-pointer overflow-hidden ${
                          isSelected
                            ? 'border-[#5B8F0F] ring-2 ring-[#5B8F0F]/40 shadow-xs'
                            : 'border-slate-200 dark:border-white/10 hover:border-slate-300'
                        }`}
                      >
                        <div
                          className="w-full h-full rounded-lg bg-cover bg-center"
                          style={{ background: img.value, backgroundSize: 'cover', backgroundPosition: 'center' }}
                        />
                      </button>
                    );
                  })}

                {activeBgCategory === 'apple' && (
                  <>
                    <button
                      type="button"
                      onClick={() => bgFileInputRef.current?.click()}
                      className="aspect-square rounded-xl border border-dashed border-slate-300 dark:border-white/20 hover:border-[#D90000] hover:bg-slate-100/70 dark:hover:bg-white/5 flex items-center justify-center text-slate-400 hover:text-[#D90000] transition-colors cursor-pointer"
                      title="Upload custom background image"
                      aria-label="Upload custom background image"
                    >
                      <Plus className="w-4 h-4" />
                    </button>
                    <input
                      ref={bgFileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadCustomImage}
                      className="hidden"
                    />
                  </>
                )}
              </div>
            </div>
          </div>
          </div>
        )}

        {/* TAB 2: CROP & SPEED RAMPS */}
        {activeTab === 'speed' && (
          <div className="space-y-3">
            {/* Screen Crop Card */}
            <div className="bg-slate-50 dark:bg-[#232936]/75 rounded-xl border border-slate-200 dark:border-white/10 p-3 space-y-2.5 shadow-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 dark:text-zinc-200">
                  <Crop className="w-3.5 h-3.5 text-[#D90000]" />
                  <span>Screen Crop</span>
                </div>
                {(crop.x > 0 || crop.y > 0 || crop.width < 1 || crop.height < 1) && (
                  <button
                    type="button"
                    onClick={() => onUpdateAppearance({ crop: undefined })}
                    className="text-[10px] font-bold text-[#D90000] hover:underline cursor-pointer flex items-center gap-1"
                  >
                    <RotateLeft01Icon className="w-3 h-3" />
                    <span>Reset</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <div className="flex justify-between text-[10px] text-slate-500 dark:text-zinc-400 mb-0.5">
                    <span>Left</span>
                    <span className="font-mono">{Math.round(crop.x * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="45"
                    value={Math.round(crop.x * 100)}
                    onChange={(e) => {
                      const x = parseInt(e.target.value, 10) / 100;
                      const width = Math.max(0.2, Math.min(crop.width, 1 - x));
                      onUpdateAppearance({ crop: { ...crop, x, width } });
                    }}
                    className="w-full h-1 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[10px] text-slate-500 dark:text-zinc-400 mb-0.5">
                    <span>Top</span>
                    <span className="font-mono">{Math.round(crop.y * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="45"
                    value={Math.round(crop.y * 100)}
                    onChange={(e) => {
                      const y = parseInt(e.target.value, 10) / 100;
                      const height = Math.max(0.2, Math.min(crop.height, 1 - y));
                      onUpdateAppearance({ crop: { ...crop, y, height } });
                    }}
                    className="w-full h-1 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[10px] text-slate-500 dark:text-zinc-400 mb-0.5">
                    <span>Width</span>
                    <span className="font-mono">{Math.round(crop.width * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="20"
                    max={Math.max(20, Math.round((1 - crop.x) * 100))}
                    value={Math.min(Math.round(crop.width * 100), Math.round((1 - crop.x) * 100))}
                    onChange={(e) => {
                      const width = Math.max(0.2, Math.min(1 - crop.x, parseInt(e.target.value, 10) / 100));
                      onUpdateAppearance({ crop: { ...crop, width } });
                    }}
                    className="w-full h-1 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000]"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[10px] text-slate-500 dark:text-zinc-400 mb-0.5">
                    <span>Height</span>
                    <span className="font-mono">{Math.round(crop.height * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="20"
                    max={Math.max(20, Math.round((1 - crop.y) * 100))}
                    value={Math.min(Math.round(crop.height * 100), Math.round((1 - crop.y) * 100))}
                    onChange={(e) => {
                      const height = Math.max(0.2, Math.min(1 - crop.y, parseInt(e.target.value, 10) / 100));
                      onUpdateAppearance({ crop: { ...crop, height } });
                    }}
                    className="w-full h-1 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000]"
                  />
                </div>
              </div>
            </div>

            {/* Speed Ramp Card */}
            <div className="bg-slate-50 dark:bg-[#232936]/75 rounded-xl border border-slate-200 dark:border-white/10 p-3 space-y-2.5 shadow-xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 dark:text-zinc-200">
                  <Gauge className="w-3.5 h-3.5 text-amber-500" />
                  <span>Speed Ramps</span>
                </div>
                {onAddSpeedAtTime && (
                  <button
                    type="button"
                    onClick={() => onAddSpeedAtTime(currentTime, 2)}
                    className="px-2 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 text-amber-600 dark:text-amber-400 text-[10px] font-bold cursor-pointer"
                  >
                    + Add 2× at Playhead
                  </button>
                )}
              </div>

              {selectedSpeed && onUpdateSpeedSegment ? (
                <div className="p-2.5 rounded-xl bg-white dark:bg-[#1B202B] border border-amber-500/30 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold text-amber-500">
                      Selected ({selectedSpeed.start.toFixed(1)}s – {selectedSpeed.end.toFixed(1)}s)
                    </span>
                    {onRemoveTimelineItem && (
                      <button
                        type="button"
                        onClick={() => onRemoveTimelineItem(selectedSpeed.id)}
                        className="text-[10px] text-rose-500 hover:underline cursor-pointer flex items-center gap-0.5"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>Remove</span>
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-5 gap-1">
                    {[0.5, 1.5, 2, 3, 4].map((spd) => (
                      <button
                        key={spd}
                        type="button"
                        onClick={() => onUpdateSpeedSegment(selectedSpeed.id, { speed: spd })}
                        className={`py-1 rounded-lg text-[10px] font-bold border cursor-pointer transition-colors ${
                          selectedSpeed.speed === spd
                            ? 'bg-amber-500 border-amber-500 text-slate-950'
                            : 'bg-slate-50 dark:bg-[#232936] border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-300'
                        }`}
                      >
                        {spd}×
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-[10px] text-slate-500 dark:text-zinc-400">
                  Click the <strong>Speed</strong> lane on the timeline (or click <em>+ Add 2×</em>) to speed up or slow down any section.
                </p>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: ZOOM EFFECTS */}
        {activeTab === 'zoom' && (
          <div ref={zoomSectionRef} className="bg-slate-50 dark:bg-[#232936]/75 rounded-xl border border-slate-200 dark:border-white/10 overflow-hidden shadow-xs">
            <div className="p-3 space-y-3">
              {onAddZoomAtPlayhead && (
                <button
                  type="button"
                  onClick={onAddZoomAtPlayhead}
                  className="w-full py-2 px-3 rounded-xl bg-[#D90000]/10 hover:bg-[#D90000]/20 text-[#D90000] border border-[#D90000]/25 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                >
                  <Search01Icon className="w-3.5 h-3.5" />
                  <span>+ Add Zoom at Playhead</span>
                </button>
              )}
              {/* Selected Zoom Segment Controls if one is active */}
              {selectedZoom && onUpdateZoomSegment && (
                <div className="p-3 rounded-xl bg-white dark:bg-[#1B202B] border border-[#D90000]/30 shadow-2xs flex flex-col gap-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5">
                      <div className="w-1.5 h-1.5 rounded-full bg-[#D90000] animate-pulse" />
                      <span className="text-[11px] font-bold text-[#D90000]">Selected Zoom</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-mono text-slate-400">
                        {selectedZoom.start.toFixed(1)}s - {selectedZoom.end.toFixed(1)}s
                      </span>
                      {onRemoveZoomSegment && (
                        <button
                          type="button"
                          onClick={() => onRemoveZoomSegment(selectedZoom.id)}
                          className="text-[10px] font-semibold text-rose-500 hover:text-rose-600 hover:bg-rose-500/10 px-1.5 py-0.5 rounded transition-colors cursor-pointer"
                          aria-label="Delete this zoom segment"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Zoom Scale */}
                  <div className="flex flex-col gap-1">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500 dark:text-zinc-400">Zoom Depth</span>
                      <span className="font-mono text-[11px] font-bold text-slate-700 dark:text-zinc-200">
                        {selectedZoom.scale.toFixed(1)}×
                      </span>
                    </div>
                    <input
                      type="range"
                      min="1.2"
                      max="3.0"
                      step="0.1"
                      value={selectedZoom.scale}
                      onChange={(e) =>
                        onUpdateZoomSegment(selectedZoom.id, { scale: parseFloat(e.target.value) })
                      }
                      className="w-full accent-[#D90000]"
                    />
                  </div>

                  {/* Zoom Easing Curve */}
                  <div className="flex flex-col gap-1.5 pt-1 border-t border-slate-200/80 dark:border-white/10">
                    <div className="flex justify-between text-xs">
                      <span className="text-slate-500 dark:text-zinc-400 font-medium">Easing Curve</span>
                      <span className="font-mono text-[10px] text-[#D90000] font-bold uppercase">
                        {selectedZoom.easing || appearance.zoomEasing || 'easeInOut'}
                      </span>
                    </div>
                    <div className="grid grid-cols-3 gap-1">
                      {EASING_OPTIONS.map((opt) => {
                        const currentEasing = selectedZoom.easing || appearance.zoomEasing || 'easeInOut';
                        const isActive = currentEasing === opt.id;
                        return (
                          <div key={opt.id} className="relative group">
                            <button
                              type="button"
                              onClick={() => onUpdateZoomSegment(selectedZoom.id, { easing: opt.id })}
                              className={`w-full py-1 px-1.5 rounded-md text-[10px] font-semibold transition-all cursor-pointer text-center ${
                                isActive
                                  ? 'bg-[#D90000] text-white shadow-2xs'
                                  : 'bg-white dark:bg-[#2B3242] text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#353E54] border border-slate-200 dark:border-white/10'
                              }`}
                              aria-label={opt.desc}
                            >
                              {opt.label}
                            </button>
                            <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-all duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2.5 py-1 rounded-lg bg-slate-900/95 dark:bg-white/95 text-white dark:text-slate-950 text-[11px] font-semibold shadow-xl whitespace-nowrap z-50 border border-white/10 dark:border-black/10">
                              {opt.desc}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Motion Blur */}
                  <div className="flex flex-col gap-2 pt-1 border-t border-slate-200/80 dark:border-white/10">
                    <div className="flex items-center justify-between">
                      <div className="flex flex-col">
                        <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">Motion Blur</span>
                        <span className="text-[9px] text-slate-400 dark:text-zinc-500">Camera velocity blur</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const cur = selectedZoom.motionBlur ?? appearance.zoomMotionBlur ?? true;
                          onUpdateZoomSegment(selectedZoom.id, { motionBlur: !cur });
                        }}
                        className={`w-9 h-5 rounded-full transition-colors relative cursor-pointer ${
                          (selectedZoom.motionBlur ?? appearance.zoomMotionBlur ?? true)
                            ? 'bg-[#D90000]'
                            : 'bg-slate-300 dark:bg-white/15'
                        }`}
                      >
                        <div
                          className={`w-3.5 h-3.5 rounded-full bg-white transition-transform absolute top-0.75 left-0.75 shadow-xs ${
                            (selectedZoom.motionBlur ?? appearance.zoomMotionBlur ?? true) ? 'translate-x-4' : ''
                          }`}
                        />
                      </button>
                    </div>

                    {(selectedZoom.motionBlur ?? appearance.zoomMotionBlur ?? true) && (
                      <div className="flex flex-col gap-1 pl-1">
                        <div className="flex justify-between text-xs">
                          <span className="text-[11px] text-slate-500 dark:text-zinc-400">Blur Intensity</span>
                          <span className="font-mono text-[10px] font-bold text-slate-700 dark:text-zinc-200">
                            {selectedZoom.motionBlurIntensity ?? appearance.zoomMotionBlurIntensity ?? 70}%
                          </span>
                        </div>
                        <input
                          type="range"
                          min="10"
                          max="100"
                          step="5"
                          value={selectedZoom.motionBlurIntensity ?? appearance.zoomMotionBlurIntensity ?? 70}
                          onChange={(e) =>
                            onUpdateZoomSegment(selectedZoom.id, {
                              motionBlurIntensity: parseInt(e.target.value, 10),
                            })
                          }
                          className="w-full accent-[#D90000]"
                        />
                      </div>
                    )}
                  </div>

                  <div className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/25 text-sky-700 dark:text-sky-300 text-[11px] flex items-center gap-2">
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0 animate-pulse" />
                    <span>Click or drag anywhere on the video to position zoom target</span>
                  </div>
                </div>
              )}

              {/* Default Zoom Settings */}
              <div className="flex flex-col gap-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
                  Global Zoom Defaults
                </span>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500 dark:text-zinc-400">Default Zoom Scale</span>
                    <span className="font-mono text-[11px] font-bold text-slate-700 dark:text-zinc-200">
                      {(appearance.autoZoomScale || 1.6).toFixed(1)}×
                    </span>
                  </div>
                  <input
                    type="range"
                    min="1.2"
                    max="3.0"
                    step="0.1"
                    value={appearance.autoZoomScale || 1.6}
                    onChange={(e) => onUpdateAppearance({ autoZoomScale: parseFloat(e.target.value) })}
                    className="w-full accent-[#D90000]"
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500 dark:text-zinc-400">Default Zoom Duration</span>
                    <span className="font-mono text-[11px] font-bold text-slate-700 dark:text-zinc-200">
                      {(appearance.autoZoomDuration || 2.5).toFixed(1)}s
                    </span>
                  </div>
                  <input
                    type="range"
                    min="1.0"
                    max="5.0"
                    step="0.5"
                    value={appearance.autoZoomDuration || 2.5}
                    onChange={(e) => onUpdateAppearance({ autoZoomDuration: parseFloat(e.target.value) })}
                    className="w-full accent-[#D90000]"
                  />
                </div>

                {/* Default Easing Curve */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-500 dark:text-zinc-400">Default Easing</span>
                    <span className="font-mono text-[10px] text-[#D90000] font-bold uppercase">
                      {appearance.zoomEasing || 'easeInOut'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {EASING_OPTIONS.map((opt) => {
                      const isActive = (appearance.zoomEasing || 'easeInOut') === opt.id;
                      return (
                        <div key={opt.id} className="relative group">
                          <button
                            type="button"
                            onClick={() => onUpdateAppearance({ zoomEasing: opt.id })}
                            className={`w-full py-1 px-1.5 rounded-md text-[10px] font-semibold transition-all cursor-pointer text-center ${
                              isActive
                                ? 'bg-[#D90000] text-white shadow-2xs'
                                : 'bg-white dark:bg-[#2B3242] text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#353E54] border border-slate-200 dark:border-white/10'
                            }`}
                            aria-label={opt.desc}
                          >
                            {opt.label}
                          </button>
                          <div className="pointer-events-none opacity-0 group-hover:opacity-100 transition-all duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2.5 py-1 rounded-lg bg-slate-900/95 dark:bg-white/95 text-white dark:text-slate-950 text-[11px] font-semibold shadow-xl whitespace-nowrap z-50 border border-white/10 dark:border-black/10">
                            {opt.desc}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Default Motion Blur */}
                <div className="flex flex-col gap-2 pt-1 border-t border-slate-200/80 dark:border-white/10">
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col">
                      <span className="text-xs font-medium text-slate-700 dark:text-zinc-300">Default Motion Blur</span>
                      <span className="text-[9px] text-slate-400 dark:text-zinc-500">Enable on all new zooms</span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onUpdateAppearance({ zoomMotionBlur: !(appearance.zoomMotionBlur ?? true) })
                      }
                      className={`w-9 h-5 rounded-full transition-colors relative cursor-pointer ${
                        (appearance.zoomMotionBlur ?? true)
                          ? 'bg-[#D90000]'
                          : 'bg-slate-300 dark:bg-white/15'
                      }`}
                    >
                      <div
                        className={`w-3.5 h-3.5 rounded-full bg-white transition-transform absolute top-0.75 left-0.75 shadow-xs ${
                          (appearance.zoomMotionBlur ?? true) ? 'translate-x-4' : ''
                        }`}
                      />
                    </button>
                  </div>

                  {(appearance.zoomMotionBlur ?? true) && (
                    <div className="flex flex-col gap-1 pl-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-[11px] text-slate-500 dark:text-zinc-400">Default Intensity</span>
                        <span className="font-mono text-[10px] font-bold text-slate-700 dark:text-zinc-200">
                          {appearance.zoomMotionBlurIntensity ?? 70}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="10"
                        max="100"
                        step="5"
                        value={appearance.zoomMotionBlurIntensity ?? 70}
                        onChange={(e) =>
                          onUpdateAppearance({ zoomMotionBlurIntensity: parseInt(e.target.value, 10) })
                        }
                        className="w-full accent-[#D90000]"
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: LOCAL WHISPER CAPTIONS & TRANSCRIPT */}
        {activeTab === 'captions' && (() => {
          const captions = extractCaptionSegments(project.timeline);
          const captionsEnabled = appearance.captionsEnabled !== false;
          const captionStyle: CaptionStyleType = appearance.captionStyle || 'pill';
          const captionPos: CaptionPositionType = appearance.captionPosition || 'bottom';
          const captionSize = appearance.captionFontSize || 24;

          const handleGenerate = async () => {
            if (!onSetCaptions || isGeneratingCaptions) return;
            setCaptionError(null);
            setIsGeneratingCaptions(true);
            try {
              const segs = await generateCaptionsWithWhisper(
                project.source.videoBlob,
                project.source.duration,
                whisperModel,
                (upd) => setCaptionProgress(upd)
              );
              onSetCaptions(segs);
              if (segs.length === 0) {
                setCaptionError('No speech detected in this recording.');
              }
            } catch (err) {
              setCaptionError(err instanceof Error ? err.message : 'Caption generation failed.');
            } finally {
              setIsGeneratingCaptions(false);
            }
          };

          return (
            <div className="space-y-3">
              {/* Generate Card */}
              <div className="bg-slate-50 dark:bg-[#232936]/75 rounded-xl border border-slate-200 dark:border-white/10 p-3 space-y-2.5 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-zinc-300 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#5B8F0F]" />
                    Local Whisper Captions
                  </span>
                  <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                    100% On-Device
                  </span>
                </div>

                <select
                  value={whisperModel}
                  onChange={(e) => setWhisperModel(e.target.value as WhisperModelChoice)}
                  disabled={isGeneratingCaptions}
                  className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1B202B] border border-slate-200 dark:border-white/15 text-[11px] font-medium text-slate-800 dark:text-zinc-200 focus:outline-none"
                >
                  <option value="onnx-community/whisper-tiny.en_timestamped">English Fast (Tiny ~40MB)</option>
                  <option value="onnx-community/whisper-tiny_timestamped">Multilingual (Tiny ~45MB)</option>
                  <option value="onnx-community/whisper-base_timestamped">High Accuracy (Base ~75MB)</option>
                </select>

                <button
                  type="button"
                  onClick={handleGenerate}
                  disabled={isGeneratingCaptions}
                  className="w-full py-2 px-3 rounded-lg bg-[#D90000] hover:bg-[#b80000] disabled:opacity-60 text-white text-[11px] font-bold transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-xs"
                >
                  <Captions className="w-3.5 h-3.5" />
                  <span>
                    {isGeneratingCaptions
                      ? 'Transcribing...'
                      : captions.length > 0
                      ? 'Regenerate Captions'
                      : 'Generate Auto-Captions'}
                  </span>
                </button>

                {isGeneratingCaptions && captionProgress && (
                  <div className="space-y-1 pt-0.5">
                    <div className="flex justify-between text-[10px] text-slate-500 dark:text-zinc-400">
                      <span className="truncate">{captionProgress.message}</span>
                      <span className="font-mono font-bold">{captionProgress.progress}%</span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-[#5B8F0F] transition-all duration-200"
                        style={{ width: `${captionProgress.progress}%` }}
                      />
                    </div>
                  </div>
                )}

                {captionError && (
                  <p className="text-[10px] text-rose-600 dark:text-rose-400">{captionError}</p>
                )}
              </div>

              {/* Caption Styling & Subtitle Export */}
              {captions.length > 0 && (
                <>
                  <div className="bg-slate-50 dark:bg-[#232936]/75 rounded-xl border border-slate-200 dark:border-white/10 p-3 space-y-2.5 shadow-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-600 dark:text-zinc-300">
                        Caption Style
                      </span>
                      <button
                        type="button"
                        onClick={() => onUpdateAppearance({ captionsEnabled: !captionsEnabled })}
                        className={`px-2 py-0.5 rounded-full text-[9px] font-bold uppercase cursor-pointer ${
                          captionsEnabled
                            ? 'bg-[#5B8F0F] text-white'
                            : 'bg-slate-200 dark:bg-white/10 text-slate-500'
                        }`}
                      >
                        {captionsEnabled ? 'Visible' : 'Hidden'}
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-1">
                      {(
                        [
                          { id: 'pill', label: 'Pill' },
                          { id: 'highlight', label: 'Karaoke' },
                          { id: 'outline', label: 'Outline' },
                        ] as const
                      ).map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => onUpdateAppearance({ captionStyle: s.id })}
                          className={`py-1 rounded-lg text-[10px] font-semibold border cursor-pointer ${
                            captionStyle === s.id
                              ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900'
                              : 'bg-white dark:bg-[#1B202B] border-slate-200 dark:border-white/10 text-slate-600 dark:text-zinc-300'
                          }`}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>

                    <div className="grid grid-cols-3 gap-1">
                      {(['top', 'center', 'bottom'] as const).map((pos) => (
                        <button
                          key={pos}
                          type="button"
                          onClick={() => onUpdateAppearance({ captionPosition: pos })}
                          className={`py-1 rounded-lg text-[10px] font-semibold capitalize border cursor-pointer ${
                            captionPos === pos
                              ? 'bg-[#D90000] text-white border-[#D90000]'
                              : 'bg-white dark:bg-[#1B202B] border-slate-200 dark:border-white/10 text-slate-600 dark:text-zinc-300'
                          }`}
                        >
                          {pos}
                        </button>
                      ))}
                    </div>

                    <div>
                      <div className="flex justify-between text-[10px] text-slate-500 dark:text-zinc-400 mb-0.5">
                        <span>Size</span>
                        <span className="font-mono font-bold">{captionSize}px</span>
                      </div>
                      <input
                        type="range"
                        min="16"
                        max="40"
                        value={captionSize}
                        onChange={(e) =>
                          onUpdateAppearance({ captionFontSize: parseInt(e.target.value, 10) })
                        }
                        className="w-full h-1 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000]"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-200/70 dark:border-white/10">
                      <button
                        type="button"
                        onClick={() =>
                          downloadSubtitleFile(
                            `${project.title || 'captions'}.srt`,
                            exportCaptionsAsSrt(captions)
                          )
                        }
                        className="py-1.5 px-2 rounded-lg bg-white dark:bg-[#1B202B] border border-slate-200 dark:border-white/15 text-[10px] font-bold text-slate-700 dark:text-zinc-200 hover:border-slate-400 cursor-pointer flex items-center justify-center gap-1"
                      >
                        <Download className="w-3 h-3" />
                        <span>Export .SRT</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          downloadSubtitleFile(
                            `${project.title || 'captions'}.vtt`,
                            exportCaptionsAsVtt(captions)
                          )
                        }
                        className="py-1.5 px-2 rounded-lg bg-white dark:bg-[#1B202B] border border-slate-200 dark:border-white/15 text-[10px] font-bold text-slate-700 dark:text-zinc-200 hover:border-slate-400 cursor-pointer flex items-center justify-center gap-1"
                      >
                        <Download className="w-3 h-3" />
                        <span>Export .VTT</span>
                      </button>
                    </div>
                  </div>

                  {/* Editable Transcript List (Edit by Transcript) */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between px-0.5">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                        Transcript ({captions.length})
                      </span>
                      <span className="text-[9px] text-slate-400">Click time to seek</span>
                    </div>

                    <div className="space-y-1.5 max-h-64 overflow-y-auto pr-0.5">
                      {captions.map((seg) => {
                        const isCurrent = currentTime >= seg.start && currentTime <= seg.end;
                        return (
                          <div
                            key={seg.id}
                            className={`rounded-lg border p-2 space-y-1.5 transition-colors ${
                              isCurrent
                                ? 'bg-[#5B8F0F]/10 border-[#5B8F0F]'
                                : 'bg-white dark:bg-[#1B202B] border-slate-200 dark:border-white/10'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1">
                              <button
                                type="button"
                                onClick={() => onSeekToTime?.(seg.start)}
                                className="font-mono text-[10px] font-bold text-[#D90000] hover:underline cursor-pointer"
                              >
                                {seg.start.toFixed(1)}s – {seg.end.toFixed(1)}s
                              </button>
                              <div className="flex items-center gap-1">
                                {onCutTimeRange && (
                                  <button
                                    type="button"
                                    title="Cut this spoken segment from timeline"
                                    onClick={() => {
                                      onCutTimeRange(seg.start, seg.end);
                                      onRemoveTimelineItem?.(seg.id);
                                    }}
                                    className="p-1 rounded text-slate-500 hover:text-amber-600 hover:bg-amber-500/10 cursor-pointer"
                                  >
                                    <Scissors className="w-3 h-3" />
                                  </button>
                                )}
                                {onRemoveTimelineItem && (
                                  <button
                                    type="button"
                                    title="Delete caption"
                                    onClick={() => onRemoveTimelineItem(seg.id)}
                                    className="p-1 rounded text-slate-500 hover:text-rose-600 hover:bg-rose-500/10 cursor-pointer"
                                  >
                                    <Trash2 className="w-3 h-3" />
                                  </button>
                                )}
                              </div>
                            </div>
                            <input
                              type="text"
                              value={seg.text}
                              onChange={(e) => onUpdateCaptionText?.(seg.id, e.target.value)}
                              className="w-full px-2 py-1 rounded bg-slate-50 dark:bg-[#232936] border border-slate-200 dark:border-white/10 text-[11px] text-slate-800 dark:text-zinc-100 focus:outline-none focus:border-[#D90000]"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </>
              )}
            </div>
          );
        })()}

        {/* TAB 5: ANNOTATIONS & PRIVACY BLUR */}
        {activeTab === 'annotate' && (
          <div className="space-y-3">
            <div className="bg-slate-50 dark:bg-[#232936]/75 rounded-xl border border-slate-200 dark:border-white/10 p-3 space-y-2.5 shadow-xs">
              <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-800 dark:text-zinc-200">
                <MessageSquarePlus className="w-3.5 h-3.5 text-[#D90000]" />
                <span>Add Overlay at Playhead</span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => onAddAnnotation?.('text')}
                  className="flex flex-col items-center gap-1 py-2 px-1 rounded-xl bg-white dark:bg-[#2B3242] hover:border-[#D90000] border border-slate-200 dark:border-white/10 text-[10px] font-bold cursor-pointer transition-colors"
                >
                  <Type className="w-3.5 h-3.5 text-slate-700 dark:text-zinc-200" />
                  <span>Text</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddAnnotation?.('blur')}
                  className="flex flex-col items-center gap-1 py-2 px-1 rounded-xl bg-white dark:bg-[#2B3242] hover:border-[#D90000] border border-slate-200 dark:border-white/10 text-[10px] font-bold cursor-pointer transition-colors"
                >
                  <EyeOff className="w-3.5 h-3.5 text-[#5B8F0F]" />
                  <span>Blur</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddAnnotation?.('arrow')}
                  className="flex flex-col items-center gap-1 py-2 px-1 rounded-xl bg-white dark:bg-[#2B3242] hover:border-[#D90000] border border-slate-200 dark:border-white/10 text-[10px] font-bold cursor-pointer transition-colors"
                >
                  <ArrowRight className="w-3.5 h-3.5 text-[#D90000]" />
                  <span>Arrow</span>
                </button>
              </div>
            </div>

            {annotationItems.length > 0 && (
              <div className="bg-slate-50 dark:bg-[#232936]/75 rounded-xl border border-slate-200 dark:border-white/10 p-2.5 space-y-1.5 shadow-xs">
                <div className="flex items-center justify-between text-[10px] font-bold text-slate-500 dark:text-zinc-400 uppercase tracking-wider px-0.5">
                  <span>Overlays ({annotationItems.length})</span>
                </div>
                <div className="space-y-1 max-h-36 overflow-y-auto pr-0.5">
                  {annotationItems.map((ann, idx) => {
                    const isSelected = ann.id === selectedAnnotationId;
                    const label =
                      ann.kind === 'blur'
                        ? `Blur #${idx + 1}`
                        : ann.kind === 'arrow'
                        ? `Arrow #${idx + 1}`
                        : ann.text || `Text #${idx + 1}`;
                    return (
                      <div
                        key={ann.id}
                        onClick={() => {
                          onSelectAnnotation?.(ann.id);
                          onSeekToTime?.(ann.start);
                        }}
                        className={`flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg border text-[11px] cursor-pointer transition-colors ${
                          isSelected
                            ? 'bg-[#D90000]/10 border-[#D90000] text-slate-900 dark:text-white font-semibold'
                            : 'bg-white dark:bg-[#1B202B] border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-300 hover:border-slate-300 dark:hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              ann.kind === 'blur'
                                ? 'bg-[#5B8F0F]'
                                : ann.kind === 'arrow'
                                ? 'bg-[#D90000]'
                                : 'bg-slate-500'
                            }`}
                          />
                          <span className="truncate">{label}</span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-mono text-[10px] text-slate-400">
                            {ann.start.toFixed(1)}s–{ann.end.toFixed(1)}s
                          </span>
                          {onRemoveTimelineItem && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onRemoveTimelineItem(ann.id);
                              }}
                              className="p-0.5 text-slate-400 hover:text-[#D90000] cursor-pointer"
                              aria-label="Delete overlay"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {selectedAnnotation && onUpdateAnnotation ? (
              <div className="bg-slate-50 dark:bg-[#232936]/75 rounded-xl border border-slate-200 dark:border-white/15 p-3 space-y-2.5 shadow-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-900 dark:text-white capitalize">
                    {selectedAnnotation.kind} Overlay
                  </span>
                  {onRemoveTimelineItem && (
                    <button
                      type="button"
                      onClick={() => onRemoveTimelineItem(selectedAnnotation.id)}
                      className="text-[10px] text-[#D90000] hover:underline cursor-pointer flex items-center gap-0.5 font-semibold"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Delete</span>
                    </button>
                  )}
                </div>

                {selectedAnnotation.kind === 'text' && (
                  <div>
                    <label className="text-[10px] font-semibold text-slate-500 dark:text-zinc-400 block mb-1">
                      Label Text
                    </label>
                    <input
                      type="text"
                      value={selectedAnnotation.text || ''}
                      onChange={(e) => onUpdateAnnotation(selectedAnnotation.id, { text: e.target.value })}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1B202B] border border-slate-200 dark:border-white/15 text-xs text-slate-900 dark:text-white"
                    />
                  </div>
                )}

                {selectedAnnotation.kind === 'blur' && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-1.5">
                      {([
                        { id: 'blur', label: 'Frosted Blur' },
                        { id: 'pixelate', label: 'Pixelate' },
                      ] as const).map((st) => {
                        const active = (selectedAnnotation.blurStyle ?? 'blur') === st.id;
                        return (
                          <button
                            key={st.id}
                            type="button"
                            onClick={() => onUpdateAnnotation(selectedAnnotation.id, { blurStyle: st.id })}
                            className={`py-1.5 rounded-lg text-[10px] font-bold border transition-colors cursor-pointer ${
                              active
                                ? 'bg-[#5B8F0F]/10 border-[#5B8F0F] text-[#5B8F0F] dark:text-[#86C925]'
                                : 'bg-white dark:bg-[#1B202B] border-slate-200 dark:border-white/10 text-slate-600 dark:text-zinc-400'
                            }`}
                          >
                            {st.label}
                          </button>
                        );
                      })}
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] text-slate-500 dark:text-zinc-400 mb-0.5">
                        <span>Blur Strength</span>
                        <span className="font-mono">{selectedAnnotation.blurAmount ?? 18}px</span>
                      </div>
                      <input
                        type="range"
                        min="6"
                        max="36"
                        value={selectedAnnotation.blurAmount ?? 18}
                        onChange={(e) =>
                          onUpdateAnnotation(selectedAnnotation.id, { blurAmount: parseInt(e.target.value, 10) })
                        }
                        className="w-full h-1 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000]"
                      />
                    </div>
                    <div>
                      <div className="flex justify-between text-[10px] text-slate-500 dark:text-zinc-400 mb-0.5">
                        <span>Corner Radius</span>
                        <span className="font-mono">{selectedAnnotation.borderRadius ?? 10}px</span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="32"
                        value={selectedAnnotation.borderRadius ?? 10}
                        onChange={(e) =>
                          onUpdateAnnotation(selectedAnnotation.id, { borderRadius: parseInt(e.target.value, 10) })
                        }
                        className="w-full h-1 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000]"
                      />
                    </div>
                  </div>
                )}

                {(selectedAnnotation.kind === 'text' || selectedAnnotation.kind === 'arrow') && (
                  <div className="flex items-center gap-1.5">
                    {['#D90000', '#0F172A', '#5B8F0F', '#F59E0B', '#111827'].map((col) => (
                      <button
                        key={col}
                        type="button"
                        onClick={() => onUpdateAnnotation(selectedAnnotation.id, { bgColor: col })}
                        className={`w-5 h-5 rounded-full border cursor-pointer ${
                          selectedAnnotation.bgColor === col ? 'ring-2 ring-white scale-110' : 'border-white/20'
                        }`}
                        style={{ backgroundColor: col }}
                      />
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <div className="flex justify-between text-[10px] text-slate-500 dark:text-zinc-400">
                      <span>Width</span>
                      <span className="font-mono">{Math.round(selectedAnnotation.width * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="8"
                      max="80"
                      value={Math.round(selectedAnnotation.width * 100)}
                      onChange={(e) =>
                        onUpdateAnnotation(selectedAnnotation.id, { width: parseInt(e.target.value, 10) / 100 })
                      }
                      className="w-full h-1 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000]"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-[10px] text-slate-500 dark:text-zinc-400">
                      <span>Height</span>
                      <span className="font-mono">{Math.round(selectedAnnotation.height * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="5"
                      max="60"
                      value={Math.round(selectedAnnotation.height * 100)}
                      onChange={(e) =>
                        onUpdateAnnotation(selectedAnnotation.id, { height: parseInt(e.target.value, 10) / 100 })
                      }
                      className="w-full h-1 bg-slate-200 dark:bg-white/15 rounded-lg appearance-none cursor-pointer accent-[#D90000]"
                    />
                  </div>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-zinc-400">
                  Tip: Drag directly on the video preview to reposition.
                </p>
              </div>
            ) : (
              <p className="text-[10px] text-slate-500 dark:text-zinc-400 px-1">
                Add a Text callout, Privacy Blur box, or Arrow, then drag it on the preview canvas.
              </p>
            )}
          </div>
        )}
      </div>
      </div>
    </aside>
  );
};
