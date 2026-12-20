import React, { useState } from 'react';
import {
  Download01Icon,
  FloppyDiskIcon,
  Cancel01Icon,
  Film01Icon,
  Tick01Icon,
} from 'hugeicons-react';
import confetti from 'canvas-confetti';
import { Project } from '../../types';
import { ExportOptions, ExportProgress, renderProjectToVideo } from '../../services/exportRenderer';
import { saveRecordingToDB, generateThumbnailFromBlob, formatBytes } from '../../services/db';
import { useLanguage } from '../../context/LanguageContext';
import { Youtube } from 'lucide-react';
import { YouTubeUploadModal } from '../YouTubeUploadModal';

interface ExportModalProps {
  project: Project;
  onClose: () => void;
  onSavedToLibrary: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  project,
  onClose,
  onSavedToLibrary,
}) => {
  const { currentLang } = useLanguage();
  const [options, setOptions] = useState<ExportOptions>({
    resolutionPreset: '1080p',
    fps: 60,
    bitrateMbps: 12,
    format: 'mp4',
  });

  const [isExporting, setIsExporting] = useState(false);
  const [progress, setProgress] = useState<ExportProgress | null>(null);
  const [exportedBlob, setExportedBlob] = useState<Blob | null>(null);
  const [isSaved, setIsSaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isYouTubeModalOpen, setIsYouTubeModalOpen] = useState(false);

  const handleStartExport = async () => {
    setIsExporting(true);
    setProgress({
      progress: 0,
      renderedSeconds: 0,
      totalSeconds: project.source.duration,
      stage: 'preparing',
    });

    try {
      const rendered = await renderProjectToVideo(project, options, (p) => {
        setProgress(p);
      });

      setExportedBlob(rendered);
      setIsExporting(false);

      // Celebration confetti
      try {
        confetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.6 },
          colors: ['#D90000', '#5B8F0F', '#FFEA93', '#000000'],
        });
      } catch {}
    } catch (err) {
      console.error('Export failed:', err);
      setIsExporting(false);
    }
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
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-md animate-in fade-in duration-150 font-sans">
      <div className="bg-[#232936] border border-white/15 rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden flex flex-col text-[#EDEDED]">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#D90000]/15 text-[#D90000] flex items-center justify-center">
              <Film01Icon className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-white">Export & Download Video</h3>
              <p className="text-[11px] text-[#8E8E98]">Render with canvas framing & background styling</p>
            </div>
          </div>
          {!isExporting && (
            <button
              onClick={onClose}
              className="p-1 text-[#8E8E98] hover:text-white rounded-xl transition-colors cursor-pointer"
            >
              <Cancel01Icon className="w-5 h-5" />
            </button>
          )}
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-5">
          {!exportedBlob && !isExporting ? (
            /* Quality & Resolution Settings */
            <div className="space-y-4 text-xs">
              {/* Resolution */}
              <div>
                <label className="block font-bold text-[#A1A1AA] uppercase tracking-wider text-[10px] mb-2">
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
                          ? 'bg-[#D90000] border-[#D90000] text-white font-bold shadow-[0_0_12px_rgba(217,0,0,0.35)]'
                          : 'bg-[#1B202B] border-white/10 text-zinc-300 hover:bg-[#2B3242]'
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
                  <label className="block font-bold text-[#A1A1AA] uppercase tracking-wider text-[10px] mb-1.5">
                    Format
                  </label>
                  <select
                    value={options.format}
                    onChange={(e) => setOptions({ ...options, format: e.target.value as 'mp4' | 'webm' })}
                    className="w-full bg-[#1B202B] border border-white/10 rounded-xl px-3 py-2.5 text-xs font-semibold text-white focus:outline-none focus:border-[#D90000]"
                  >
                    <option value="mp4">MP4 (H.264 / AAC)</option>
                    <option value="webm">WebM (VP9 / Opus)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[#A1A1AA] uppercase tracking-wider text-[10px] mb-1.5">
                    Frame Rate
                  </label>
                  <select
                    value={options.fps}
                    onChange={(e) => setOptions({ ...options, fps: parseInt(e.target.value, 10) })}
                    className="w-full bg-[#1B202B] border border-white/10 rounded-xl px-3 py-2.5 text-xs font-semibold text-white focus:outline-none focus:border-[#D90000]"
                  >
                    <option value={60}>60 FPS (Ultra Smooth)</option>
                    <option value={30}>30 FPS (Standard)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-[#A1A1AA] uppercase tracking-wider text-[10px] mb-1.5">
                    Bitrate
                  </label>
                  <select
                    value={options.bitrateMbps}
                    onChange={(e) => setOptions({ ...options, bitrateMbps: parseInt(e.target.value, 10) })}
                    className="w-full bg-[#1B202B] border border-white/10 rounded-xl px-3 py-2.5 text-xs font-semibold text-white focus:outline-none focus:border-[#D90000]"
                  >
                    <option value={12}>12 Mbps (High)</option>
                    <option value={20}>20 Mbps (Max)</option>
                    <option value={8}>8 Mbps (Compact)</option>
                  </select>
                </div>
              </div>

              {/* Summary box */}
              <div className="p-3.5 bg-[#1B202B] rounded-2xl border border-white/10 space-y-1.5 text-[11px] text-[#8E8E98]">
                <div className="flex justify-between">
                  <span>Aspect Ratio:</span>
                  <span className="font-semibold text-white">{project.appearance.aspectRatio}</span>
                </div>
                <div className="flex justify-between">
                  <span>Background:</span>
                  <span className="font-semibold text-[#5B8F0F]">Applied canvas style</span>
                </div>
                <div className="flex justify-between">
                  <span>Framing:</span>
                  <span className="font-semibold text-[#FFEA93]">
                    {project.appearance.padding}px padding Â· {project.appearance.borderRadius}px radius
                  </span>
                </div>
              </div>
            </div>
          ) : isExporting ? (
            /* Rendering Progress State */
            <div className="py-6 flex flex-col items-center justify-center text-center space-y-4">
              <div className="relative flex items-center justify-center">
                <div className="w-16 h-16 rounded-full border-4 border-white/15 border-t-[#D90000] animate-spin" />
                <span className="absolute text-xs font-mono font-bold text-[#D90000]">
                  {progress?.progress || 0}%
                </span>
              </div>

              <div className="space-y-1">
                <h4 className="font-bold text-sm text-white">
                  Rendering Studio Video...
                </h4>
                <p className="text-xs text-[#8E8E98]">
                  Compositing layout frames, background shaders, and audio tracks...
                </p>
              </div>

              {/* Progress Bar */}
              <div className="w-full bg-[#1B202B] h-2 rounded-full overflow-hidden border border-white/10">
                <div
                  className="bg-[#D90000] h-full transition-all duration-200 rounded-full shadow-[0_0_10px_rgba(217,0,0,0.5)]"
                  style={{ width: `${progress?.progress || 0}%` }}
                />
              </div>
            </div>
          ) : (
            /* Done State */
            <div className="py-4 flex flex-col items-center justify-center text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-[#5B8F0F]/20 text-[#5B8F0F] flex items-center justify-center shadow-lg border border-[#5B8F0F]/30">
                <Tick01Icon className="w-8 h-8" />
              </div>

              <div className="space-y-1">
                <h4 className="font-bold text-base text-white">
                  Render Completed!
                </h4>
                <p className="text-xs text-[#8E8E98]">
                  Output size: {exportedBlob ? formatBytes(exportedBlob.size, 1, currentLang) : 'Ready'} â€¢ {options.resolutionPreset} @ {options.fps} FPS
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-white/10 bg-[#1B202B] flex items-center justify-end gap-3">
          {!exportedBlob && !isExporting ? (
            <>
              <button
                onClick={onClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-[#8E8E98] hover:text-white hover:bg-[#2B3242] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                onClick={handleStartExport}
                className="px-5 py-2.5 rounded-full bg-[#D90000] hover:bg-[#b80000] text-white text-xs font-black shadow-[0_0_15px_rgba(217,0,0,0.3)] flex items-center gap-2 transition-all active:scale-95 cursor-pointer tracking-wider"
              >
                <Download01Icon className="w-4 h-4 stroke-[2.5]" />
                <span>START EXPORT</span>
              </button>
            </>
          ) : isExporting ? (
            <span className="text-xs text-[#8E8E98] italic">Please wait while frames render...</span>
          ) : (
            <div className="flex items-center gap-2.5 w-full">
              <button
                onClick={handleSaveToLibrary}
                disabled={isSaved || isSaving}
                className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border transition-all cursor-pointer ${
                  isSaved
                    ? 'bg-[#18331E] border-[#5B8F0F] text-[#5B8F0F]'
                    : 'bg-[#2B3242] hover:bg-[#353E54] border-white/15 text-[#D1D1D6]'
                }`}
              >
                {isSaved ? <Tick01Icon className="w-4 h-4" /> : <FloppyDiskIcon className="w-4 h-4" />}
                <span>{isSaved ? 'Saved' : 'Save'}</span>
              </button>

              <button
                type="button"
                onClick={() => setIsYouTubeModalOpen(true)}
                className="flex-1 py-2.5 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 border border-white/15 bg-[#2B3242] hover:bg-[#353E54] text-white transition-all cursor-pointer"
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
