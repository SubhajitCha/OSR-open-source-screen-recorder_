import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  EyeOff,
  Globe,
  Loader2,
  Lock,
  LogOut,
  ShieldCheck,
  Upload,
  X,
  Youtube,
} from 'lucide-react';
import {
  getConfiguredGoogleClientId,
  getValidYouTubeToken,
  hasValidYouTubeToken,
  requestYouTubeUploadToken,
  revokeYouTubeToken,
  uploadVideoToYouTube,
  YouTubePrivacyStatus,
  YouTubeUploadProgress,
  YouTubeUploadResult,
} from '../services/youtubeUpload';
import { formatBytes } from '../services/db';
import { useLanguage } from '../context/LanguageContext';

interface YouTubeUploadModalProps {
  isOpen: boolean;
  onClose: () => void;
  videoBlob: Blob | null;
  defaultTitle?: string;
}

export const YouTubeUploadModal: React.FC<YouTubeUploadModalProps> = ({
  isOpen,
  onClose,
  videoBlob,
  defaultTitle,
}) => {
  const { currentLang } = useLanguage();
  const configuredClientId = getConfiguredGoogleClientId();

  const [clientId, setClientId] = useState<string>(configuredClientId);
  const [title, setTitle] = useState<string>(
    defaultTitle?.trim() || `Screen Recording ${new Date().toLocaleDateString()}`
  );
  const [description, setDescription] = useState<string>('Recorded with OSR (Open Source Screen Recorder)');
  const [privacyStatus, setPrivacyStatus] = useState<YouTubePrivacyStatus>('private');
  const [isSignedIn, setIsSignedIn] = useState<boolean>(hasValidYouTubeToken());
  const [isAuthorizing, setIsAuthorizing] = useState<boolean>(false);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [progress, setProgress] = useState<YouTubeUploadProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<YouTubeUploadResult | null>(null);

  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (isOpen) {
      setIsSignedIn(hasValidYouTubeToken());
      setError(null);
      if (defaultTitle?.trim()) {
        setTitle(defaultTitle.trim().slice(0, 100));
      }
    }
  }, [isOpen, defaultTitle]);

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  if (!isOpen) return null;

  const handleAuthorize = async (): Promise<string | null> => {
    setError(null);
    setIsAuthorizing(true);
    try {
      const token = await requestYouTubeUploadToken(clientId);
      setIsSignedIn(true);
      return token;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to authorize with Google.');
      return null;
    } finally {
      setIsAuthorizing(false);
    }
  };

  const handleSignOut = () => {
    revokeYouTubeToken();
    setIsSignedIn(false);
    setError(null);
  };

  const handleUpload = async () => {
    if (!videoBlob || videoBlob.size === 0) {
      setError('No video file available to upload.');
      return;
    }
    if (!title.trim()) {
      setError('Please enter a video title.');
      return;
    }

    setError(null);
    let token = getValidYouTubeToken();
    if (!token) {
      token = await handleAuthorize();
      if (!token) return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;
    setIsUploading(true);
    setProgress({
      loadedBytes: 0,
      totalBytes: videoBlob.size,
      percentage: 0,
      stage: 'initializing',
    });

    try {
      const uploadResult = await uploadVideoToYouTube({
        blob: videoBlob,
        metadata: {
          title: title.trim(),
          description: description.trim(),
          privacyStatus,
          tags: ['Screen Recording', 'OSR'],
        },
        accessToken: token,
        onProgress: (p) => setProgress(p),
        signal: controller.signal,
      });
      setResult(uploadResult);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') {
        setError('Upload cancelled.');
      } else {
        setError(err instanceof Error ? err.message : 'YouTube upload failed.');
      }
      setIsSignedIn(hasValidYouTubeToken());
    } finally {
      setIsUploading(false);
      abortControllerRef.current = null;
    }
  };

  const handleCancelUpload = () => {
    abortControllerRef.current?.abort();
  };

  const handleClose = () => {
    if (isUploading) return;
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-md animate-in fade-in duration-150 font-sans"
      onClick={handleClose}
    >
      <div
        className="bg-white dark:bg-[#232936] border border-slate-200 dark:border-white/15 rounded-3xl shadow-2xl max-w-lg w-full overflow-hidden flex flex-col text-slate-900 dark:text-[#EDEDED]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#D90000]/10 text-[#D90000] border border-[#D90000]/20">
              <Youtube className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-slate-900 dark:text-white">
                Upload to YouTube
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                {videoBlob ? `Video size: ${formatBytes(videoBlob.size, 1, currentLang)}` : 'Ready to upload'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            disabled={isUploading}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-white/10 transition-colors cursor-pointer disabled:opacity-40"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Security assurance banner */}
          <div className="flex items-start gap-2.5 p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-800 dark:text-emerald-300">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
            <div className="leading-relaxed">
              <span className="font-semibold">Direct &amp; least-privilege upload:</span> Uses only{' '}
              <code className="px-1 py-0.5 rounded bg-emerald-500/15 font-mono text-[10px]">
                youtube.upload
              </code>{' '}
              scope. Your token stays in memory only and your video streams directly to YouTube.
            </div>
          </div>

          {result ? (
            <div className="py-4 flex flex-col items-center text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center border border-emerald-500/25">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <div className="space-y-1">
                <h4 className="font-bold text-base text-slate-900 dark:text-white">
                  Uploaded to YouTube!
                </h4>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Your video is now processing on YouTube ({privacyStatus}).
                </p>
              </div>
              <div className="flex items-center gap-2.5 w-full pt-2">
                <a
                  href={result.watchUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-[#2B3242] hover:bg-slate-200 dark:hover:bg-[#353E54] text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <span>Watch on YouTube</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <a
                  href={result.studioUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 py-2.5 px-3 rounded-xl bg-[#D90000] hover:bg-[#b80000] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <span>YouTube Studio</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            </div>
          ) : (
            <>
              {/* Client ID input if not configured via VITE_GOOGLE_CLIENT_ID */}
              {!configuredClientId && (
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-zinc-300 block mb-1">
                    Google OAuth Web Client ID
                  </label>
                  <input
                    type="text"
                    value={clientId}
                    onChange={(e) => setClientId(e.target.value)}
                    disabled={isUploading}
                    placeholder="1234567890-xxxx.apps.googleusercontent.com"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#1B202B] border border-slate-200 dark:border-white/15 text-xs font-mono text-slate-900 dark:text-white focus:outline-none focus:border-[#D90000]"
                  />
                  <p className="mt-1 text-[10px] text-slate-500 dark:text-zinc-400">
                    Set <code className="font-mono">VITE_GOOGLE_CLIENT_ID</code> in <code className="font-mono">.env</code> to prefill this automatically.
                  </p>
                </div>
              )}

              {/* Title */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-bold text-slate-600 dark:text-zinc-300">
                    Title
                  </label>
                  <span className="text-[10px] text-slate-400">{title.length}/100</span>
                </div>
                <input
                  type="text"
                  maxLength={100}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  disabled={isUploading}
                  placeholder="Enter video title"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#1B202B] border border-slate-200 dark:border-white/15 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#D90000]"
                />
              </div>

              {/* Description */}
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-zinc-300 block mb-1">
                  Description
                </label>
                <textarea
                  rows={3}
                  maxLength={5000}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  disabled={isUploading}
                  placeholder="Describe your recording..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#1B202B] border border-slate-200 dark:border-white/15 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#D90000] resize-none"
                />
              </div>

              {/* Privacy Selector */}
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-zinc-300 block mb-1.5">
                  Visibility
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'private' as const, label: 'Private', icon: Lock },
                    { id: 'unlisted' as const, label: 'Unlisted', icon: EyeOff },
                    { id: 'public' as const, label: 'Public', icon: Globe },
                  ].map((opt) => {
                    const Icon = opt.icon;
                    const active = privacyStatus === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={isUploading}
                        onClick={() => setPrivacyStatus(opt.id)}
                        className={`flex items-center justify-center gap-1.5 py-2 px-2.5 rounded-xl text-xs font-semibold border transition-all cursor-pointer ${
                          active
                            ? 'bg-slate-900 dark:bg-[#31394D] text-white border-slate-900 dark:border-white/25 shadow-xs'
                            : 'bg-slate-50 dark:bg-[#1B202B] text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-white/10 hover:bg-slate-100 dark:hover:bg-white/5'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Auth Status */}
              <div className="flex items-center justify-between p-3 rounded-xl bg-slate-50 dark:bg-[#1B202B] border border-slate-200 dark:border-white/10">
                <div className="flex items-center gap-2 text-xs">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      isSignedIn ? 'bg-emerald-500' : 'bg-slate-400'
                    }`}
                  />
                  <span className="font-semibold text-slate-700 dark:text-zinc-200">
                    {isSignedIn ? 'Google account authorized' : 'Not signed in to YouTube'}
                  </span>
                </div>
                {isSignedIn ? (
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={handleSignOut}
                    className="flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-rose-500 transition-colors cursor-pointer"
                  >
                    <LogOut className="w-3 h-3" />
                    <span>Revoke</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isAuthorizing || isUploading || !clientId.trim()}
                    onClick={handleAuthorize}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-[11px] font-bold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-40"
                  >
                    {isAuthorizing ? 'Signing in...' : 'Sign in with Google'}
                  </button>
                )}
              </div>

              {/* Upload Progress */}
              {isUploading && progress && (
                <div className="space-y-2 pt-1">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-slate-600 dark:text-zinc-300 capitalize">
                      {progress.stage}...
                    </span>
                    <span className="text-[#D90000] font-mono">{progress.percentage}%</span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-[#1B202B] overflow-hidden border border-slate-300/60 dark:border-white/10">
                    <div
                      className="h-full bg-[#D90000] transition-all duration-200 rounded-full"
                      style={{ width: `${progress.percentage}%` }}
                    />
                  </div>
                </div>
              )}

              {/* Error */}
              {error && (
                <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-[#1B202B] flex items-center justify-end gap-3">
          {result ? (
            <button
              type="button"
              onClick={handleClose}
              className="px-5 py-2 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-bold cursor-pointer"
            >
              Done
            </button>
          ) : isUploading ? (
            <button
              type="button"
              onClick={handleCancelUpload}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors cursor-pointer"
            >
              Cancel Upload
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-500 dark:text-zinc-400 hover:bg-slate-200/70 dark:hover:bg-[#2B3242] transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleUpload}
                disabled={isAuthorizing || !clientId.trim() || !videoBlob}
                className="px-5 py-2.5 rounded-full bg-[#D90000] hover:bg-[#b80000] text-white text-xs font-black shadow-[0_0_15px_rgba(217,0,0,0.3)] flex items-center gap-2 transition-all active:scale-95 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
              >
                {isAuthorizing ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Upload className="w-4 h-4" />
                )}
                <span>UPLOAD TO YOUTUBE</span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
