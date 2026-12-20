import React, { useState, useEffect, useRef, useCallback } from 'react';
import Peer, { DataConnection, MediaConnection } from 'peerjs';
import {
  Camera01Icon,
  CameraOff01Icon,
  Mic01Icon,
  MicOff01Icon,
  SmartPhone01Icon,
  Wifi01Icon,
  AlertCircleIcon,
  Cancel01Icon,
} from 'hugeicons-react';
import {
  acquireMobileMedia,
  BridgeControlMessage,
  createPhonePeer,
  detectMobileDeviceName,
  getHostPeerId,
} from '../../services/mobileBridge';

interface MobileCompanionViewProps {
  initialRoomCode?: string;
}

type CompanionStage =
  | 'enter_code'
  | 'ready_to_pair'
  | 'acquiring_media'
  | 'connecting'
  | 'connected'
  | 'disconnected'
  | 'error';

export const MobileCompanionView: React.FC<MobileCompanionViewProps> = ({
  initialRoomCode = '',
}) => {
  const [roomCode, setRoomCode] = useState(initialRoomCode.toUpperCase());
  const [stage, setStage] = useState<CompanionStage>(
    initialRoomCode ? 'acquiring_media' : 'enter_code'
  );
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [micMuted, setMicMuted] = useState<boolean>(false);
  const [camMuted, setCamMuted] = useState<boolean>(false);
  const [resolutionText, setResolutionText] = useState<string>('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerRef = useRef<Peer | null>(null);
  const callRef = useRef<MediaConnection | null>(null);
  const dataConnRef = useRef<DataConnection | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const connectTimeoutRef = useRef<number | null>(null);
  const micMutedRef = useRef<boolean>(false);
  const camMutedRef = useRef<boolean>(false);
  const stageRef = useRef<CompanionStage>(stage);
  stageRef.current = stage;
  const isMountedRef = useRef<boolean>(true);

  const clearConnectTimeout = useCallback(() => {
    if (connectTimeoutRef.current !== null) {
      window.clearTimeout(connectTimeoutRef.current);
      connectTimeoutRef.current = null;
    }
  }, []);

  const releaseWakeLock = useCallback(() => {
    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  }, []);

  const requestWakeLock = useCallback(async () => {
    try {
      if ('wakeLock' in navigator && navigator.wakeLock) {
        wakeLockRef.current = await navigator.wakeLock.request('screen');
      }
    } catch {
      // Wake Lock optional on unsupported mobile browsers
    }
  }, []);

  const stopLocalMedia = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        try {
          track.enabled = false;
          track.stop();
        } catch (_) {}
      });
      localStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const teardownConnection = useCallback(
    (notifyHost = true) => {
      clearConnectTimeout();
      if (notifyHost && dataConnRef.current && dataConnRef.current.open) {
        try {
          dataConnRef.current.send({ type: 'bye' } satisfies BridgeControlMessage);
        } catch (_) {}
      }
      if (callRef.current) {
        try {
          callRef.current.close();
        } catch (_) {}
        callRef.current = null;
      }
      if (dataConnRef.current) {
        try {
          dataConnRef.current.close();
        } catch (_) {}
        dataConnRef.current = null;
      }
      if (peerRef.current) {
        try {
          peerRef.current.destroy();
        } catch (_) {}
        peerRef.current = null;
      }
      releaseWakeLock();
      stopLocalMedia();
    },
    [clearConnectTimeout, releaseWakeLock, stopLocalMedia]
  );

  const sendStatusToHost = useCallback(() => {
    const conn = dataConnRef.current;
    if (!conn || !conn.open) return;
    const stream = localStreamRef.current;
    const vTrack = stream?.getVideoTracks()[0];
    const aTrack = stream?.getAudioTracks()[0];
    const settings = vTrack?.getSettings();

    try {
      conn.send({
        type: 'status',
        facing: 'user',
        hasVideo: !!vTrack,
        hasAudio: !!aTrack,
        videoResolution:
          settings?.width && settings?.height
            ? { width: settings.width, height: settings.height }
            : undefined,
        micMuted: micMutedRef.current,
        camMuted: camMutedRef.current,
      } satisfies BridgeControlMessage);
    } catch (_) {}
  }, []);

  const toggleMic = useCallback(
    (forceMuted?: boolean) => {
      const nextMuted = forceMuted !== undefined ? forceMuted : !micMutedRef.current;
      micMutedRef.current = nextMuted;
      setMicMuted(nextMuted);
      if (localStreamRef.current) {
        localStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = !nextMuted;
        });
      }
      sendStatusToHost();
    },
    [sendStatusToHost]
  );

  const toggleCam = useCallback(
    (forceMuted?: boolean) => {
      const nextMuted = forceMuted !== undefined ? forceMuted : !camMutedRef.current;
      camMutedRef.current = nextMuted;
      setCamMuted(nextMuted);
      if (localStreamRef.current) {
        localStreamRef.current.getVideoTracks().forEach((t) => {
          t.enabled = !nextMuted;
        });
      }
      sendStatusToHost();
    },
    [sendStatusToHost]
  );

  const startPairing = useCallback(
    async (targetCode: string) => {
      const cleanCode = targetCode.trim().toUpperCase();
      if (!cleanCode) return;

      teardownConnection(false);
      setErrorMessage('');
      setStage('acquiring_media');

      let stream: MediaStream;
      try {
        stream = await acquireMobileMedia('user');
      } catch (err: unknown) {
        const errName = err instanceof Error ? err.name : '';
        const host = typeof window !== 'undefined' ? window.location.hostname : 'this site';
        let msg = 'Could not access your phone camera or microphone.';

        if (errName === 'UnsupportedBrowserError') {
          msg =
            'Camera access is unavailable in this in-app browser. Open this link in Chrome or Safari instead.';
        } else if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          let isPermanentlyBlocked = false;
          try {
            if (navigator.permissions?.query) {
              const camPerm = await navigator.permissions.query({
                name: 'camera' as PermissionName,
              });
              if (camPerm.state === 'denied') {
                isPermanentlyBlocked = true;
              }
            }
          } catch {
            // Safari does not support camera in permissions.query
          }

          msg = isPermanentlyBlocked
            ? `Camera permission is blocked for ${host}. Tap the lock/settings icon in your address bar â†’ Permissions â†’ Allow Camera & Mic, then reload.`
            : `Camera permission was denied for ${host}. Tap Allow when prompted, or enable Camera & Mic in your browser's site settings for ${host}.`;
        } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
          msg =
            'Your phone camera is currently in use by another app (like a QR scanner). Close it and tap Retry.';
        } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
          msg = 'No camera was detected on this device.';
        }

        setErrorMessage(msg);
        setStage('ready_to_pair');
        return;
      }

      if (!isMountedRef.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }

      localStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }

      const vTrack = stream.getVideoTracks()[0];
      const aTrack = stream.getAudioTracks()[0];
      const vSettings = vTrack?.getSettings();
      if (vSettings?.width && vSettings?.height) {
        setResolutionText(`${vSettings.width}Ã—${vSettings.height}`);
      }

      setStage('connecting');
      requestWakeLock();

      const peer = createPhonePeer();
      peerRef.current = peer;
      const hostId = getHostPeerId(cleanCode);

      clearConnectTimeout();
      connectTimeoutRef.current = window.setTimeout(() => {
        connectTimeoutRef.current = null;
        if (isMountedRef.current && peerRef.current === peer && stageRef.current === 'connecting') {
          teardownConnection(false);
          setErrorMessage(
            'Timed out connecting to Desktop studio. Check that the QR modal is open and your network allows peer-to-peer WebRTC.'
          );
          setStage('error');
        }
      }, 15000);

      const markConnected = () => {
        if (!isMountedRef.current || peerRef.current !== peer) return;
        clearConnectTimeout();
        setStage('connected');
      };

      peer.on('open', () => {
        if (!isMountedRef.current || peerRef.current !== peer) return;

        // 1. Open DataChannel for handshake & remote mute control
        const conn = peer.connect(hostId, { reliable: true });
        dataConnRef.current = conn;

        conn.on('open', () => {
          if (!isMountedRef.current || dataConnRef.current !== conn) return;
          const helloMsg: BridgeControlMessage = {
            type: 'hello',
            deviceName: detectMobileDeviceName(),
            facing: 'user',
            hasVideo: !!vTrack,
            hasAudio: !!aTrack,
            videoResolution:
              vSettings?.width && vSettings?.height
                ? { width: vSettings.width, height: vSettings.height }
                : undefined,
            micMuted: micMutedRef.current,
            camMuted: camMutedRef.current,
          };
          conn.send(helloMsg);
        });

        conn.on('data', (raw) => {
          const msg = raw as BridgeControlMessage;
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'stream-ready') {
            markConnected();
          } else if (msg.type === 'toggle-mic') {
            toggleMic(msg.muted);
          } else if (msg.type === 'toggle-cam') {
            toggleCam(msg.muted);
          } else if (msg.type === 'bye') {
            teardownConnection(false);
            setStage('disconnected');
          }
        });

        conn.on('close', () => {
          if (isMountedRef.current && dataConnRef.current === conn && stageRef.current === 'connected') {
            teardownConnection(false);
            setStage('disconnected');
          }
        });

        conn.on('error', () => {
          if (isMountedRef.current && dataConnRef.current === conn && stageRef.current === 'connected') {
            teardownConnection(false);
            setErrorMessage('Connection to desktop studio was interrupted.');
            setStage('error');
          }
        });

        // 2. Call Desktop Studio with live camera + microphone MediaStream
        const call = peer.call(hostId, stream);
        callRef.current = call;

        // Wait for ICE connection establishment
        const pc = call.peerConnection;
        if (pc) {
          const checkConnected = () => {
            if (!isMountedRef.current || callRef.current !== call) return;
            if (
              pc.iceConnectionState === 'connected' ||
              pc.iceConnectionState === 'completed' ||
              pc.connectionState === 'connected'
            ) {
              markConnected();
            } else if (
              pc.iceConnectionState === 'failed' ||
              pc.iceConnectionState === 'closed' ||
              pc.connectionState === 'failed'
            ) {
              clearConnectTimeout();
              setErrorMessage('Could not reach Desktop studio. Ensure both devices are online.');
              setStage('error');
            }
          };
          pc.addEventListener('iceconnectionstatechange', checkConnected);
          pc.addEventListener('connectionstatechange', checkConnected);
        }

        call.on('close', () => {
          if (isMountedRef.current && callRef.current === call) {
            teardownConnection(false);
            setStage('disconnected');
          }
        });

        call.on('error', (err) => {
          if (isMountedRef.current && callRef.current === call) {
            clearConnectTimeout();
            setErrorMessage(err?.message || 'Media call failed');
            setStage('error');
          }
        });
      });

      peer.on('error', (err: Error & { type?: string }) => {
        if (!isMountedRef.current || peerRef.current !== peer) return;

        // Once P2P media is active, a transient signaling server drop does not interrupt the stream
        const isTransientSignalingError =
          err?.type === 'network' ||
          err?.type === 'disconnected' ||
          err?.type === 'socket-error' ||
          err?.type === 'socket-closed' ||
          err?.type === 'server-error';

        if (isTransientSignalingError && stageRef.current === 'connected') {
          return;
        }

        clearConnectTimeout();
        const msg =
          err?.type === 'peer-unavailable'
            ? `Studio code "${cleanCode}" was not found. Make sure the QR modal is open on your computer.`
            : err?.message || 'Connection to studio failed';
        setErrorMessage(msg);
        setStage('error');
      });
    },
    [clearConnectTimeout, requestWakeLock, teardownConnection, toggleCam, toggleMic]
  );

  // Auto-start when opened via QR code (?pair=XXXXXX)
  useEffect(() => {
    isMountedRef.current = true;
    if (initialRoomCode) {
      startPairing(initialRoomCode);
    }

    const handlePageHide = () => teardownConnection(true);
    const handleVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        (stageRef.current === 'connected' || stageRef.current === 'connecting')
      ) {
        requestWakeLock();
      }
    };
    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      isMountedRef.current = false;
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      teardownConnection(true);
    };
  }, []);

  // Re-attach local stream to <video> whenever videoRef mounts
  useEffect(() => {
    if (videoRef.current && localStreamRef.current && videoRef.current.srcObject !== localStreamRef.current) {
      videoRef.current.srcObject = localStreamRef.current;
      videoRef.current.play().catch(() => {});
    }
  }, [stage]);

  return (
    <div className="relative w-full h-[100dvh] bg-[#07090c] text-white flex flex-col justify-between overflow-hidden select-none">
      {/* Background Live Viewfinder (Front Lens Camera) */}
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className={`absolute inset-0 w-full h-full object-cover scale-x-[-1] transition-opacity duration-300 ${
          camMuted ? 'opacity-10' : 'opacity-100'
        }`}
      />

      {/* Subtle top & bottom gradient scrims for crisp legibility */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/80 via-black/40 to-transparent z-10" />
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/90 via-black/55 to-transparent z-10" />

      {/* Top Header */}
      <header className="relative z-20 flex items-center justify-between px-4 pt-4 pb-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-black border border-white/15 flex items-center justify-center shadow-sm">
            <div className="w-3.5 h-3.5 rounded-full bg-gradient-to-tr from-[#5B8F0F] to-[#FFEA93] flex items-center justify-center">
              <div className="w-1.5 h-1.5 rounded-full bg-[#D90000]" />
            </div>
          </div>
          <div>
            <span className="text-sm font-bold tracking-tight block leading-none">
              FSR Studio Mobile
            </span>
            <span className="text-[11px] text-zinc-400 font-mono">
              {roomCode ? `Code ${roomCode}` : 'Wireless Camera'}
              {resolutionText ? ` Â· ${resolutionText}` : ''}
            </span>
          </div>
        </div>

        {/* Live Status Pill */}
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-full bg-black/60 backdrop-blur-md border border-white/15 text-xs font-semibold">
          <span
            className={`w-2 h-2 rounded-full ${
              stage === 'connected'
                ? 'bg-emerald-400 animate-pulse'
                : stage === 'connecting' || stage === 'acquiring_media'
                ? 'bg-amber-400 animate-pulse'
                : stage === 'error' || stage === 'disconnected'
                ? 'bg-rose-500'
                : 'bg-zinc-400'
            }`}
          />
          <span>
            {stage === 'connected'
              ? 'Live to Desktop'
              : stage === 'connecting'
              ? 'Connecting...'
              : stage === 'acquiring_media'
              ? 'Starting Cam...'
              : stage === 'disconnected'
              ? 'Disconnected'
              : stage === 'error'
              ? 'Error'
              : 'Standby'}
          </span>
        </div>
      </header>

      {/* Center Overlay States (Code Entry / Permission Prompt / Error / Dim Mode) */}
      <main className="relative z-20 flex-1 flex items-center justify-center px-5">
        {stage === 'enter_code' && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              startPairing(roomCode);
            }}
            className="w-full max-w-sm p-6 rounded-3xl bg-zinc-900/90 backdrop-blur-xl border border-white/15 shadow-2xl space-y-4 text-center"
          >
            <div className="w-12 h-12 rounded-2xl bg-[#5B8F0F]/15 border border-[#5B8F0F]/30 text-[#a2c86b] flex items-center justify-center mx-auto">
              <SmartPhone01Icon className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold">Connect to Desktop Studio</h1>
              <p className="text-xs text-zinc-400 mt-1">
                Enter the 6-character pairing code shown on your computer screen.
              </p>
            </div>
            <input
              type="text"
              value={roomCode}
              onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
              maxLength={8}
              placeholder="e.g. K7M3P9"
              className="w-full px-4 py-3 rounded-2xl bg-black/60 border border-white/15 text-center font-mono text-xl font-bold tracking-[0.25em] uppercase text-white placeholder:text-zinc-600 focus:outline-none focus:border-[#5B8F0F]"
            />
            <button
              type="submit"
              disabled={roomCode.trim().length < 4}
              className="w-full py-3.5 rounded-2xl bg-[#5B8F0F] hover:bg-[#7da248] disabled:opacity-40 text-white font-bold text-sm transition-colors cursor-pointer"
            >
              Start Camera & Connect
            </button>
          </form>
        )}

        {stage === 'acquiring_media' && (
          <div className="w-full max-w-sm p-6 rounded-3xl bg-zinc-900/90 backdrop-blur-xl border border-white/15 shadow-2xl space-y-3 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#5B8F0F]/15 border border-[#5B8F0F]/30 text-[#a2c86b] flex items-center justify-center mx-auto">
              <Camera01Icon className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <h1 className="text-lg font-bold">Starting Camera...</h1>
              <p className="text-xs text-zinc-300 mt-1 leading-relaxed">
                Tap Allow if your browser asks for camera and microphone permission.
              </p>
            </div>
          </div>
        )}

        {(stage === 'ready_to_pair' || stage === 'error' || stage === 'disconnected') && (
          <div className="w-full max-w-sm p-6 rounded-3xl bg-zinc-900/90 backdrop-blur-xl border border-white/15 shadow-2xl space-y-4 text-center">
            <div className="w-12 h-12 rounded-2xl bg-white/10 border border-white/15 flex items-center justify-center mx-auto">
              {stage === 'error' ? (
                <AlertCircleIcon className="w-6 h-6 text-rose-400" />
              ) : (
                <Wifi01Icon className="w-6 h-6 text-[#a2c86b]" />
              )}
            </div>
            <div>
              <h1 className="text-lg font-bold">
                {stage === 'disconnected'
                  ? 'Session Ended'
                  : stage === 'error'
                  ? 'Connection Issue'
                  : 'Allow Camera & Mic'}
              </h1>
              <p className="text-xs text-zinc-300 mt-1 leading-relaxed">
                {errorMessage ||
                  (stage === 'disconnected'
                    ? 'The connection to your desktop studio was closed.'
                    : 'Tap below to stream your phone camera and microphone wirelessly to your computer.')}
              </p>
            </div>
            <div className="flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => startPairing(roomCode)}
                className="w-full py-3.5 rounded-2xl bg-[#5B8F0F] hover:bg-[#7da248] text-white font-bold text-sm transition-colors cursor-pointer"
              >
                {stage === 'disconnected' || stage === 'error'
                  ? 'Reconnect to Studio'
                  : 'Allow Camera & Connect'}
              </button>
              <button
                type="button"
                onClick={() => {
                  teardownConnection(false);
                  setStage('enter_code');
                }}
                className="w-full py-2.5 rounded-xl bg-white/5 hover:bg-white/10 text-zinc-300 text-xs font-semibold transition-colors cursor-pointer"
              >
                Change Pairing Code
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Bottom Mobile Control Dock */}
      {(stage === 'connected' || stage === 'connecting') && (
        <footer className="relative z-20 px-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2 flex flex-col items-center gap-2.5">
          <div className="flex items-center justify-center gap-3">
            {/* Toggle Camera Video */}
            <button
              type="button"
              onClick={() => toggleCam()}
              className={`w-12 h-12 rounded-2xl backdrop-blur-md border flex items-center justify-center active:scale-95 transition-all cursor-pointer ${
                camMuted
                  ? 'bg-rose-600/80 border-rose-400/50 text-white'
                  : 'bg-black/60 border-white/15 text-white'
              }`}
              aria-label={camMuted ? 'Resume Video' : 'Pause Video'}
            >
              {camMuted ? <CameraOff01Icon className="w-5 h-5" /> : <Camera01Icon className="w-5 h-5" />}
            </button>

            {/* Toggle Microphone */}
            <button
              type="button"
              onClick={() => toggleMic()}
              className={`w-12 h-12 rounded-2xl backdrop-blur-md border flex items-center justify-center active:scale-95 transition-all cursor-pointer ${
                micMuted
                  ? 'bg-rose-600/80 border-rose-400/50 text-white'
                  : 'bg-[#5B8F0F] border-[#a2c86b]/50 text-white'
              }`}
              aria-label={micMuted ? 'Unmute Microphone' : 'Mute Microphone'}
            >
              {micMuted ? <MicOff01Icon className="w-5 h-5" /> : <Mic01Icon className="w-5 h-5" />}
            </button>

            {/* Disconnect */}
            <button
              type="button"
              onClick={() => {
                teardownConnection(true);
                setStage('disconnected');
              }}
              className="w-12 h-12 rounded-2xl bg-rose-600 hover:bg-rose-500 border border-rose-400/40 flex items-center justify-center text-white active:scale-95 transition-all cursor-pointer"
              aria-label="Disconnect from Desktop"
            >
              <Cancel01Icon className="w-5 h-5" />
            </button>
          </div>
        </footer>
      )}
    </div>
  );
};
