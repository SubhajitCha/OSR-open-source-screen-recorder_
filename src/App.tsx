import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  AlertCircleIcon,
  Tick01Icon,
  InformationCircleIcon,
  Cancel01Icon,
} from 'hugeicons-react';
import {
  AudioSettings,
  PipConfig,
  RecordingMode,
  VideoBookmark,
  VideoSettings,
  ActiveView,
  PipPosition,
  SavedRecording,
  RecordingMetadata,
  Project,
  CompositionLayout,
  RecorderAspectRatio,
  RecorderBackgroundConfig,
  SmartRecordingConfig,
  PrompterConfig,
  InputSourceMode,
  MobileConnectionStatus,
  MobileDeviceInfo,
  MobileCameraFacing,
} from './types';
import { RecorderEngine } from './services/recorderEngine';
import { MobileHostSession } from './services/mobileBridge';
import { DEFAULT_RECORDER_BACKGROUND } from './services/backgroundPresets';
import { getAllRecordings, saveRecordingToDB, generateThumbnailFromBlob, saveActiveEditingSession, getActiveEditingSession, clearActiveEditingSession } from './services/db';
import { getBestSupportedVideoMimeType } from './services/browserCapabilities';
import { logbook } from './services/logbook';
import { Navbar } from './components/Navbar';
import { RecorderDashboard } from './components/RecorderDashboard';
import { VideoEditor } from './components/editor/VideoEditor';
import { RecordingsLibrary } from './components/RecordingsLibrary';
import { ServicesStatusPage } from './components/ServicesStatusPage';
import { SettingsModal } from './components/SettingsModal';
import { TechDocsPage } from './components/TechDocsPage';
import { LogbookPage } from './components/LogbookPage';
import { RecordingReviewScreen } from './components/recorder/RecordingReviewScreen';
import { ModeSelectionScreen } from './components/recorder/ModeSelectionScreen';
import { MobileConnectModal } from './components/recorder/MobileConnectModal';
import { MobileCompanionView } from './components/mobile/MobileCompanionView';
import { PrivacyPolicyPage } from './components/pages/PrivacyPolicyPage';
import { AboutUsPage } from './components/pages/AboutUsPage';
import { TermsConditionsPage } from './components/pages/TermsConditionsPage';
import { ContactUsPage } from './components/pages/ContactUsPage';
import { FaqPage } from './components/pages/FaqPage';
import { UpdatesPage } from './components/pages/UpdatesPage';
import { ComparePage } from './components/pages/ComparePage';
import { NotFoundPage } from './components/pages/NotFoundPage';
import { ServerErrorPage } from './components/pages/ServerErrorPage';
import { AppFooter } from './components/AppFooter';
import { useLanguage } from './context/LanguageContext';

const SITE_ORIGIN = 'https://freescreenrecord.com';

const ROUTE_SEO_META: Record<
  Exclude<ActiveView, 'studio'>,
  { path: string; title: string; description: string; robots?: string }
> = {
  about: {
    path: '/about',
    title: 'About FSR Studio — Free Online Screen Recorder',
    description:
      'Learn how FSR Studio (formerly OSR Studio) delivers free, watermark-free online screen recording and desktop sound capture 100% locally in your browser.',
  },
  privacy: {
    path: '/privacy',
    title: 'Privacy Policy — Zero-Upload Browser Recorder | FSR Studio',
    description:
      "Read FSR Studio's zero-upload Privacy Policy. Every screen, webcam, and desktop sound recording stays locally in your browser with no cloud storage.",
  },
  terms: {
    path: '/terms',
    title: 'Terms & Conditions — Free Screen Record Studio',
    description:
      "Review FSR Studio's Terms & Conditions. You keep 100% ownership of all screen and audio recordings created locally with zero royalties or watermarks.",
  },
  contact: {
    path: '/contact',
    title: 'Contact Us — FSR Studio Support & Feedback',
    description:
      'Contact the FSR Studio team for screen recorder troubleshooting, desktop sound setup help, bug reports, feature requests, or open-source collaboration.',
  },
  docs: {
    path: '/docs',
    title: 'Technical Architecture & Docs — FSR Studio',
    description:
      "Explore FSR Studio's browser recording architecture: MediaStream capture, Web Audio API desktop sound mixing, HTML5 Canvas compositing, and MP4 muxing.",
  },
  services: {
    path: '/services',
    title: 'Browser Capability & System Diagnostics — FSR Studio',
    description:
      "Check your browser's MediaRecorder, WebCodecs MP4 export, system audio capture, and IndexedDB storage readiness for online screen recording.",
  },
  library: {
    path: '/library',
    title: 'Recordings Library — Local Offline Videos | FSR Studio',
    description:
      "Access, preview, trim, and export your offline screen and desktop audio recordings saved securely inside your browser's local IndexedDB storage.",
  },
  logbook: {
    path: '/logbook',
    title: 'Session Logbook — FSR Studio',
    description: 'Inspect local recording session diagnostics and browser media events inside FSR Studio.',
    robots: 'noindex, follow',
  },
  faq: {
    path: '/faq',
    title: 'FAQ & Screen Recording Guide — FSR Studio',
    description:
      'Answers on unlimited, cloud-free browser screen recording, phone-as-webcam QR pairing, direct YouTube upload, MP4 export, and privacy.',
  },
  updates: {
    path: '/updates',
    title: 'Updates Log & Changelog — FSR Studio',
    description:
      'Latest features, editor improvements, and fixes shipped to Free Screen Record Studio (FSR Studio).',
  },
  'compare-screen-studio': {
    path: '/screen-studio-alternative',
    title: 'Free Screen Studio Alternative (Browser-Based) — FSR Studio',
    description:
      'Compare FSR Studio vs Screen Studio. Record, frame, zoom, and export MP4 in any browser with zero installs, no macOS lock-in, and no watermark.',
  },
  'compare-camtasia': {
    path: '/camtasia-alternative',
    title: 'Free Camtasia Alternative Online — FSR Studio',
    description:
      'Compare FSR Studio vs Camtasia. Unlimited browser screen recording, built-in timeline editing, QR phone camera swap, and direct YouTube upload.',
  },
  'compare-loom': {
    path: '/loom-alternative',
    title: 'Unlimited Cloud-Free Loom Alternative — FSR Studio',
    description:
      'Compare FSR Studio vs Loom. Unlimited recording duration, 100% local browser privacy, no 5-minute caps, and direct YouTube publishing.',
  },
  'compare-cap': {
    path: '/fsr-studio-vs-cap',
    title: 'FSR Studio vs Cap — Zero-Install Browser Screen Recorder',
    description:
      'Compare FSR Studio vs Cap. Zero-install browser studio with QR mobile camera pairing, live camera swap, and direct YouTube OAuth upload.',
  },
  'compare-obs': {
    path: '/fsr-studio-vs-obs-studio',
    title: 'FSR Studio vs OBS Studio — Instant Browser Recording & Editor',
    description:
      'Compare FSR Studio vs OBS Studio. Skip scene configuration and external editors — record, frame, zoom, and export MP4 in one browser tab.',
  },
  '404': {
    path: '/',
    title: 'Page Not Found (404) — FSR Studio',
    description: 'The requested page could not be found. Return to Free Screen Record Studio to record your screen online.',
    robots: 'noindex, follow',
  },
  '500': {
    path: '/',
    title: 'Application Error (500) — FSR Studio',
    description: 'An unexpected browser error occurred. Return to Free Screen Record Studio to resume recording.',
    robots: 'noindex, follow',
  },
};

function resolveViewFromLocation(): ActiveView {
  try {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash.replace(/^#\/?/, '').toLowerCase();
      const searchParams = new URLSearchParams(window.location.search);
      const rawPath = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();

      let requested = (searchParams.get('view') || hash || rawPath || '').toLowerCase();

      // Standardize common SEO path aliases
      if (requested === 'about-us') requested = 'about';
      if (requested === 'privacy-policy') requested = 'privacy';
      if (requested === 'terms-conditions' || requested === 'terms-of-service') requested = 'terms';
      if (requested === 'contact-us') requested = 'contact';
      if (requested === 'documentation') requested = 'docs';
      if (requested === 'status') requested = 'services';
      if (requested === 'recordings') requested = 'library';
      if (requested === 'faqs') requested = 'faq';
      if (requested === 'changelog' || requested === 'whats-new') requested = 'updates';
      if (requested === 'screen-studio-alternative' || requested === 'compare/screen-studio') requested = 'compare-screen-studio';
      if (requested === 'camtasia-alternative' || requested === 'compare/camtasia') requested = 'compare-camtasia';
      if (requested === 'loom-alternative' || requested === 'compare/loom') requested = 'compare-loom';
      if (requested === 'fsr-studio-vs-cap' || requested === 'compare/cap') requested = 'compare-cap';
      if (requested === 'fsr-studio-vs-obs-studio' || requested === 'compare/obs') requested = 'compare-obs';

      const validViews: ActiveView[] = [
        'studio',
        'library',
        'docs',
        'services',
        'logbook',
        'faq',
        'updates',
        'compare-screen-studio',
        'compare-camtasia',
        'compare-loom',
        'compare-cap',
        'compare-obs',
        'privacy',
        'about',
        'terms',
        'contact',
        '404',
        '500',
      ];

      if (requested) {
        if (validViews.includes(requested as ActiveView)) {
          return requested as ActiveView;
        }
        return '404';
      }
    }
  } catch {
    // ignore
  }
  return 'studio';
}

export default function App() {
  const { currentLang, t } = useLanguage();
  // Phone Companion Route Check (?pair=XXXXXX or /mobile)
  const [mobilePairParam] = useState<{ isMobile: boolean; code: string }>(() => {
    try {
      if (typeof window !== 'undefined') {
        const searchParams = new URLSearchParams(window.location.search);
        const pairCode = searchParams.get('pair');
        const rawPath = window.location.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
        if (pairCode || rawPath === 'mobile') {
          return { isMobile: true, code: (pairCode || '').toUpperCase() };
        }
      }
    } catch {
      // ignore
    }
    return { isMobile: false, code: '' };
  });

  // Navigation & Views with deep-link path/hash/search support
  const [activeView, setActiveView] = useState<ActiveView>(resolveViewFromLocation);

  const navigateToView = useCallback(
    (targetView: ActiveView, replaceHistory: boolean = false) => {
      setActiveView(targetView);
      try {
        if (typeof window !== 'undefined' && targetView !== '404' && targetView !== '500') {
          const targetPath = targetView === 'studio' ? '/' : ROUTE_SEO_META[targetView].path;
          const nextUrl = new URL(window.location.href);
          nextUrl.pathname = targetPath;
          nextUrl.searchParams.delete('view');
          nextUrl.hash = '';
          if (targetView === 'studio') {
            if (currentLang !== 'en') {
              nextUrl.searchParams.set('lang', currentLang);
            } else {
              nextUrl.searchParams.delete('lang');
            }
          } else {
            nextUrl.searchParams.delete('lang');
          }
          const relativeUrl = `${nextUrl.pathname}${nextUrl.search}`;
          if (relativeUrl !== `${window.location.pathname}${window.location.search}` || window.location.hash) {
            if (replaceHistory) {
              window.history.replaceState({}, '', relativeUrl);
            } else {
              window.history.pushState({}, '', relativeUrl);
            }
          }
        }
      } catch {
        // ignore
      }
    },
    [currentLang]
  );
  const [hasSelectedInitialMode, setHasSelectedInitialMode] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [recordingsCount, setRecordingsCount] = useState<number>(0);

  // In-App Toast Notification State
  const [toast, setToast] = useState<{
    id: string;
    type: 'error' | 'success' | 'info';
    message: string;
  } | null>(null);

  const showToast = useCallback((message: string, type: 'error' | 'success' | 'info' = 'info') => {
    const id = Math.random().toString(36).substring(2, 8);
    setToast({ id, type, message });
    setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, 5000);
  }, []);

  // Recording State
  const [recordingState, setRecordingState] = useState<'idle' | 'countdown' | 'recording' | 'paused' | 'review' | 'editing'>('idle');
  const [isStoppingRecording, setIsStoppingRecording] = useState<boolean>(false);
  const [durationSeconds, setDurationSeconds] = useState<number>(0);
  const [bytesRecorded, setBytesRecorded] = useState<number>(0);
  const [bitrateMbps, setBitrateMbps] = useState<number>(0);
  const [micMuted, setMicMuted] = useState<boolean>(false);
  const [activeWebcamStream, setActiveWebcamStream] = useState<MediaStream | null>(null);
  const [activeScreenStream, setActiveScreenStream] = useState<MediaStream | null>(null);
  const [activeMicStream, setActiveMicStream] = useState<MediaStream | null>(null);

  // Synchronous stream refs to ensure zero-leak hardware teardown regardless of React closure state
  const activeWebcamStreamRef = useRef<MediaStream | null>(null);
  const activeScreenStreamRef = useRef<MediaStream | null>(null);
  const activeMicStreamRef = useRef<MediaStream | null>(null);

  const updateActiveWebcamStream = useCallback((stream: MediaStream | null) => {
    activeWebcamStreamRef.current = stream;
    setActiveWebcamStream(stream);
    recorderEngineRef.current?.updateWebcamStream(stream);
  }, []);

  const updateActiveScreenStream = useCallback((stream: MediaStream | null) => {
    activeScreenStreamRef.current = stream;
    setActiveScreenStream(stream);
  }, []);

  const updateActiveMicStream = useCallback((stream: MediaStream | null) => {
    activeMicStreamRef.current = stream;
    setActiveMicStream(stream);
    recorderEngineRef.current?.updateMicStream(stream, audioSettingsRef.current.micVolume);
  }, []);

  // Master teardown function: guarantees total revocation of camera, screen, and mic hardware handles
  // Uses refs exclusively so the identity never changes when streams are set — prevents
  // React useEffect cleanup from tearing down freshly-acquired streams on re-render.
  const stopAllActiveMediaAccess = useCallback(() => {
    const streamsToStop = [
      activeWebcamStreamRef.current,
      activeScreenStreamRef.current,
      activeMicStreamRef.current,
    ];

    streamsToStop.forEach((stream) => {
      if (stream) {
        stream.getTracks().forEach((track) => {
          try {
            track.onended = null;
            track.enabled = false;
            track.stop();
          } catch (_) {}
        });
      }
    });

    activeWebcamStreamRef.current = null;
    activeScreenStreamRef.current = null;
    activeMicStreamRef.current = null;

    setActiveWebcamStream(null);
    setActiveScreenStream(null);
    setActiveMicStream(null);

    if (recorderEngineRef.current) {
      try {
        recorderEngineRef.current.cleanupStreams();
      } catch (_) {}
    }
  }, []);

  // Finished recording output data & Project model
  const [lastRecordingData, setLastRecordingData] = useState<{
    blob: Blob;
    screenBlob?: Blob;
    camBlob?: Blob;
    duration: number;
    mimeType: string;
    bookmarks: VideoBookmark[];
    metadata?: RecordingMetadata;
    project?: Project;
  } | null>(null);

  // Composition States for Clean 3-Zone Studio UX (in-memory for current page session; resets on refresh/close)
  const [compositionLayout, setCompositionLayout] = useState<CompositionLayout>('overlay');
  const [aspectRatio, setAspectRatio] = useState<RecorderAspectRatio>('16:9');
  const [background, setBackground] = useState<RecorderBackgroundConfig>(DEFAULT_RECORDER_BACKGROUND);
  const [smartConfig, setSmartConfig] = useState<SmartRecordingConfig>({
    smoothCursor: true,
    detectClicks: true,
    automaticZoom: true,
    smartFraming: true,
    autoSpeedTyping: true,
  });
  const [prompter, setPrompter] = useState<PrompterConfig>({
    enabled: false,
    text: '',
    speed: 3,
    fontSize: 18,
    isScrolling: false,
  });

  // Legacy Configuration States
  const [mode, setMode] = useState<RecordingMode>('screen_cam');

  const [pipConfig, setPipConfig] = useState<PipConfig>({
    enabled: true,
    position: 'bottom-right',
    shape: 'rounded',
    size: 'medium',
    mirror: true,
    borderWidth: 2,
    borderColor: 'rgba(255, 255, 255, 0.3)',
  });

  const [audioSettings, setAudioSettings] = useState<AudioSettings>({
    includeMic: true,
    includeSystemAudio: true,
    micDeviceId: '',
    micVolume: 1.0,
    systemVolume: 1.0,
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
  });

  const [isMicBlocked, setIsMicBlocked] = useState<boolean>(false);

  // Switchable Input Source State: System Cam & Audio vs Mobile Cam & Audio
  const [inputSource, setInputSource] = useState<InputSourceMode>('system');
  const inputSourceRef = useRef<InputSourceMode>('system');
  const [isMobileModalOpen, setIsMobileModalOpen] = useState<boolean>(false);
  const [mobileStatus, setMobileStatus] = useState<MobileConnectionStatus>('disconnected');
  const [mobileRoomCode, setMobileRoomCode] = useState<string>('');
  const [mobileError, setMobileError] = useState<string | null>(null);
  const [mobileDeviceInfo, setMobileDeviceInfo] = useState<MobileDeviceInfo | null>(null);
  const mobileHostRef = useRef<MobileHostSession | null>(null);

  const [videoSettings, setVideoSettings] = useState<VideoSettings>({
    resolution: 'native',
    fps: 30,
    codec: 'video/webm;codecs=h264,opus',
    bitrateMbps: 6,
    countdownSeconds: 3,
    directSaveToFileSystem: false,
  });

  const modeRef = useRef<RecordingMode>(mode);
  modeRef.current = mode;
  const audioSettingsRef = useRef<AudioSettings>(audioSettings);
  audioSettingsRef.current = audioSettings;

  // Auto-detect optimal video codec and initialize logbook observer & capture handle config on mount
  useEffect(() => {
    if (mobilePairParam.isMobile) return;
    logbook.init();
    const bestCodec = getBestSupportedVideoMimeType();
    setVideoSettings((prev) => ({ ...prev, codec: bestCodec }));
    refreshLibraryCount();

    // Set Capture Handle Config for self-capture detection & coordination
    if (typeof navigator !== 'undefined' && navigator.mediaDevices && 'setCaptureHandleConfig' in navigator.mediaDevices) {
      try {
        (navigator.mediaDevices as any).setCaptureHandleConfig({
          handle: 'fsr-recorder',
          exposeOrigin: true,
          permittedOrigins: ['*'],
        });
      } catch (e) {
        console.warn('Capture Handle Config could not be set:', e);
      }
    }

    // Monitor browser microphone permission changes passively (without prompting or auto-acquiring)
    if (typeof navigator !== 'undefined' && navigator.permissions && navigator.permissions.query) {
      try {
        navigator.permissions
          .query({ name: 'microphone' as PermissionName })
          .then((permissionStatus) => {
            setIsMicBlocked(permissionStatus.state === 'denied');
            permissionStatus.onchange = () => {
              setIsMicBlocked(permissionStatus.state === 'denied');
            };
          })
          .catch(() => {});
      } catch (_) {}
    }
  }, [mobilePairParam.isMobile]);

  // Cleanup media access when navigating away from studio or unmounting unless actively recording
  useEffect(() => {
    if (activeView !== 'studio' && recordingState !== 'recording' && recordingState !== 'paused') {
      stopAllActiveMediaAccess();
    }
  }, [activeView, recordingState, stopAllActiveMediaAccess]);

  useEffect(() => {
    return () => {
      stopAllActiveMediaAccess();
      if (mobileHostRef.current) {
        mobileHostRef.current.destroy();
        mobileHostRef.current = null;
      }
    };
  }, [stopAllActiveMediaAccess]);

  // Normalize legacy ?view= URLs to clean canonical paths on mount
  useEffect(() => {
    try {
      if (typeof window !== 'undefined') {
        const searchParams = new URLSearchParams(window.location.search);
        if (searchParams.has('view') && activeView !== '404' && activeView !== '500') {
          navigateToView(activeView, true);
        }
      }
    } catch {
      // ignore
    }
    // Only normalize on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Hash, pathname, and popstate listener for back/forward browser navigation and direct URLs
  useEffect(() => {
    const handleUrlChange = () => {
      setActiveView(resolveViewFromLocation());
    };

    window.addEventListener('hashchange', handleUrlChange);
    window.addEventListener('popstate', handleUrlChange);
    return () => {
      window.removeEventListener('hashchange', handleUrlChange);
      window.removeEventListener('popstate', handleUrlChange);
    };
  }, []);

  // Sync runtime context with logbook observer
  useEffect(() => {
    logbook.updateContext({
      activeView,
      recordingState,
      resolution: videoSettings.resolution,
      codec: videoSettings.codec,
      mode,
    });
  }, [activeView, recordingState, videoSettings.resolution, videoSettings.codec, mode]);

  // Keep document.title, description, OpenGraph, Twitter, robots, and canonical URL synchronized per view & language
  useEffect(() => {
    try {
      if (typeof document === 'undefined') return;

      const isStudio = activeView === 'studio';
      const routeMeta = isStudio ? null : ROUTE_SEO_META[activeView];

      const pageTitle = isStudio
        ? t.meta?.title || 'Free Online Screen Recorder — No Watermark | FSR Studio'
        : routeMeta!.title;
      const pageDescription = isStudio
        ? t.meta?.description ||
          'Free online screen recorder & desktop sound recorder. Capture screen, webcam PIP, and system audio in MP4 with no watermark and 100% browser privacy.'
        : routeMeta!.description;
      const pageOgTitle = isStudio ? t.meta?.ogTitle || pageTitle : pageTitle;
      const pageOgDescription = isStudio ? t.meta?.ogDescription || pageDescription : pageDescription;
      const canonicalUrl = isStudio
        ? currentLang === 'en'
          ? `${SITE_ORIGIN}/`
          : `${SITE_ORIGIN}/?lang=${encodeURIComponent(currentLang)}`
        : `${SITE_ORIGIN}${routeMeta!.path}`;
      const robotsContent = routeMeta?.robots || 'index, follow';

      if (recordingState === 'recording') {
        const mins = Math.floor(durationSeconds / 60);
        const secs = durationSeconds % 60;
        const formatted = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
        document.title = `🔴 Recording (${formatted}) — FSR Studio`;
      } else if (recordingState === 'paused') {
        document.title = `⏸️ Paused — FSR Studio`;
      } else {
        document.title = pageTitle;
      }

      const setMetaContent = (selector: string, content: string) => {
        const el = document.querySelector(selector);
        if (el) el.setAttribute('content', content);
      };

      setMetaContent('meta[name="description"]', pageDescription);
      setMetaContent('meta[name="robots"]', robotsContent);
      setMetaContent('meta[property="og:title"]', pageOgTitle);
      setMetaContent('meta[property="og:description"]', pageOgDescription);
      setMetaContent('meta[property="og:url"]', canonicalUrl);
      setMetaContent('meta[name="twitter:title"]', pageOgTitle);
      setMetaContent('meta[name="twitter:description"]', pageOgDescription);

      const canonicalEl = document.querySelector('link[rel="canonical"]');
      if (canonicalEl) {
        canonicalEl.setAttribute('href', canonicalUrl);
      }
    } catch {
      // ignore
    }
  }, [activeView, currentLang, t, recordingState, durationSeconds]);

  // Session Recovery: Restore active editing or review session on browser refresh or reload
  useEffect(() => {
    const restoreSession = async () => {
      try {
        const savedState = sessionStorage.getItem('fsr_active_state');
        if (savedState === 'editing' || savedState === 'review') {
          const session = await getActiveEditingSession();
          if (session && session.blob) {
            setLastRecordingData(session);
            setRecordingState(savedState);
            setHasSelectedInitialMode(true);
          }
        }
      } catch (err) {
        console.warn('Could not restore session:', err);
      }
    };
    restoreSession();
  }, []);

  const refreshLibraryCount = async () => {
    try {
      const items = await getAllRecordings();
      setRecordingsCount(items.length);
    } catch {
      // ignore
    }
  };

  // Recorder engine instance reference
  const recorderEngineRef = useRef<RecorderEngine | null>(null);
  const isStartingRecordingRef = useRef<boolean>(false);

  const initRecorderEngine = useCallback(() => {
    if (!recorderEngineRef.current) {
      recorderEngineRef.current = new RecorderEngine({
        onTimeUpdate: (dur) => {
          const rounded = Math.round(dur);
          setDurationSeconds((prev) => (prev === rounded ? prev : rounded));
        },
        onDataChunk: () => {
          // Intentionally no root App state churn during active recording chunks
        },
        onStateChange: (state) => {
          if (state === 'recording') setRecordingState('recording');
          else if (state === 'paused') setRecordingState('paused');
          else if (state === 'stopped') {
            // Handled in stopRecording promise
          }
        },
        onError: (err) => {
          console.warn('Recorder Engine Error:', err);
          const msg = err.message || 'Screen share was not provided or was cancelled.';
          showToast(msg, 'error');
          updateActiveWebcamStream(null);
          isStartingRecordingRef.current = false;
          // Guard: NEVER reset to idle if user is in review or editing
          setRecordingState((prev) => (prev === 'review' || prev === 'editing' ? prev : 'idle'));
        },
        onBookmarkAdded: () => {
          // bookmark added
        },
      });
    }
    return recorderEngineRef.current;
  }, [showToast, updateActiveWebcamStream]);

  const countdownStartTimerRef = useRef<number | null>(null);

  const handleCountdownComplete = useCallback(() => {
    // 1. Immediately dismiss countdown banner and transition state
    setRecordingState('recording');

    if (countdownStartTimerRef.current) {
      window.clearTimeout(countdownStartTimerRef.current);
    }

    // 2. Yield briefly (1-2 frames) so the small banner unmounts cleanly before recording begins
    countdownStartTimerRef.current = window.setTimeout(() => {
      countdownStartTimerRef.current = null;
      try {
        const engine = recorderEngineRef.current;
        if (!engine) {
          throw new Error('Recording engine was closed');
        }
        engine.startMediaRecorder();
      } catch (err: unknown) {
        console.warn('Failed to start media recorder after countdown:', err);
        if (recorderEngineRef.current) {
          recorderEngineRef.current.cleanupStreams();
          recorderEngineRef.current = null;
        }
        updateActiveWebcamStream(null);
        setRecordingState('idle');
        showToast('Could not start recording', 'error');
      }
    }, 32);
  }, [showToast, updateActiveWebcamStream]);

  const handleCountdownCancel = useCallback(() => {
    if (countdownStartTimerRef.current) {
      window.clearTimeout(countdownStartTimerRef.current);
      countdownStartTimerRef.current = null;
    }
    stopAllActiveMediaAccess();
    if (recorderEngineRef.current) {
      recorderEngineRef.current.cleanupStreams();
      recorderEngineRef.current = null;
    }
    setRecordingState('idle');
  }, [stopAllActiveMediaAccess]);

  const handleShareScreenPreview = useCallback(async () => {
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: videoSettings.fps || 60, max: videoSettings.fps || 60 },
        },
        audio: audioSettings.includeSystemAudio ? true : false,
        preferCurrentTab: false,
        selfBrowserSurface: 'exclude',
        surfaceSwitching: 'include',
        systemAudio: audioSettings.includeSystemAudio ? 'include' : 'exclude',
      } as DisplayMediaStreamOptions);
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          updateActiveScreenStream(null);
        };
      }
      updateActiveScreenStream(stream);
    } catch (err: unknown) {
      const domErr = err as { name?: string; message?: string };
      if (
        domErr?.name === 'NotAllowedError' ||
        domErr?.name === 'AbortError' ||
        domErr?.message?.includes('Permission') ||
        domErr?.message?.includes('denied')
      ) {
        return;
      }
      showToast('Could not share screen', 'error');
    }
  }, [videoSettings.fps, audioSettings.includeSystemAudio, showToast, updateActiveScreenStream]);

  const handleStopSharingScreen = useCallback(() => {
    if (activeScreenStream) {
      activeScreenStream.getTracks().forEach((t) => {
        try {
          t.enabled = false;
          t.stop();
        } catch (_) {}
      });
      updateActiveScreenStream(null);
    }
  }, [activeScreenStream, updateActiveScreenStream]);

  const stopWebcamAndMicLocalTracks = useCallback(() => {
    if (activeWebcamStreamRef.current) {
      activeWebcamStreamRef.current.getTracks().forEach((t) => {
        try {
          t.onended = null;
          t.enabled = false;
          t.stop();
        } catch (_) {}
      });
      updateActiveWebcamStream(null);
    }
    if (activeMicStreamRef.current) {
      activeMicStreamRef.current.getTracks().forEach((t) => {
        try {
          t.onended = null;
          t.enabled = false;
          t.stop();
        } catch (_) {}
      });
      updateActiveMicStream(null);
    }
  }, [updateActiveWebcamStream, updateActiveMicStream]);

  const applyMobileStreamsToStudio = useCallback(
    (session: MobileHostSession, info?: MobileDeviceInfo | null) => {
      stopWebcamAndMicLocalTracks();

      const currentMode = modeRef.current;
      const shouldEnableCam = currentMode === 'screen_cam' || currentMode === 'cam_only';
      const shouldEnableMic = audioSettingsRef.current.includeMic || currentMode === 'audio_only';

      if (shouldEnableCam) {
        const mobileCam = session.getClonedVideoStream();
        if (mobileCam) {
          updateActiveWebcamStream(mobileCam);
        }
      }

      if (shouldEnableMic) {
        const mobileMic = session.getClonedAudioStream();
        if (mobileMic) {
          updateActiveMicStream(mobileMic);
          setAudioSettings((prev) => ({ ...prev, includeMic: true }));
          setIsMicBlocked(false);
        }
      }

      if (info) {
        setPipConfig((prev) => {
          const next = {
            ...prev,
            mirror: info.facing !== 'environment',
          };
          recorderEngineRef.current?.updatePipConfig(next);
          return next;
        });
      }
    },
    [stopWebcamAndMicLocalTracks, updateActiveWebcamStream, updateActiveMicStream]
  );

  const ensureMobileHostSession = useCallback(() => {
    if (mobileHostRef.current) {
      return mobileHostRef.current;
    }

    const session = new MobileHostSession({
      onStatusChange: (nextStatus, code, errMsg) => {
        setMobileStatus(nextStatus);
        setMobileRoomCode(code);
        setMobileError(errMsg || null);
      },
      onStreamReady: (info) => {
        setMobileDeviceInfo(info);
        inputSourceRef.current = 'mobile';
        setInputSource('mobile');
        applyMobileStreamsToStudio(session, info);
        showToast(`Connected to ${info.deviceName} — using mobile camera & audio`, 'success');
        window.setTimeout(() => {
          setIsMobileModalOpen(false);
        }, 650);
      },
      onDeviceInfoUpdate: (info) => {
        setMobileDeviceInfo(info);
        if (inputSourceRef.current === 'mobile') {
          setPipConfig((prev) => {
            const next = {
              ...prev,
              mirror: info.facing !== 'environment',
            };
            recorderEngineRef.current?.updatePipConfig(next);
            return next;
          });
        }
      },
      onDisconnected: (reason) => {
        setMobileDeviceInfo(null);
        if (inputSourceRef.current === 'mobile') {
          stopWebcamAndMicLocalTracks();
          inputSourceRef.current = 'system';
          setInputSource('system');
          setPipConfig((prev) => {
            const next = { ...prev, mirror: true };
            recorderEngineRef.current?.updatePipConfig(next);
            return next;
          });
          showToast(reason ? `${reason} — switched to system source` : 'Phone disconnected', 'info');
        }
      },
    });

    mobileHostRef.current = session;
    const code = session.start();
    setMobileRoomCode(code);
    return session;
  }, [applyMobileStreamsToStudio, showToast, stopWebcamAndMicLocalTracks]);

  const handleOpenMobilePairModal = useCallback(() => {
    ensureMobileHostSession();
    setIsMobileModalOpen(true);
  }, [ensureMobileHostSession]);

  const handleFlipMobileCamera = useCallback(
    (facing: MobileCameraFacing) => {
      const session = mobileHostRef.current;
      if (!session || mobileStatus !== 'connected') return;
      session.switchPhoneCamera(facing);
      setMobileDeviceInfo((prev) => (prev ? { ...prev, facing } : prev));
      setPipConfig((prev) => {
        const next = {
          ...prev,
          mirror: facing !== 'environment',
        };
        recorderEngineRef.current?.updatePipConfig(next);
        return next;
      });
    },
    [mobileStatus]
  );

  const handleDisconnectPhone = useCallback(() => {
    if (mobileHostRef.current) {
      mobileHostRef.current.disconnectPhone();
    }
    setIsMobileModalOpen(false);
  }, []);

  const handleToggleCameraPreview = useCallback(async (enable?: boolean) => {
    const shouldEnable = enable !== undefined ? enable : !activeWebcamStream;
    if (!shouldEnable) {
      if (activeWebcamStream) {
        activeWebcamStream.getTracks().forEach((t) => {
          try {
            t.enabled = false;
            t.stop();
          } catch (_) {}
        });
        updateActiveWebcamStream(null);
      }
      return;
    }

    if (inputSourceRef.current === 'mobile') {
      const session = mobileHostRef.current;
      if (session && session.hasLiveVideo()) {
        const clonedCam = session.getClonedVideoStream();
        if (clonedCam) {
          updateActiveWebcamStream(clonedCam);
          return clonedCam;
        }
      }
      handleOpenMobilePairModal();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280, max: 1920 },
          height: { ideal: 720, max: 1080 },
          frameRate: { ideal: 30, max: 60 },
          facingMode: 'user',
        },
      });
      const videoTrack = stream.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.onended = () => {
          updateActiveWebcamStream(null);
        };
      }
      updateActiveWebcamStream(stream);
      return stream;
    } catch {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            frameRate: { ideal: 30, max: 60 },
          },
        });
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.onended = () => {
            updateActiveWebcamStream(null);
          };
        }
        updateActiveWebcamStream(stream);
        return stream;
      } catch {
        showToast('Could not access camera', 'error');
      }
    }
  }, [activeWebcamStream, handleOpenMobilePairModal, showToast, updateActiveWebcamStream]);

  const handleEnableMicPreview = useCallback(
    async (enable?: boolean, _isSilentAutoCheck = false) => {
      const shouldEnable =
        enable !== undefined ? enable : !activeMicStream || !audioSettings.includeMic;
      if (!shouldEnable) {
        if (activeMicStream) {
          activeMicStream.getTracks().forEach((t) => {
            try {
              t.enabled = false;
              t.stop();
            } catch (_) {}
          });
          updateActiveMicStream(null);
        }
        setAudioSettings((prev) => ({ ...prev, includeMic: false }));
        return;
      }
      if (recordingState === 'editing') {
        return;
      }

      if (inputSourceRef.current === 'mobile') {
        const session = mobileHostRef.current;
        if (session && session.hasLiveAudio()) {
          const clonedMic = session.getClonedAudioStream();
          if (clonedMic) {
            updateActiveMicStream(clonedMic);
            setAudioSettings((prev) => ({ ...prev, includeMic: true }));
            setIsMicBlocked(false);
            return clonedMic;
          }
        }
        handleOpenMobilePairModal();
        return;
      }

      try {
        const micConstraints: MediaTrackConstraints = {
          echoCancellation: audioSettings.echoCancellation,
          noiseSuppression: audioSettings.noiseSuppression,
          autoGainControl: audioSettings.autoGainControl,
        };
        if (audioSettings.micDeviceId) {
          micConstraints.deviceId = { exact: audioSettings.micDeviceId };
        }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints });
        const audioTrack = stream.getAudioTracks()[0];
        if (audioTrack) {
          audioTrack.onended = () => {
            updateActiveMicStream(null);
            setAudioSettings((prev) => ({ ...prev, includeMic: false }));
          };
        }
        updateActiveMicStream(stream);
        setAudioSettings((prev) => ({ ...prev, includeMic: true }));
        setIsMicBlocked(false);
        return stream;
      } catch {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
          const audioTrack = stream.getAudioTracks()[0];
          if (audioTrack) {
            audioTrack.onended = () => {
              updateActiveMicStream(null);
              setAudioSettings((prev) => ({ ...prev, includeMic: false }));
            };
          }
          updateActiveMicStream(stream);
          setAudioSettings((prev) => ({ ...prev, includeMic: true }));
          setIsMicBlocked(false);
          return stream;
        } catch {
          // Microphone is disabled or denied by the browser
          setIsMicBlocked(true);
        }
      }
    },
    [activeMicStream, audioSettings, handleOpenMobilePairModal, recordingState, updateActiveMicStream]
  );

  const handleSelectInputSource = useCallback(
    async (nextSource: InputSourceMode) => {
      if (nextSource === 'mobile') {
        const session = mobileHostRef.current;
        if (
          session &&
          mobileStatus === 'connected' &&
          (session.hasLiveVideo() || session.hasLiveAudio())
        ) {
          inputSourceRef.current = 'mobile';
          setInputSource('mobile');
          applyMobileStreamsToStudio(session, mobileDeviceInfo);
        } else {
          handleOpenMobilePairModal();
        }
        return;
      }

      // Switching back to System Camera & Audio (keeps phone paired in standby)
      inputSourceRef.current = 'system';
      setInputSource('system');
      stopWebcamAndMicLocalTracks();
      setPipConfig((prev) => {
        const next = { ...prev, mirror: true };
        recorderEngineRef.current?.updatePipConfig(next);
        return next;
      });

      const currentMode = modeRef.current;
      if (currentMode === 'screen_cam' || currentMode === 'cam_only') {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: {
              width: { ideal: 1280, max: 1920 },
              height: { ideal: 720, max: 1080 },
              frameRate: { ideal: 30, max: 60 },
              facingMode: 'user',
            },
          });
          const videoTrack = stream.getVideoTracks()[0];
          if (videoTrack) {
            videoTrack.onended = () => updateActiveWebcamStream(null);
          }
          updateActiveWebcamStream(stream);
        } catch {
          showToast('Could not access system camera', 'error');
        }
      }

      if (audioSettingsRef.current.includeMic || currentMode === 'audio_only') {
        try {
          const micConstraints: MediaTrackConstraints = {
            echoCancellation: audioSettingsRef.current.echoCancellation,
            noiseSuppression: audioSettingsRef.current.noiseSuppression,
            autoGainControl: audioSettingsRef.current.autoGainControl,
          };
          if (audioSettingsRef.current.micDeviceId) {
            micConstraints.deviceId = { exact: audioSettingsRef.current.micDeviceId };
          }
          const micStream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints });
          const audioTrack = micStream.getAudioTracks()[0];
          if (audioTrack) {
            audioTrack.onended = () => {
              updateActiveMicStream(null);
              setAudioSettings((prev) => ({ ...prev, includeMic: false }));
            };
          }
          updateActiveMicStream(micStream);
          setAudioSettings((prev) => ({ ...prev, includeMic: true }));
          setIsMicBlocked(false);
        } catch {
          setIsMicBlocked(true);
        }
      }
    },
    [
      applyMobileStreamsToStudio,
      handleOpenMobilePairModal,
      mobileDeviceInfo,
      mobileStatus,
      recordingState,
      showToast,
      stopWebcamAndMicLocalTracks,
      updateActiveMicStream,
      updateActiveWebcamStream,
    ]
  );

  const handleSelectRecordingSetup = useCallback(
    (selectedMode: RecordingMode, suggestedLayout?: CompositionLayout) => {
      setMode(selectedMode);
      setCompositionLayout((currentLayout) => {
        if (selectedMode === 'screen') return 'screen';
        if (selectedMode === 'cam_only') return 'cam-only';
        if (selectedMode === 'audio_only') return 'screen';
        if (['overlay', 'corner-cam', 'framed', 'spaced-far', 'split'].includes(currentLayout)) {
          return currentLayout;
        }
        return suggestedLayout || 'overlay';
      });

      // Configure default audio settings for selected mode
      if (selectedMode === 'audio_only') {
        setAudioSettings((prev) => ({ ...prev, includeMic: true, includeSystemAudio: false }));
      } else if (selectedMode === 'cam_only') {
        setAudioSettings((prev) => ({ ...prev, includeMic: true }));
      }

      setHasSelectedInitialMode(true);
    },
    []
  );

  const handleSwitchMode = useCallback(
    async (targetMode: RecordingMode, suggestedLayout?: CompositionLayout) => {
      if (recordingState === 'recording' || recordingState === 'paused') return;
      handleSelectRecordingSetup(targetMode, suggestedLayout);

      if (targetMode === 'screen') {
        // Revoke camera hardware access
        if (activeWebcamStream) {
          activeWebcamStream.getTracks().forEach((t) => t.stop());
          updateActiveWebcamStream(null);
        }

        // Trigger Screen access automatically if not active
        const isScreenLive =
          activeScreenStream &&
          activeScreenStream.getVideoTracks().some((t) => t.readyState === 'live');
        if (!isScreenLive) {
          await handleShareScreenPreview();
        }

        // Trigger Microphone access automatically if not active
        const isMicLive =
          activeMicStream &&
          activeMicStream.getAudioTracks().some((t) => t.readyState === 'live');
        if (!isMicLive) {
          await handleEnableMicPreview(true);
        }
      } else if (targetMode === 'screen_cam') {
        // Trigger Screen access automatically if not active
        const isScreenLive =
          activeScreenStream &&
          activeScreenStream.getVideoTracks().some((t) => t.readyState === 'live');
        if (!isScreenLive) {
          await handleShareScreenPreview();
        }

        // Trigger Camera access automatically if not active
        const isCamLive =
          activeWebcamStream &&
          activeWebcamStream.getVideoTracks().some((t) => t.readyState === 'live');
        if (!isCamLive) {
          await handleToggleCameraPreview(true);
        }

        // Trigger Microphone access automatically if not active
        const isMicLive =
          activeMicStream &&
          activeMicStream.getAudioTracks().some((t) => t.readyState === 'live');
        if (!isMicLive) {
          await handleEnableMicPreview(true);
        }
      } else if (targetMode === 'cam_only') {
        // Revoke Screen access
        if (activeScreenStream) {
          activeScreenStream.getTracks().forEach((t) => t.stop());
          updateActiveScreenStream(null);
        }

        // Trigger Camera access automatically if not active
        const isCamLive =
          activeWebcamStream &&
          activeWebcamStream.getVideoTracks().some((t) => t.readyState === 'live');
        if (!isCamLive) {
          await handleToggleCameraPreview(true);
        }

        // Trigger Microphone access automatically if not active
        const isMicLive =
          activeMicStream &&
          activeMicStream.getAudioTracks().some((t) => t.readyState === 'live');
        if (!isMicLive) {
          await handleEnableMicPreview(true);
        }
      } else if (targetMode === 'audio_only') {
        // Revoke Camera and Screen access
        if (activeWebcamStream) {
          activeWebcamStream.getTracks().forEach((t) => t.stop());
          updateActiveWebcamStream(null);
        }
        if (activeScreenStream) {
          activeScreenStream.getTracks().forEach((t) => t.stop());
          updateActiveScreenStream(null);
        }

        // Trigger Microphone access automatically if not active
        const isMicLive =
          activeMicStream &&
          activeMicStream.getAudioTracks().some((t) => t.readyState === 'live');
        if (!isMicLive) {
          await handleEnableMicPreview(true);
        }
      }
    },
    [
      recordingState,
      handleSelectRecordingSetup,
      activeWebcamStream,
      activeScreenStream,
      activeMicStream,
      handleShareScreenPreview,
      handleToggleCameraPreview,
      handleEnableMicPreview,
      updateActiveWebcamStream,
      updateActiveScreenStream,
    ]
  );

  const handleStartRecordingSequence = useCallback(async () => {
    if (isStartingRecordingRef.current) {
      console.warn('handleStartRecordingSequence ignored: already starting');
      return;
    }
    if (recordingState === 'recording' || recordingState === 'paused' || recordingState === 'countdown') {
      console.warn('Cannot start recording; current state is:', recordingState);
      return;
    }

    isStartingRecordingRef.current = true;
    try {
      // 1. Always cleanup previous engine and instantiate a fresh one
      if (recorderEngineRef.current) {
        recorderEngineRef.current.cleanupStreams();
        recorderEngineRef.current = null;
      }

      setDurationSeconds(0);
      setBytesRecorded(0);
      setBitrateMbps(0);
      setMicMuted(false);
      setLastRecordingData(null);

      const engine = new RecorderEngine({
        onTimeUpdate: (dur) => {
          const rounded = Math.round(dur);
          setDurationSeconds((prev) => (prev === rounded ? prev : rounded));
        },
        onDataChunk: () => {
          // Intentionally no root App state churn during active recording chunks
        },
        onStateChange: (state) => {
          if (state === 'recording') setRecordingState('recording');
          else if (state === 'paused') setRecordingState('paused');
          else if (state === 'stopped') {
            // Handled in stopRecording promise
          }
        },
        onError: (err) => {
          console.warn('Recorder Engine Error:', err);
          const msg = err.message || 'Screen share was not provided or was cancelled.';
          showToast(msg, 'error');
          updateActiveWebcamStream(null);
          isStartingRecordingRef.current = false;
          // Guard: NEVER reset to idle if user is in review or editing
          setRecordingState((prev) => (prev === 'review' || prev === 'editing' ? prev : 'idle'));
        },
        onBookmarkAdded: () => {
          // bookmark added
        },
      });
      recorderEngineRef.current = engine;

      // 2. Prepare streams using pre-acquired preview streams if available
      const result = await engine.prepareStreams(
        mode,
        audioSettings,
        videoSettings,
        pipConfig,
        {
          screenStream: activeScreenStream,
          webcamStream: activeWebcamStream,
          micStream: activeMicStream,
        },
        compositionLayout,
        background,
        aspectRatio
      );
      if (result && result.webcamStream) {
        updateActiveWebcamStream(result.webcamStream);
      }
      if (result && result.screenStream) {
        updateActiveScreenStream(result.screenStream);
      }
      if (result && result.micStream) {
        updateActiveMicStream(result.micStream);
      }

      // 3. If countdown configured, enter countdown; else start immediately
      if (videoSettings.countdownSeconds > 0) {
        setRecordingState('countdown');
      } else {
        engine.startMediaRecorder();
        setRecordingState('recording');
      }
    } catch (err: unknown) {
      const errObj = err as { message?: string };
      const msg = errObj?.message || 'Screen share was not provided or was cancelled.';
      console.warn('Failed to start recording streams:', msg);
      showToast(msg, 'error');
      stopAllActiveMediaAccess();
      setRecordingState('idle');
    } finally {
      isStartingRecordingRef.current = false;
    }
  }, [
    recordingState,
    mode,
    audioSettings,
    videoSettings,
    pipConfig,
    activeScreenStream,
    activeWebcamStream,
    activeMicStream,
    showToast,
    compositionLayout,
    background,
    aspectRatio,
    updateActiveWebcamStream,
    updateActiveScreenStream,
    updateActiveMicStream,
    stopAllActiveMediaAccess,
  ]);

  const handleSelectLayout = useCallback((newLayout: CompositionLayout, options?: { preservePipPosition?: boolean }) => {
    setCompositionLayout(newLayout);
    if (!options?.preservePipPosition) {
      if (newLayout === 'framed') {
        setPipConfig((prev) => {
          const next: PipConfig = {
            ...prev,
            position: 'bottom-left',
            sizePct: undefined,
            customX: undefined,
            customY: undefined,
            customWidth: undefined,
            customHeight: undefined,
          };
          recorderEngineRef.current?.updatePipConfig(next);
          return next;
        });
      } else if (newLayout === 'bottom-center') {
        setPipConfig((prev) => {
          const next: PipConfig = {
            ...prev,
            enabled: true,
            position: 'bottom-right',
            shape: 'rounded',
            size: 'small',
            sizePct: undefined,
            customX: undefined,
            customY: undefined,
            customWidth: undefined,
            customHeight: undefined,
          };
          recorderEngineRef.current?.updatePipConfig(next);
          return next;
        });
      } else if (newLayout === 'corner-cam') {
        setPipConfig((prev) => {
          const next: PipConfig = {
            ...prev,
            enabled: true,
            position: 'bottom-right',
            shape: 'rounded',
            size: 'medium',
            borderWidth: 2,
            borderColor: 'rgba(255, 255, 255, 0.3)',
            customX: undefined,
            customY: undefined,
            customWidth: undefined,
            customHeight: undefined,
          };
          recorderEngineRef.current?.updatePipConfig(next);
          return next;
        });
      } else if (newLayout === 'overlay') {
        setPipConfig((prev) => {
          const next: PipConfig = {
            ...prev,
            position: 'bottom-right',
            customX: undefined,
            customY: undefined,
            customWidth: undefined,
            customHeight: undefined,
          };
          recorderEngineRef.current?.updatePipConfig(next);
          return next;
        });
      }
    }
    if (recorderEngineRef.current) {
      recorderEngineRef.current.updateLayoutAndBackground(newLayout, background);
    }
  }, [background]);

  const handleUpdateBackground = useCallback((updates: Partial<RecorderBackgroundConfig>) => {
    setBackground((prev) => {
      const next = { ...prev, ...updates };
      if (recorderEngineRef.current) {
        recorderEngineRef.current.updateLayoutAndBackground(compositionLayout, next);
      }
      return next;
    });
  }, [compositionLayout]);

  const handleTogglePause = () => {
    const engine = recorderEngineRef.current;
    if (!engine) return;
    if (recordingState === 'recording') {
      engine.pauseRecording();
      setRecordingState('paused');
    } else if (recordingState === 'paused') {
      engine.resumeRecording();
      setRecordingState('recording');
    }
  };

  const handleToggleMicMute = () => {
    const engine = recorderEngineRef.current;
    if (!engine) return;
    const newMuted = !micMuted;
    setMicMuted(newMuted);
    engine.setMicVolume(newMuted ? 0 : audioSettings.micVolume);
  };

  const handleAddBookmark = () => {
    const engine = recorderEngineRef.current;
    if (engine) {
      engine.addBookmark();
    }
  };

  const handleTakeSnapshotDuringRecording = async () => {
    showToast('Frame snapshot captured!', 'success');
  };

  const handleStopRecording = async () => {
    if (isStoppingRecording) return;
    setIsStoppingRecording(true);

    if (countdownStartTimerRef.current) {
      window.clearTimeout(countdownStartTimerRef.current);
      countdownStartTimerRef.current = null;
    }
    const engine = recorderEngineRef.current;
    if (!engine) {
      stopAllActiveMediaAccess();
      setIsStoppingRecording(false);
      return;
    }

    try {
      // Direct stop without flush delay, ensuring immediate response and instant teardown
      const result = await engine.stopRecording(0);

      // Disarm engine and set ref to null so no trailing errors fire
      if (recorderEngineRef.current) {
        recorderEngineRef.current.cleanupStreams();
        recorderEngineRef.current = null;
      }

      // Immediately revoke all camera, screen, and mic media tracks and device hardware locks
      stopAllActiveMediaAccess();
      setLastRecordingData(result);
      setRecordingState('review');
      saveActiveEditingSession(result);
      try {
        sessionStorage.setItem('fsr_active_state', 'review');
      } catch (_) {}
    } catch (err) {
      console.error('Error stopping recording:', err);
      const msg = err instanceof Error ? err.message : 'Failed to finalize recording.';
      showToast(msg, 'error');
      if (recorderEngineRef.current) {
        recorderEngineRef.current.cleanupStreams();
        recorderEngineRef.current = null;
      }
      stopAllActiveMediaAccess();
      setRecordingState('idle');
    } finally {
      setIsStoppingRecording(false);
    }
  };

  const handleDeleteRecording = () => {
    stopAllActiveMediaAccess();
    setLastRecordingData(null);
    setDurationSeconds(0);
    setBytesRecorded(0);
    setBitrateMbps(0);
    setRecordingState('idle');
    showToast('Recording discarded', 'info');
  };

  const handleRetake = async () => {
    if (recorderEngineRef.current) {
      try {
        await recorderEngineRef.current.stopRecording(0);
      } catch {}
    }
    stopAllActiveMediaAccess();
    setLastRecordingData(null);
    setRecordingState('idle');
    setDurationSeconds(0);
    setBytesRecorded(0);
    setBitrateMbps(0);
    setBitrateMbps(0);

    // Request permissions again for screen, camera & mic preview without auto-starting recording
    try {
      if (mode === 'screen' || mode === 'screen_cam') {
        await handleShareScreenPreview();
      }
      if (mode === 'screen_cam' || mode === 'cam_only') {
        await handleToggleCameraPreview(true);
      }
      if (audioSettingsRef.current.includeMic || mode === 'audio_only') {
        await handleEnableMicPreview(true);
      }
    } catch (e) {
      console.warn('Retake preview stream request:', e);
    }
  };

  const handleSceneCompleteSaveToLibrary = async () => {
    if (!lastRecordingData) return;
    try {
      let thumbnail = '';
      try {
        const thumb = await generateThumbnailFromBlob(lastRecordingData.blob);
        if (thumb) thumbnail = thumb;
      } catch {}

      const rec: SavedRecording = {
        id: 'rec_' + Date.now(),
        title: `Recording ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
        blob: lastRecordingData.blob,
        duration: Math.round(lastRecordingData.duration),
        mimeType: lastRecordingData.mimeType,
        size: lastRecordingData.blob.size,
        thumbnailUrl: thumbnail,
        notes: '',
        tags: [],
        createdAt: Date.now(),
        mode,
        resolution: videoSettings.resolution,
        fps: videoSettings.fps,
        bookmarks: lastRecordingData.bookmarks || [],
        metadata: lastRecordingData.metadata,
        project: lastRecordingData.project,
      };

      await saveRecordingToDB(rec);
      refreshLibraryCount();
      setRecordingState('idle');
      navigateToView('library');
      showToast('Saved to your recording library!', 'success');
    } catch (err) {
      console.error('Failed to save to library:', err);
      showToast('Failed to save recording to library', 'error');
    }
  };

  const handleChangePipPosition = (position: PipPosition) => {
    setPipConfig((prev) => {
      const next = { ...prev, position, customX: undefined, customY: undefined };
      recorderEngineRef.current?.updatePipConfig(next);
      return next;
    });
  };

  // Keyboard Shortcuts Listener
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Don't trigger shortcuts inside text inputs
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) {
        return;
      }

      if (e.altKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        if (recordingState === 'idle') {
          handleStartRecordingSequence();
        } else if ((recordingState === 'recording' || recordingState === 'paused') && !isStoppingRecording) {
          handleStopRecording();
        }
      } else if (e.altKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        if (recordingState === 'recording' || recordingState === 'paused') {
          handleTogglePause();
        }
      } else if (e.altKey && e.key.toLowerCase() === 'm') {
        e.preventDefault();
        if (recordingState === 'recording' || recordingState === 'paused') {
          handleToggleMicMute();
        }
      } else if (e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        if (recordingState === 'recording' || recordingState === 'paused') {
          handleAddBookmark();
        }
      } else if (e.altKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        navigateToView(activeView === 'docs' ? 'studio' : 'docs');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeView, navigateToView, recordingState, audioSettings.micVolume, micMuted]);

  const handleOpenRecordingInStudio = (rec: SavedRecording) => {
    const data = {
      blob: rec.blob,
      duration: rec.duration,
      mimeType: rec.mimeType,
      bookmarks: rec.bookmarks || [],
      metadata: rec.metadata,
      project: rec.project,
    };
    setLastRecordingData(data);
    navigateToView('studio');
    setRecordingState('review');
    saveActiveEditingSession(data);
    try {
      sessionStorage.setItem('fsr_active_state', 'review');
    } catch (_) {}
  };

  const handleGoHome = useCallback(() => {
    if (recorderEngineRef.current) {
      recorderEngineRef.current.cleanupStreams();
      recorderEngineRef.current = null;
    }
    clearActiveEditingSession();
    try {
      sessionStorage.removeItem('fsr_active_state');
    } catch (_) {}
    setLastRecordingData(null);
    updateActiveWebcamStream(null);
    setHasSelectedInitialMode(false);
    navigateToView('studio');
    setRecordingState('idle');
    setDurationSeconds(0);
    setBytesRecorded(0);
    setBitrateMbps(0);
    refreshLibraryCount();
  }, [navigateToView, refreshLibraryCount, updateActiveWebcamStream]);

  if (mobilePairParam.isMobile) {
    return <MobileCompanionView initialRoomCode={mobilePairParam.code} />;
  }

  return (
    <div id="screen-recorder-app" className="min-h-screen bg-[#F8FAFC] dark:bg-[#161A22] text-gray-900 dark:text-zinc-100 flex flex-col font-sans selection:bg-[#D90000] selection:text-white dark:selection:bg-[#D90000] dark:selection:text-white transition-colors duration-200">
      {/* Top Navigation Bar - Unified Master Header */}
      <Navbar
        activeView={activeView}
        recordingsCount={recordingsCount}
        onSelectView={(v) => {
          navigateToView(v);
        }}
        isRecording={recordingState === 'recording' || recordingState === 'paused'}
        recordingState={recordingState}
        durationSeconds={durationSeconds}
        mode={mode}
        onSelectMode={handleSwitchMode}
        onStartRecording={handleStartRecordingSequence}
        onStopRecording={handleStopRecording}
        isStoppingRecording={isStoppingRecording}
        onTogglePause={handleTogglePause}
        onGoHome={handleGoHome}
        onBackToModeSelect={handleGoHome}
        hasSelectedInitialMode={hasSelectedInitialMode}
        onOpenEditorExport={() => {
          window.dispatchEvent(new CustomEvent('open-editor-export-modal'));
        }}
        countdownSeconds={videoSettings.countdownSeconds}
        onCountdownComplete={handleCountdownComplete}
        onCountdownCancel={handleCountdownCancel}
      />

      {/* Main Content Area */}
      <main className="flex-1">
        {activeView === 'library' ? (
          /* VIEW 1: Recordings Library Gallery */
          <RecordingsLibrary
            onOpenStudio={() => {
              navigateToView('studio');
              setRecordingState('idle');
            }}
            onSelectRecordingForEdit={handleOpenRecordingInStudio}
            onRecordingDeleted={refreshLibraryCount}
          />
        ) : activeView === 'services' ? (
          /* VIEW 2: Open Source Services Status & Diagnostics */
          <ServicesStatusPage />
        ) : activeView === 'logbook' ? (
          /* VIEW 3: Live Session Logbook & Inspect Observer */
          <LogbookPage
            onBackToStudio={() => {
              navigateToView('studio');
              setRecordingState('idle');
            }}
          />
        ) : activeView === 'docs' ? (
          /* VIEW 4: Technical Documentation & Architecture Page */
          <TechDocsPage
            onOpenStudio={() => {
              navigateToView('studio');
              setRecordingState('idle');
            }}
          />
        ) : activeView === 'faq' ? (
          /* VIEW 4B: FAQ & Comprehensive Guide Page */
          <FaqPage
            onOpenStudio={() => {
              navigateToView('studio');
              handleSwitchMode('screen_cam', 'overlay');
            }}
            onNavigate={(view) => {
              navigateToView(view);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        ) : activeView === 'updates' ? (
          /* VIEW 4C: Updates Log / Changelog Page */
          <UpdatesPage
            onOpenStudio={() => {
              navigateToView('studio');
              handleSwitchMode('screen_cam', 'overlay');
            }}
            onNavigate={(view) => {
              navigateToView(view);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        ) : activeView.startsWith('compare-') ? (
          /* VIEW 4D: Competitor Comparison Pages */
          <ComparePage
            competitor={activeView.replace('compare-', '') as 'screen-studio' | 'camtasia' | 'loom' | 'cap' | 'obs'}
            onOpenStudio={() => {
              navigateToView('studio');
              handleSwitchMode('screen_cam', 'overlay');
            }}
            onNavigate={(view) => {
              navigateToView(view);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        ) : activeView === 'privacy' ? (
          /* VIEW 5: Privacy Policy Page */
          <PrivacyPolicyPage
            onOpenStudio={() => {
              navigateToView('studio');
              setRecordingState('idle');
            }}
            onNavigate={(view) => {
              navigateToView(view);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        ) : activeView === 'about' ? (
          /* VIEW 6: About Us Page */
          <AboutUsPage
            onOpenStudio={() => {
              navigateToView('studio');
              setRecordingState('idle');
            }}
            onNavigate={(view) => {
              navigateToView(view);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        ) : activeView === 'terms' ? (
          /* VIEW 7: Terms & Conditions Page */
          <TermsConditionsPage
            onOpenStudio={() => {
              navigateToView('studio');
              setRecordingState('idle');
            }}
            onNavigate={(view) => {
              navigateToView(view);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        ) : activeView === 'contact' ? (
          /* VIEW 8: Contact Us Page */
          <ContactUsPage
            onOpenStudio={() => {
              navigateToView('studio');
              setRecordingState('idle');
            }}
            onNavigate={(view) => {
              navigateToView(view);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        ) : activeView === '404' ? (
          /* VIEW 9: 404 Not Found Page */
          <NotFoundPage
            onOpenStudio={() => {
              navigateToView('studio');
              setRecordingState('idle');
            }}
            onNavigate={(view) => {
              navigateToView(view);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        ) : activeView === '500' ? (
          /* VIEW 10: 500 Server / Application Error Page */
          <ServerErrorPage
            onOpenStudio={() => {
              navigateToView('studio');
              setRecordingState('idle');
            }}
            onNavigate={(view) => {
              navigateToView(view);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        ) : recordingState === 'review' && lastRecordingData ? (
          /* VIEW 5: In-Screen Recording Review with Download, Edit, Retake, Delete options */
          <RecordingReviewScreen
            key={`review-screen-${lastRecordingData.blob.size}-${lastRecordingData.duration}`}
            videoBlob={lastRecordingData.blob}
            duration={lastRecordingData.duration}
            mimeType={lastRecordingData.mimeType}
            bookmarks={lastRecordingData.bookmarks}
            metadata={lastRecordingData.metadata}
            layout={compositionLayout}
            onSelectLayout={handleSelectLayout}
            background={background}
            onUpdateBackground={handleUpdateBackground}
            onDownload={() => showToast('Downloading video file...', 'success')}
            onEdit={() => {
              setRecordingState('editing');
              try {
                sessionStorage.setItem('fsr_active_state', 'editing');
              } catch (_) {}
            }}
            onRetake={handleRetake}
            onSaveToLibrary={handleSceneCompleteSaveToLibrary}
          />
        ) : recordingState === 'editing' && lastRecordingData ? (
          /* VIEW 6: Screen Studio Non-Destructive Video Editor */
          <VideoEditor
            key={`video-editor-${lastRecordingData.blob.size}-${lastRecordingData.duration}`}
            videoBlob={lastRecordingData.blob}
            screenBlob={lastRecordingData.screenBlob}
            camBlob={lastRecordingData.camBlob}
            duration={lastRecordingData.duration}
            mimeType={lastRecordingData.mimeType}
            bookmarks={lastRecordingData.bookmarks}
            metadata={lastRecordingData.metadata}
            initialProject={lastRecordingData.project}
            layout={compositionLayout}
            background={background}
            pipConfig={pipConfig}
            onRecordAnother={() => {
              if (recorderEngineRef.current) {
                recorderEngineRef.current.cleanupStreams();
                recorderEngineRef.current = null;
              }
              clearActiveEditingSession();
              try {
                sessionStorage.removeItem('fsr_active_state');
              } catch (_) {}
              setLastRecordingData(null);
              updateActiveWebcamStream(null);
              setDurationSeconds(0);
              setBytesRecorded(0);
              setBitrateMbps(0);
              setRecordingState('idle');
              navigateToView('studio');
              refreshLibraryCount();
              if (inputSourceRef.current === 'mobile' && mobileHostRef.current) {
                applyMobileStreamsToStudio(mobileHostRef.current, mobileDeviceInfo);
              }
            }}
            onSavedToLibrary={() => {
              if (recorderEngineRef.current) {
                recorderEngineRef.current.cleanupStreams();
                recorderEngineRef.current = null;
              }
              clearActiveEditingSession();
              try {
                sessionStorage.removeItem('fsr_active_state');
              } catch (_) {}
              refreshLibraryCount();
              updateActiveWebcamStream(null);
              navigateToView('library');
              setRecordingState('idle');
            }}
          />
        ) : !hasSelectedInitialMode && recordingState === 'idle' ? (
          /* STEP 1: Interactive Mode / Setup Selector Flow */
          <ModeSelectionScreen
            onSelectSetup={(selectedMode, suggestedLayout) => {
              handleSwitchMode(selectedMode, suggestedLayout);
            }}
            currentMode={mode}
            onSelectView={(selectedView) => {
              navigateToView(selectedView);
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          />
        ) : (
          /* STEP 2: Main Studio Recorder Dashboard with live toggles */
          <RecorderDashboard
            mode={mode}
            onSelectMode={(targetMode) => handleSwitchMode(targetMode)}
            pipConfig={pipConfig}
            onUpdatePipConfig={(updates) => {
              setPipConfig((prev) => {
                const shouldResetCustomDimensions =
                  (updates.shape !== undefined || updates.size !== undefined) &&
                  updates.customWidth === undefined &&
                  updates.customHeight === undefined;
                const next: PipConfig = {
                  ...prev,
                  ...updates,
                  ...(shouldResetCustomDimensions
                    ? { customWidth: undefined, customHeight: undefined }
                    : {}),
                };
                recorderEngineRef.current?.updatePipConfig(next);
                return next;
              });
            }}
            audioSettings={audioSettings}
            onUpdateAudioSettings={(updates) => setAudioSettings((prev) => ({ ...prev, ...updates }))}
            videoSettings={videoSettings}
            onUpdateVideoSettings={(updates) => setVideoSettings((prev) => ({ ...prev, ...updates }))}
            onStartRecording={handleStartRecordingSequence}
            onStopRecording={handleStopRecording}
            onTogglePause={handleTogglePause}
            onRetake={handleRetake}
            onAddBookmark={handleAddBookmark}
            onOpenSettings={() => setIsSettingsOpen(true)}
            onOpenDocs={() => navigateToView('docs')}
            onBackToModeSelect={() => setHasSelectedInitialMode(false)}
            recordingState={recordingState}
            durationSeconds={durationSeconds}
            webcamStream={activeWebcamStream}
            screenStream={activeScreenStream}
            micStream={activeMicStream}
            onShareScreen={handleShareScreenPreview}
            onStopSharingScreen={handleStopSharingScreen}
            onToggleCamera={handleToggleCameraPreview}
            isMicBlocked={isMicBlocked}
            onEnableMic={handleEnableMicPreview}
            onToggleMic={handleEnableMicPreview}
            layout={compositionLayout}
            onSelectLayout={handleSelectLayout}
            aspectRatio={aspectRatio}
            onSelectAspectRatio={setAspectRatio}
            background={background}
            onUpdateBackground={handleUpdateBackground}
            smartConfig={smartConfig}
            onUpdateSmartConfig={(updates) => setSmartConfig((prev) => ({ ...prev, ...updates }))}
            prompter={prompter}
            onUpdatePrompter={(updates) => setPrompter((prev) => ({ ...prev, ...updates }))}
            inputSource={inputSource}
            onSelectInputSource={handleSelectInputSource}
            mobileStatus={mobileStatus}
            mobileDeviceInfo={mobileDeviceInfo}
            onOpenMobilePairModal={handleOpenMobilePairModal}
            onFlipMobileCamera={handleFlipMobileCamera}
          />
        )}
      </main>

      {/* Footer is only displayed on the main home page */}
      {activeView === 'studio' && recordingState !== 'editing' && (
        <AppFooter
          activeView={activeView}
          isRecording={recordingState === 'recording' || recordingState === 'paused'}
          onNavigate={(view) => {
            navigateToView(view);
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
        />
      )}

      {/* Mobile QR Pairing Modal */}
      <MobileConnectModal
        isOpen={isMobileModalOpen}
        onClose={() => setIsMobileModalOpen(false)}
        roomCode={mobileRoomCode}
        status={mobileStatus}
        errorMessage={mobileError}
        deviceInfo={mobileDeviceInfo}
        onRegenerateCode={() => {
          const session = ensureMobileHostSession();
          const newCode = session.regenerateCode();
          setMobileRoomCode(newCode);
        }}
        onRetryConnection={() => {
          if (mobileHostRef.current) {
            mobileHostRef.current.destroy();
            mobileHostRef.current = null;
          }
          ensureMobileHostSession();
        }}
        onFlipCamera={handleFlipMobileCamera}
        onDisconnectPhone={handleDisconnectPhone}
      />

      {/* Settings Modal */}
      {isSettingsOpen && (
        <SettingsModal
          videoSettings={videoSettings}
          audioSettings={audioSettings}
          onUpdateVideoSettings={(updates) => setVideoSettings((prev) => ({ ...prev, ...updates }))}
          onUpdateAudioSettings={(updates) => setAudioSettings((prev) => ({ ...prev, ...updates }))}
          onClose={() => setIsSettingsOpen(false)}
        />
      )}

      {/* Floating In-App Toast Notification */}
      {toast && (
        <div
          id="app-toast-notification"
          className={`fixed top-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-3 rounded-2xl shadow-xl border backdrop-blur-md max-w-md w-full mx-4 animate-in slide-in-from-top-4 fade-in duration-200 transition-all select-none ${
            toast.type === 'error'
              ? 'bg-red-50/95 dark:bg-[#232936]/95 border-red-200 dark:border-red-900/80 text-red-950 dark:text-red-300'
              : toast.type === 'success'
              ? 'bg-emerald-50/95 dark:bg-[#232936]/95 border-emerald-200 dark:border-emerald-900/80 text-emerald-950 dark:text-emerald-300'
              : 'bg-slate-50/95 dark:bg-[#232936]/95 border-slate-200 dark:border-white/15 text-slate-900 dark:text-zinc-100'
          }`}
        >
          <div
            className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
              toast.type === 'error'
                ? 'bg-red-500 text-white'
                : toast.type === 'success'
                ? 'bg-emerald-500 text-white'
                : 'bg-blue-500 text-white'
            }`}
          >
            {toast.type === 'error' ? (
              <AlertCircleIcon className="w-4 h-4" />
            ) : toast.type === 'success' ? (
              <Tick01Icon className="w-4 h-4" />
            ) : (
              <InformationCircleIcon className="w-4 h-4" />
            )}
          </div>

          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold leading-snug">
              {toast.message}
            </p>
          </div>

          <button
            onClick={() => setToast(null)}
            className="p-1 text-gray-400 hover:text-gray-700 dark:text-zinc-500 dark:hover:text-zinc-200 rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <Cancel01Icon className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
