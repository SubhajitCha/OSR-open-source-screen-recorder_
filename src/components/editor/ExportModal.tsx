import React, { useMemo, useRef, useState } from 'react';
import {
  Download01Icon,
  FloppyDiskIcon,
  Cancel01Icon,
  Film01Icon,
  Tick01Icon,
} from 'hugeicons-react';
import confetti from 'canvas-confetti';
import { AppearanceSettings, Project } from '../../types';
import {
  analyzeExportRequirements,
  ExportOptions,
  ExportProgress,
  renderProjectToVideo,
} from '../../services/exportRenderer';
import { saveRecordingToDB, generateThumbnailFromBlob, formatBytes } from '../../services/db';
import { useLanguage } from '../../context/LanguageContext';
import { Youtube } from 'lucide-react';
import { YouTubeUploadModal } from '../YouTubeUploadModal';

interface ExportModalProps {
  project: Project;
  initialAppearance?: AppearanceSettings;
  onClose: () => void;
  onSavedToLibrary: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  project,
  initialAppearance,
  onClose,
  onSavedToLibrary,
}) => {
  const { currentLang } = useLanguage();
  const srcIsMp4 = (project.source.videoBlob.type || '').toLowerCase().includes('mp4');
  const [options, setOptions] = useState<ExportOptions>({
    resolutionPreset: 'native',
    fps: project.source.fps || 30,
    bitrateMbps: 12,
    format: srcIsMp4 ? 'mp4' : 'mp4',
  });

  const analysis = useMemo(
    () => analyzeExportRequirements(project, options, initialAppearance),
    [project, options, initialAppearance]
  );

  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [exportedBlob, setExportedBlob] = useState<Blob | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isYouTubeModalOpen, setIsYouTubeModalOpen] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const triggerBlobDownload = (blob: Blob, ext: 'mp4' | 'webm') => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.title || 'ScreenStudio_Export'}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleStartExport = async () => {
    setExportError(null);
    if (analysis.mode === 'direct') {
      const ext = (project.source.videoBlob.type || '').toLowerCase().includes('mp4') ? 'mp4' : 'webm';
      triggerBlobDownload(project.source.videoBlob, ext);
      onClose();
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsExporting(true);
    setProgress({
      progress: 0,
      renderedSeconds: 0,
      totalSeconds: project.source.duration,
      stage: 'preparing',
    });

    try {
      const rendered = await renderProjectToVideo(
        project,
        options,
        (p) => {
          setProgress(p);
        },
        controller.signal
      );

      const ext = (rendered.type || '').toLowerCase().includes('webm') && options.format === 'webm' ? 'webm' : 'mp4';
      triggerBlobDownload(rendered, ext);
      setIsExporting(false);

      // Celebration confetti
      try {
        confetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.6 },
          colors: ['#B91C1C', '#5B8F0F', '#FFEA93', '#000000'],
        });
      } catch {}

      onClose();
    } catch (err) {
      if ((err as Error)?.name !== 'AbortError') {
        console.error('Export failed:', err);
        setExportError(err instanceof Error ? err.message : 'Export rendering failed.');
      }
      setIsExporting(false);
      setProgress(null);
    } finally {
      abortControllerRef.current = null;
    }
  };

  const handleCancelExport = () => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsExporting(false);
    setProgress(null);
  };

  const handleDownload = () => {
    if (!exportedBlob) return;
    const url = URL.createObjectURL(exportedBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.title || 'ScreenStudio_Export'}.${options.format === 'mp4' ? 'mp4' : 'webm'}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleSaveToLibrary = async () => {
    if (!exportedBlob || isSaving) return;
    setIsSaving(true);

    try {
      const thumb = await generateThumbnailFromBlob(exportedBlob);
      await saveRecordingToDB({
        id: project.id,
        title: project.title,
        blob: exportedBlob,
        mimeType: exportedBlob.type || 'video/webm',
        duration: project.source.duration,
        size: exportedBlob.size,
        createdAt: project.createdAt || Date.now(),
        thumbnailUrl: thumb,
        mode: 'screen',
        resolution: options.resolutionPreset,
        fps: options.fps,
        bookmarks: project.bookmarks || [],
        tags: ['Screen Studio', 'Edited'],
        project,
      });

      setIsSaved(true);
      setTimeout(() => {
        onSavedToLibrary();
      }, 800);
    } catch (err) {
      console.error('Save to library error:', err);
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 dark:bg-slate-950/65 backdrop-blur-md animate-in fade-in duration-150 font-sans">
      <div className="bg-white dark:bg-[#1E232E] border border-slate-200 dark:border-white/15 rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden flex flex-col text-slate-900 dark:text-[#EDEDED]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-rose-500/10 text-rose-700 dark:text-rose-400 flex items-center justify-center">
              <Film01Icon className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">Export & Download Video</h3>
              <p className="text-[11px] text-slate-500 dark:text-[#8E8E98]">Render with canvas framing & background styling</p>
            </div>
          </div>
          <button
            onClick={isExporting ? handleCancelExport : onClose}
            title={isExporting ? 'Cancel Export' : 'Close'}
            className="p-1 text-slate-400 hover:text-slate-800 dark:text-[#8E8E98] dark:hover:text-white rounded-xl transition-colors cursor-pointer"
          >
            <Cancel01Icon className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5">
          {!exportedBlob && !isExporting ? (
            /* Quality & Resolution Settings */
            <div className="space-y-4 text-xs">
              {/* Resolution */}
              <div>
                <label className="block font-bold text-slate-500 dark:text-[#A1A1AA] uppercase tracking-wider text-[10px] mb-2">
                  Resolution Preset
                </label>
                <div className="grid grid-cols-4 gap-2">
                  {[
                    { id: '1080p', label: '1080p Full HD' },
                    { id: '4k', label: '4K Ultra HD' },
                    { id: '720p', label: '720p HD' },
                    { id: 'native', label: 'Native' },
                  ].map((res) => (
                    <button
                      key={res.id}
                      onClick={() => setOptions({ ...options, resolutionPreset: res.id as any })}
                      className={`py-2.5 px-2 rounded-xl border text-center font-semibold transition-all cursor-pointer ${
                        options.resolutionPreset === res.id
                          ? 'bg-[#B91C1C] border-[#B91C1C] text-white font-bold shadow-xs'
                          : 'bg-slate-50 dark:bg-[#181C25] border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-[#2B3242]'
                      }`}
                    >
                      {res.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Framerate, Bitrate & Format */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-500 dark:text-[#A1A1AA] uppercase tracking-wider text-[10px] mb-1.5">
                    Format
                  </label>
                  <select
                    value={options.format}
                    onChange={(e) => setOptions({ ...options, format: e.target.value as 'mp4' | 'webm' })}
                    className="w-full bg-slate-50 dark:bg-[#181C25] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#B91C1C]"
                  >
                    <option value="mp4">MP4 (H.264 / AAC)</option>
                    <option value="webm">WebM (VP9 / Opus)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-500 dark:text-[#A1A1AA] uppercase tracking-wider text-[10px] mb-1.5">
                    Frame Rate
                  </label>
                  <select
                    value={options.fps}
                    onChange={(e) => setOptions({ ...options, fps: parseInt(e.target.value, 10) })}
                    className="w-full bg-slate-50 dark:bg-[#181C25] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#B91C1C]"
                  >
                    <option value={60}>60 FPS (Ultra Smooth)</option>
                    <option value={30}>30 FPS (Standard)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-500 dark:text-[#A1A1AA] uppercase tracking-wider text-[10px] mb-1.5">
                    Bitrate
                  </label>
                  <select
                    value={options.bitrateMbps}
                    onChange={(e) => setOptions({ ...options, bitrateMbps: parseInt(e.target.value, 10) })}
                    className="w-full bg-slate-50 dark:bg-[#181C25] border border-slate-200 dark:border-white/10 rounded-xl px-3 py-2.5 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:border-[#B91C1C]"
                  >
                    <option value={12}>12 Mbps (High)</option>
                    <option value={20}>20 Mbps (Max)</option>
                    <option value={8}>8 Mbps (Compact)</option>
                  </select>
                </div>
              </div>

              {/* Smart Export Mode Banner */}
              {analysis.mode === 'direct' ? (
                <div className="p-3.5 bg-[#5B8F0F]/10 rounded-2xl border border-[#5B8F0F]/30 space-y-1 text-[11px]">
                  <div className="font-bold text-[#5B8F0F] flex items-center gap-1.5">
                    <Tick01Icon className="w-4 h-4" />
                    <span>Instant Download Ready — No Re-Render Needed</span>
                  </div>
                  <p className="text-slate-600 dark:text-zinc-300 leading-snug">
                    No visual, caption, or timeline edits require re-rendering. Click below to download your recorded file directly.
                  </p>
                </div>
              ) : analysis.mode === 'lossless_trim' ? (
                <div className="p-3.5 bg-slate-100 dark:bg-[#181C25] rounded-2xl border border-slate-200 dark:border-white/10 space-y-1.5 text-[11px]">
                  <div className="font-bold text-slate-900 dark:text-white">
                    Fast Lossless Trim/Cut (No Re-Encoding)
                  </div>
                  <ul className="list-disc list-inside text-slate-600 dark:text-zinc-400 space-y-0.5">
                    {analysis.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>
              ) : (
                <div className="p-3.5 bg-amber-500/10 rounded-2xl border border-amber-500/30 space-y-1.5 text-[11px]">
                  <div className="font-bold text-amber-800 dark:text-amber-300">
                    Re-rendering required for your edits:
                  </div>
                  <ul className="list-disc list-inside text-slate-700 dark:text-zinc-300 space-y-0.5">
                    {analysis.reasons.map((r) => (
                      <li key={r}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}
              {exportError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700 dark:text-rose-300">
                  {exportError}
                </div>
              )}
            </div>
          ) : isExporting ? (
            /* Rendering Progress State */
            <div className="py-6 flex flex-col items-center justify-center text-center space-y-4">
              <div className="relative flex items-center justify-center">
                <div className="w-16 h-16 rounded-full border-4 border-slate-200 dark:border-white/10 border-t-[#B91C1C] dark:border-t-rose-500 animate-spin" />
                <span className="absolute text-xs font-mono font-bold text-slate-800 dark:text-zinc-200">
                  {progress?.progress || 0}%
                </span>
              </div>

              <div className="space-y-1">
                <h4 className="font-bold text-sm text-slate-900 dark:text-white">
                  Rendering Studio Video...
                </h4>
                <p className="text-xs text-slate-500 dark:text-[#8E8E98]">
                  Compositing layout frames, background shaders, and audio tracks...
                </p>
              </div>

              {/* Progress Bar */}
              <div className="w-full bg-slate-200 dark:bg-[#181C25] h-2 rounded-full overflow-hidden border border-slate-200 dark:border-white/10">
                <div
                  className="bg-[#B91C1C] dark:bg-rose-500 h-full transition-all duration-200 rounded-full"
                  style={{ width: `${progress?.progress || 0}%` }}
                />
              </div>
            </div>
          ) : (
            /* Done State */
            <div className="py-4 flex flex-col items-center justify-center text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-[#5B8F0F]/15 text-[#5B8F0F] flex items-center justify-center shadow-sm border border-[#5B8F0F]/30">
                <Tick01Icon className="w-8 h-8" />
              </div>

              <div className="space-y-1">
                <h4 className="font-bold text-base text-slate-900 dark:text-white">
                  Render Completed!
                </h4>
                <p className="text-xs text-slate-500 dark:text-[#8E8E98]">
                  Output size: {exportedBlob ? formatBytes(exportedBlob.size, 1, currentLang) : 'Ready'} • {options.resolutionPreset} @ {options.fps} FPS
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#181C25] flex items-center justify-end gap-3">
          {!exportedBlob && !isExporting ? (
            <>
              <button
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 dark:text-[#8E8E98] hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-[#2B3242] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleStartExport}
                className={`px-5 py-2.5 rounded-full text-white text-xs font-bold shadow-sm flex items-center gap-2 transition-all active:scale-95 cursor-pointer tracking-wide ${
                  analysis.mode === 'direct'
                    ? 'bg-[#5B8F0F] hover:bg-[#4a750c]'
                    : 'bg-[#B91C1C] hover:bg-[#991B1B]'
                }`}
              >
                <Download01Icon className="w-4 h-4 stroke-[2.5]" />
                <span>
                  {analysis.mode === 'direct'
                    ? 'DOWNLOAD DIRECTLY'
                    : analysis.mode === 'lossless_trim'
                    ? 'FAST TRIM EXPORT'
                    : 'RENDER & EXPORT'}
                </span>
              </button>
            </>
          ) : isExporting ? (
            <div className="flex items-center justify-between w-full">
              <span className="text-xs text-slate-500 dark:text-[#8E8E98] italic">
                Please wait while frames render...
              </span>
              <button
                type="button"
                onClick={handleCancelExport}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-white dark:bg-[#2B3242] border border-slate-200 dark:border-white/15 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-[#353E54] transition-colors cursor-pointer"
              >
                Cancel Export
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 w-full">
              <button
                onClick={handleSaveToLibrary}
                disabled={isSaved || isSaving}
                className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  isSaved
                    ? 'bg-[#5B8F0F]/15 border-[#5B8F0F] text-[#5B8F0F]'
                    : 'bg-white dark:bg-[#2B3242] hover:bg-slate-100 dark:hover:bg-[#353E54] border-slate-200 dark:border-white/15 text-slate-700 dark:text-[#D1D1D6]'
                }`}
              >
                {isSaved ? <Tick01Icon className="w-4 h-4" /> : <FloppyDiskIcon className="w-4 h-4" />}
                <span>{isSaved ? 'Saved' : 'Save'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsYouTubeModalOpen(true)}
                className="flex-1 py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border border-slate-200 dark:border-white/15 bg-white dark:bg-[#2B3242] hover:bg-slate-100 dark:hover:bg-[#353E54] text-slate-800 dark:text-white transition-all cursor-pointer"
              >
                <Youtube className="w-4 h-4 text-[#D90000]" />
                <span>YouTube</span>
              </button>

              <button
                onClick={handleDownload}
                className="flex-1 py-2.5 px-3 rounded-full bg-[#D90000] hover:bg-[#b80000] text-white text-xs font-black shadow-[0_0_15px_rgba(217,0,0,0.3)] flex items-center justify-center gap-1.5 transition-all active:scale-95 cursor-pointer"
              >
                <Download01Icon className="w-4 h-4 stroke-[2.5]" />
                <span>DOWNLOAD</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <YouTubeUploadModal
        isOpen={isYouTubeModalOpen}
        onClose={() => setIsYouTubeModalOpen(false)}
        videoBlob={exportedBlob}
        defaultTitle={project.title}
      />
    </div>
  );
};
