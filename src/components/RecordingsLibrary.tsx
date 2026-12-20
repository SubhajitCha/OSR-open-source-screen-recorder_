import React, { useState, useEffect } from 'react';
import {
  Film01Icon,
  Download01Icon,
  Delete02Icon,
  PlayIcon,
  HardDriveIcon,
  Calendar03Icon,
  Cancel01Icon,
  PencilEdit02Icon,
  Tick01Icon,
  Layers01Icon,
  Camera01Icon,
  RadioIcon,
  Video01Icon,
  AlertCircleIcon,
} from 'hugeicons-react';
import { SavedRecording } from '../types';
import {
  getAllRecordings,
  deleteRecordingFromDB,
  updateRecordingInDB,
  clearAllRecordingsFromDB,
  getStorageInfo,
  formatBytes,
} from '../services/db';
import { downloadBlob, downloadAsMp4 } from '../services/videoTrimmer';
import { useLanguage } from '../context/LanguageContext';
import { Youtube } from 'lucide-react';
import { YouTubeUploadModal } from './YouTubeUploadModal';

interface RecordingsLibraryProps {
  onSelectRecordingForEdit?: (recording: SavedRecording) => void;
  onOpenStudio: () => void;
  onRecordingDeleted?: () => void;
}

export const RecordingsLibrary: React.FC<RecordingsLibraryProps> = ({
  onOpenStudio,
  onRecordingDeleted,
  onSelectRecordingForEdit,
}) => {
  const { currentLang, t } = useLanguage();
  const [recordings, setRecordings] = useState<SavedRecording[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [selectedTag, setSelectedTag] = useState<string>('all');
  const [activePlayback, setActivePlayback] = useState<SavedRecording | null>(null);
  const [playbackUrl, setPlaybackUrl] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState<string>('');

  // Delete confirmation modals (in-app, no window.confirm)
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; title: string } | null>(null);
  const [showClearAllModal, setShowClearAllModal] = useState<boolean>(false);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);
  const [downloadMenuId, setDownloadMenuId] = useState<string | null>(null);
  const [convertingId, setConvertingId] = useState<string | null>(null);
  const [youtubeUploadTarget, setYoutubeUploadTarget] = useState<SavedRecording | null>(null);

  const [storageInfo, setStorageInfo] = useState<{
    formattedUsage: string;
    formattedQuota: string;
    percentage: number;
  }>({
    formattedUsage: '0 B',
    formattedQuota: 'Unknown',
    percentage: 0,
  });

  const loadData = async () => {
    setLoading(true);
    try {
      const items = await getAllRecordings();
      setRecordings(items);
      const storage = await getStorageInfo(currentLang);
      setStorageInfo(storage);
    } catch (err) {
      console.error('Error loading library:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  useEffect(() => {
    getStorageInfo(currentLang).then(setStorageInfo).catch(() => {});
  }, [currentLang]);

  useEffect(() => {
    if (activePlayback?.blob) {
      const url = URL.createObjectURL(activePlayback.blob);
      setPlaybackUrl(url);
      return () => {
        URL.revokeObjectURL(url);
      };
    } else {
      setPlaybackUrl(null);
    }
  }, [activePlayback]);

  const confirmDeleteSingle = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);
    try {
      await deleteRecordingFromDB(deleteTarget.id);
      if (activePlayback?.id === deleteTarget.id) {
        setActivePlayback(null);
      }
      setDeleteTarget(null);
      await loadData();
      onRecordingDeleted?.();
    } catch (err) {
      console.error('Failed to delete recording:', err);
    } finally {
      setIsDeleting(false);
    }
  };

  const confirmClearAll = async () => {
    setIsDeleting(true);
    try {
      await clearAllRecordingsFromDB();
      setActivePlayback(null);
      setShowClearAllModal(false);
      await loadData();
      onRecordingDeleted?.();
    } catch (err) {
      console.error('Failed to clear recordings:', err);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleStartEdit = (rec: SavedRecording) => {
    setEditingId(rec.id);
    setEditTitle(rec.title);
  };

  const handleSaveEdit = async (id: string) => {
    if (editTitle.trim()) {
      await updateRecordingInDB(id, { title: editTitle.trim() });
      setEditingId(null);
      await loadData();
    }
  };

  // Collect all unique tags
  const allTags = Array.from(
    new Set(recordings.flatMap((r) => r.tags || []).filter(Boolean))
  );

  const filteredRecordings = recordings.filter((rec) => {
    const matchesTag = selectedTag === 'all' || (rec.tags && rec.tags.includes(selectedTag));
    return matchesTag;
  });

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const formatDate = (timestamp: number) => {
    return new Date(timestamp).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  return (
    <div id="recordings-library-container" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
      {/* Header with Title & Storage Gauge styled with brand palette */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white dark:bg-[#1E232E] p-6 rounded-3xl border border-slate-200/90 dark:border-white/10 shadow-xs transition-colors">
        <div className="flex items-center gap-3.5">
          <div className="flex items-center justify-center w-11 h-11 rounded-2xl bg-[#D90000]/10 dark:bg-[#D90000]/15 text-[#D90000] border border-[#D90000]/20 shadow-xs">
            <Film01Icon className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-900 dark:text-white tracking-tight">{t.library.title}</h1>
              <span className="text-[11px] font-bold text-[#D90000] dark:text-[#FF6666] bg-[#D90000]/10 dark:bg-[#D90000]/20 border border-[#D90000]/20 px-2.5 py-0.5 rounded-full">
                {recordings.length} {t.library.recordingsTag}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              {t.library.subtitle}
            </p>
          </div>
        </div>

        {/* Right Action & Storage quota card */}
        <div className="flex items-center flex-wrap gap-3">
          <div className="flex items-center gap-3.5 px-3.5 py-2 rounded-2xl bg-slate-50 dark:bg-[#252C3B] border border-slate-200/80 dark:border-white/10 text-xs">
            <div className="flex items-center gap-2 text-slate-700 dark:text-zinc-300">
              <HardDriveIcon className="w-4 h-4 text-slate-400 dark:text-zinc-500" />
              <div>
                <span className="font-bold block text-slate-900 dark:text-zinc-100">{storageInfo.formattedUsage}</span>
                <span className="text-[10px] text-slate-400 dark:text-zinc-500">{t.library.storageUsage}</span>
              </div>
            </div>

            <div className="w-20 bg-slate-200 dark:bg-white/10 rounded-full h-1.5 overflow-hidden">
              <div
                className="bg-[#D90000] h-full rounded-full transition-all duration-300"
                style={{ width: `${Math.min(100, Math.max(storageInfo.percentage, 5))}%` }}
              />
            </div>

            {recordings.length > 0 && (
              <button
                onClick={() => setShowClearAllModal(true)}
                className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-[#D90000] hover:bg-red-50 dark:hover:bg-red-950/30 rounded-full transition-colors cursor-pointer"
                aria-label={t.library.clearAllModalTitle}
              >
                <Delete02Icon className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tag Filters (Only if tags exist) */}
      {allTags.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto w-full pb-1">
          <button
            onClick={() => setSelectedTag('all')}
            className={`px-3.5 py-1.5 text-xs rounded-full font-bold border transition-colors cursor-pointer ${
              selectedTag === 'all'
                ? 'bg-slate-800 dark:bg-[#31394D] text-white border-slate-800 dark:border-white/25 shadow-xs'
                : 'bg-white dark:bg-[#1E232E] text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white border-slate-200 dark:border-white/10 shadow-xs'
            }`}
          >
            {t.library.noTags} ({recordings.length})
          </button>
          {allTags.map((tag) => (
            <button
              key={tag}
              onClick={() => setSelectedTag(tag)}
              className={`px-3.5 py-1.5 text-xs rounded-full font-semibold capitalize border transition-colors cursor-pointer ${
                selectedTag === tag
                  ? 'bg-slate-800 dark:bg-[#31394D] text-white border-slate-800 dark:border-white/25 shadow-xs'
                  : 'bg-white dark:bg-[#1E232E] text-slate-600 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white border-slate-200 dark:border-white/10 shadow-xs'
              }`}
            >
              #{tag}
            </button>
          ))}
        </div>
      )}

      {/* Gallery Grid */}
      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 text-slate-400 dark:text-zinc-500">
          <div className="w-8 h-8 border-2 border-[#D90000] border-t-transparent rounded-full animate-spin mb-3" />
          <p className="text-xs font-medium">{t.library.loadingRecordings}</p>
        </div>
      ) : filteredRecordings.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 p-8 rounded-3xl bg-white dark:bg-[#1E232E] border border-dashed border-slate-200 dark:border-white/15 text-center space-y-4 shadow-xs transition-colors">
          <div className="flex items-center justify-center w-14 h-14 rounded-2xl bg-slate-100 dark:bg-[#252C3B] text-slate-400 dark:text-zinc-400">
            <Video01Icon className="w-7 h-7" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-1">{t.library.emptyTitle}</h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-sm mx-auto">
              {t.library.emptyDesc}
            </p>
          </div>
          <button
            onClick={onOpenStudio}
            className="px-6 py-3 text-xs font-bold text-white bg-[#D90000] hover:bg-[#b80000] rounded-full shadow-lg shadow-[#D90000]/25 transition-all cursor-pointer active:scale-95"
          >
            {t.library.startFirstRecording}
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredRecordings.map((rec) => (
            <div
              key={rec.id}
              id={`recording-card-${rec.id}`}
              className="group flex flex-col rounded-3xl bg-white dark:bg-[#1E232E] border border-slate-200/90 dark:border-white/10 hover:border-slate-300 dark:hover:border-white/20 transition-all duration-200 overflow-hidden shadow-xs hover:shadow-md"
            >
              {/* Thumbnail Container with Play Overlay */}
              <div
                onClick={() => setActivePlayback(rec)}
                className="relative aspect-video w-full bg-[#12161E] cursor-pointer overflow-hidden"
              >
                {rec.thumbnailUrl && rec.thumbnailUrl.trim() !== '' ? (
                  <img
                    src={rec.thumbnailUrl}
                    alt={rec.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-[#1A202B] text-zinc-500">
                    <Film01Icon className="w-8 h-8" />
                  </div>
                )}

                {/* Duration Badge */}
                <div className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded-full bg-black/80 backdrop-blur-sm text-[11px] font-mono font-bold text-white border border-white/10">
                  {formatDuration(rec.duration)}
                </div>

                {/* Mode icon badge */}
                <div className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-black/80 backdrop-blur-sm text-[10px] font-semibold text-white border border-white/10 capitalize flex items-center gap-1">
                  {rec.mode === 'screen_cam' ? (
                    <Layers01Icon className="w-3 h-3 text-[#FFEA93]" />
                  ) : rec.mode === 'cam_only' ? (
                    <Camera01Icon className="w-3 h-3 text-[#FF6666]" />
                  ) : rec.mode === 'audio_only' ? (
                    <RadioIcon className="w-3 h-3 text-[#5B8F0F]" />
                  ) : (
                    <Film01Icon className="w-3 h-3 text-slate-300" />
                  )}
                  <span>{rec.mode.replace('_', ' ')}</span>
                </div>

                {/* Play hover button */}
                <div className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity">
                  <div className="flex items-center justify-center w-12 h-12 rounded-full bg-[#D90000] text-white shadow-lg shadow-[#D90000]/40 group-hover:scale-110 transition-transform">
                    <PlayIcon className="w-5 h-5 fill-current ml-0.5" />
                  </div>
                </div>
              </div>

              {/* Card Body */}
              <div className="p-5 flex-1 flex flex-col justify-between space-y-3">
                <div className="space-y-1.5">
                  {editingId === rec.id ? (
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="flex-1 px-2.5 py-1 text-xs bg-slate-50 dark:bg-[#252C3B] border border-[#D90000] rounded-lg text-slate-900 dark:text-zinc-100"
                        autoFocus
                      />
                      <button
                        onClick={() => handleSaveEdit(rec.id)}
                        className="p-1 text-[#5B8F0F] hover:bg-slate-100 dark:hover:bg-[#2B3242] rounded cursor-pointer"
                      >
                        <Tick01Icon className="w-4 h-4" />
                      </button>
                    </div>
                  ) : (
                    <div className="flex items-start justify-between gap-2">
                      <h3
                        onClick={() => setActivePlayback(rec)}
                        className="text-sm font-bold text-slate-900 dark:text-zinc-100 hover:text-[#D90000] dark:hover:text-[#FF6666] cursor-pointer line-clamp-1 transition-colors"
                      >
                        {rec.title}
                      </h3>
                      <button
                        onClick={() => handleStartEdit(rec)}
                        className="p-1 text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-300 opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer"
                        aria-label="Rename"
                      >
                        <PencilEdit02Icon className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {rec.notes && <p className="text-xs text-slate-500 dark:text-zinc-400 line-clamp-2">{rec.notes}</p>}

                  {/* Metadata Row */}
                  <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-zinc-400 pt-1">
                    <span className="flex items-center gap-1">
                      <Calendar03Icon className="w-3.5 h-3.5 text-slate-400 dark:text-zinc-500" />
                      {formatDate(rec.createdAt)}
                    </span>
                    <span>Â·</span>
                    <span className="font-mono text-slate-700 dark:text-zinc-300 font-medium">{formatBytes(rec.size, 1, currentLang)}</span>
                  </div>

                  {/* Tags */}
                  {rec.tags && rec.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-1">
                      {rec.tags.map((tag, idx) => (
                        <span
                          key={idx}
                          className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 dark:bg-[#252C3B] border border-slate-200 dark:border-white/10 text-slate-600 dark:text-zinc-300"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Actions Footer */}
                <div className="flex items-center justify-between pt-3 border-t border-slate-100 dark:border-white/10">
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => setActivePlayback(rec)}
                      className="flex items-center gap-1 text-xs font-bold text-[#D90000] dark:text-[#FF6666] hover:underline cursor-pointer transition-colors"
                    >
                      <PlayIcon className="w-3.5 h-3.5 fill-current" />
                      <span>Watch</span>
                    </button>

                    {onSelectRecordingForEdit && (
                      <button
                        onClick={() => onSelectRecordingForEdit(rec)}
                        className="flex items-center gap-1 text-xs font-bold text-slate-900 dark:text-zinc-100 hover:bg-slate-100 dark:hover:bg-[#2F374A] cursor-pointer transition-colors bg-slate-100/80 dark:bg-[#252C3B] px-2.5 py-1 rounded-lg border border-slate-200 dark:border-white/10"
                        aria-label="Open in Studio Editor with auto-zoom & background effects"
                      >
                        <PencilEdit02Icon className="w-3 h-3 text-[#D90000]" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-1 relative">
                    <button
                      onClick={() => setDownloadMenuId(downloadMenuId === rec.id ? null : rec.id)}
                      className={`p-1.5 rounded-full transition-colors cursor-pointer ${
                        downloadMenuId === rec.id
                          ? 'bg-slate-200 dark:bg-[#31394D] text-slate-900 dark:text-white'
                          : 'text-slate-400 dark:text-zinc-500 hover:text-slate-700 dark:hover:text-zinc-200 hover:bg-slate-100 dark:hover:bg-[#2B3242]'
                      }`}
                      aria-label="Download (MP4 or WebM)"
                    >
                      <Download01Icon className="w-4 h-4" />
                    </button>

                    {downloadMenuId === rec.id && (
                      <>
                        <div
                          className="fixed inset-0 z-30"
                          onClick={() => setDownloadMenuId(null)}
                        />
                        <div className="absolute right-0 bottom-full mb-2 z-40 w-48 p-1.5 bg-white dark:bg-[#232936] rounded-xl shadow-xl border border-slate-200 dark:border-white/15 animate-in fade-in zoom-in-95 duration-100">
                          <button
                            onClick={async () => {
                              const cleanTitle = rec.title.replace(/\s+/g, '_');
                              setConvertingId(rec.id);
                              try {
                                await downloadAsMp4(rec.blob, cleanTitle, undefined, rec.duration > 0 ? rec.duration : undefined);
                              } catch {
                                downloadBlob(rec.blob, `${cleanTitle}.mp4`);
                              } finally {
                                setConvertingId(null);
                                setDownloadMenuId(null);
                              }
                            }}
                            disabled={convertingId === rec.id}
                            className="w-full text-left px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/10 rounded-lg flex items-center justify-between cursor-pointer transition-colors"
                          >
                            <span>{convertingId === rec.id ? 'Converting...' : 'Download MP4'}</span>
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-[#D90000]/10 text-[#D90000] font-bold">
                              H.264
                            </span>
                          </button>

                          <button
                            onClick={() => {
                              const cleanTitle = rec.title.replace(/\s+/g, '_');
                              downloadBlob(rec.blob, `${cleanTitle}.webm`);
                              setDownloadMenuId(null);
                            }}
                            className="w-full text-left px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-white/10 rounded-lg flex items-center justify-between cursor-pointer transition-colors"
                          >
                            <span>Download WebM</span>
                            <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/10 text-slate-500 dark:text-zinc-300 font-bold">
                              Fast
                            </span>
                          </button>
                        </div>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => setYoutubeUploadTarget(rec)}
                      className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-[#D90000] rounded-full hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                      aria-label="Upload to YouTube"
                      title="Upload to YouTube"
                    >
                      <Youtube className="w-4 h-4" />
                    </button>

                    <button
                      onClick={() => setDeleteTarget({ id: rec.id, title: rec.title })}
                      className="p-1.5 text-slate-400 dark:text-zinc-500 hover:text-[#D90000] rounded-full hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors cursor-pointer"
                      aria-label="Delete from Local Storage"
                    >
                      <Delete02Icon className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* In-App Delete Single Recording Confirmation Modal */}
      {deleteTarget && (
        <div
          id="confirm-delete-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-200"
        >
          <div className="w-full max-w-md bg-white dark:bg-[#232936] rounded-3xl border border-slate-200 dark:border-white/15 shadow-2xl p-6 space-y-4 text-slate-900 dark:text-zinc-100 animate-in zoom-in-95 duration-200">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-2xl bg-[#D90000]/10 text-[#D90000] flex items-center justify-center shrink-0 border border-[#D90000]/20">
                <Delete02Icon className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Delete Recording?</h3>
                <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
                  Are you sure you want to delete <span className="font-semibold text-slate-900 dark:text-white">"{deleteTarget.title}"</span> from your offline storage? This action cannot be undone.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-white/10">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/10 rounded-full transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={confirmDeleteSingle}
                className="px-5 py-2 text-xs font-bold text-white bg-[#D90000] hover:bg-[#b80000] rounded-full shadow-md shadow-[#D90000]/25 transition-all cursor-pointer active:scale-95 disabled:opacity-50"
              >
                {isDeleting ? 'Deleting...' : 'Delete Recording'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* In-App Clear All Recordings Confirmation Modal */}
      {showClearAllModal && (
        <div
          id="confirm-clear-all-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-200"
        >
          <div className="w-full max-w-md bg-white dark:bg-[#232936] rounded-3xl border border-slate-200 dark:border-white/15 shadow-2xl p-6 space-y-4 text-slate-900 dark:text-zinc-100 animate-in zoom-in-95 duration-200">
            <div className="flex items-start gap-3.5">
              <div className="w-10 h-10 rounded-2xl bg-[#D90000]/10 text-[#D90000] flex items-center justify-center shrink-0 border border-[#D90000]/20">
                <AlertCircleIcon className="w-5 h-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Delete All Recordings?</h3>
                <p className="text-xs text-slate-600 dark:text-zinc-300 leading-relaxed">
                  This will permanently wipe all {recordings.length} recordings from your browser's local IndexedDB database.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-white/10">
              <button
                type="button"
                disabled={isDeleting}
                onClick={() => setShowClearAllModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-white/10 rounded-full transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={confirmClearAll}
                className="px-5 py-2 text-xs font-bold text-white bg-[#D90000] hover:bg-[#b80000] rounded-full shadow-md shadow-[#D90000]/25 transition-all cursor-pointer active:scale-95 disabled:opacity-50"
              >
                {isDeleting ? 'Clearing...' : 'Clear All Data'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Video Playback Modal */}
      {activePlayback && (
        <div
          id="library-playback-modal"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-slate-950/70 backdrop-blur-sm"
        >
          <div className="flex flex-col w-full max-w-4xl max-h-[90vh] bg-white dark:bg-[#232936] border border-slate-200 dark:border-white/15 rounded-3xl shadow-2xl overflow-hidden text-slate-900 dark:text-zinc-100">
            <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-white/10 bg-white dark:bg-[#232936]">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">{activePlayback.title}</h3>
                <span className="text-xs text-slate-500 dark:text-zinc-400">
                  {formatDate(activePlayback.createdAt)} Â· {formatBytes(activePlayback.size, 1, currentLang)}
                </span>
              </div>
              <button
                onClick={() => setActivePlayback(null)}
                className="p-2 text-slate-400 dark:text-zinc-400 hover:text-slate-700 dark:hover:text-zinc-200 rounded-full hover:bg-slate-100 dark:hover:bg-white/10 cursor-pointer"
              >
                <Cancel01Icon className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 p-6 flex flex-col items-center justify-center bg-[#12161E]">
              {playbackUrl && (
                <video
                  src={playbackUrl}
                  controls
                  autoPlay
                  className="w-full max-h-[60vh] object-contain rounded-2xl border border-white/10"
                />
              )}
            </div>

            <div className="flex items-center justify-between px-6 py-3.5 border-t border-slate-200 dark:border-white/10 bg-white dark:bg-[#232936] text-xs">
              <span className="text-slate-500 dark:text-zinc-400">Recorded offline with FSR Studio</span>
              <div className="flex items-center gap-2">
                {onSelectRecordingForEdit && (
                  <button
                    onClick={() => {
                      const rec = activePlayback;
                      setActivePlayback(null);
                      onSelectRecordingForEdit(rec);
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 font-bold text-slate-900 dark:text-white bg-slate-100 dark:bg-[#2B3242] hover:bg-slate-200 dark:hover:bg-[#363F54] rounded-full border border-slate-200 dark:border-white/10 shadow-xs cursor-pointer transition-colors"
                  >
                    <PencilEdit02Icon className="w-4 h-4 text-[#D90000]" />
                    <span>Open in Studio Editor</span>
                  </button>
                )}
                <button
                  onClick={() => {
                    const cleanTitle = activePlayback.title.replace(/\s+/g, '_');
                    downloadBlob(activePlayback.blob, `${cleanTitle}.webm`);
                  }}
                  className="flex items-center gap-1.5 px-4 py-2 font-bold text-slate-700 dark:text-zinc-200 bg-slate-100 dark:bg-[#2B3242] hover:bg-slate-200 dark:hover:bg-[#363F54] rounded-full border border-slate-200 dark:border-white/10 shadow-xs cursor-pointer transition-colors"
                  aria-label="Download original WebM capture (Instant)"
                >
                  <Download01Icon className="w-4 h-4" />
                  <span>Download WebM</span>
                </button>

                <button
                  onClick={async () => {
                    const cleanTitle = activePlayback.title.replace(/\s+/g, '_');
                    setConvertingId(activePlayback.id);
                    try {
                      await downloadAsMp4(activePlayback.blob, cleanTitle, undefined, activePlayback.duration > 0 ? activePlayback.duration : undefined);
                    } catch {
                      downloadBlob(activePlayback.blob, `${cleanTitle}.mp4`);
                    } finally {
                      setConvertingId(null);
                    }
                  }}
                  disabled={convertingId === activePlayback.id}
                  className="flex items-center gap-2 px-5 py-2 font-bold text-white bg-[#D90000] hover:bg-[#b80000] rounded-full shadow-md shadow-[#D90000]/25 cursor-pointer transition-all active:scale-95 disabled:opacity-75"
                  aria-label="Convert and download as MP4 (H.264 / AAC)"
                >
                  <Download01Icon className="w-4 h-4" />
                  <span>{convertingId === activePlayback.id ? 'Converting MP4...' : 'Download MP4'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <YouTubeUploadModal
        isOpen={!!youtubeUploadTarget}
        onClose={() => setYoutubeUploadTarget(null)}
        videoBlob={youtubeUploadTarget?.blob || null}
        defaultTitle={youtubeUploadTarget?.title}
      />
    </div>
  );
};
