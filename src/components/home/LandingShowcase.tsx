import React, { useEffect, useRef, useState } from 'react';
import { ActiveView } from '../../types';

interface LandingShowcaseProps {
  onOpenStudio: () => void;
  onSelectView?: (view: ActiveView) => void;
}

const BACKDROPS = [
  {
    id: 'sunset',
    name: 'Warm Sunset',
    gradient: 'linear-gradient(135deg, #f97316 0%, #db2777 52%, #4f46e5 100%)',
  },
  {
    id: 'olive',
    name: 'Studio Olive',
    gradient: 'linear-gradient(135deg, #1a2e05 0%, #4d7c0f 55%, #84cc16 100%)',
  },
  {
    id: 'ocean',
    name: 'Ocean Dusk',
    gradient: 'linear-gradient(135deg, #0f172a 0%, #0284c7 55%, #38bdf8 100%)',
  },
  {
    id: 'coral',
    name: 'Coral Slate',
    gradient: 'linear-gradient(135deg, #18181b 0%, #be123c 55%, #fb7185 100%)',
  },
  {
    id: 'midnight',
    name: 'Midnight',
    gradient: 'linear-gradient(135deg, #090d16 0%, #1e293b 100%)',
  },
  {
    id: 'paper',
    name: 'Clean Paper',
    gradient: 'linear-gradient(135deg, #e2e8f0 0%, #f8fafc 100%)',
  },
];

const TOUR_STEPS = [
  {
    id: 'style',
    eyebrow: 'CLOUD-FREE · STYLE',
    title: 'Swap the background',
  },
  {
    id: 'framing',
    eyebrow: 'FRAMING',
    title: 'Frame it your way',
  },
  {
    id: 'mobile',
    eyebrow: 'MOBILE QR',
    title: 'Pair phone & swap live',
  },
  {
    id: 'timeline',
    eyebrow: 'TIMELINE',
    title: 'Trim, zoom & speed',
  },
  {
    id: 'publish',
    eyebrow: 'PUBLISH',
    title: 'Export MP4 or YouTube',
  },
] as const;

const COMPARISON_ROWS = [
  {
    feature: 'Recording Duration',
    fsr: 'Unlimited',
    others: '5–15 min cap on free tier',
  },
  {
    feature: 'Cloud Uploads & Privacy',
    fsr: '100% Local in Browser',
    others: 'Uploaded to remote servers',
  },
  {
    feature: 'Watermarks',
    fsr: 'Never',
    others: 'Removed only on paid plans',
  },
  {
    feature: 'Mobile Phone Camera + Live Swap',
    fsr: 'QR Pair + Mid-Recording Swap',
    others: 'Not supported',
  },
  {
    feature: 'Direct Safe YouTube Upload',
    fsr: 'Built-in Client OAuth',
    others: 'Download & upload manually',
  },
  {
    feature: 'Installs & Account Sign-up',
    fsr: 'None — runs in any browser',
    others: 'Desktop app or login required',
  },
];

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export const LandingShowcase: React.FC<LandingShowcaseProps> = ({
  onOpenStudio,
  onSelectView,
}) => {
  const runwayRef = useRef<HTMLDivElement | null>(null);
  const comparisonRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);

  const [scrollProgress, setScrollProgress] = useState(0);
  const [manualBgIdx, setManualBgIdx] = useState<number | null>(null);
  const [manualPadding, setManualPadding] = useState<number | null>(null);
  const [manualPhoneActive, setManualPhoneActive] = useState<boolean | null>(null);
  const [cameraSectionTab, setCameraSectionTab] = useState<'layouts' | 'qr-swap' | 'youtube'>('layouts');
  const [tabCycleKey, setTabCycleKey] = useState(0);
  const [ytUploaded, setYtUploaded] = useState(false);

  const advanceCameraTab = () => {
    setYtUploaded(false);
    setCameraSectionTab((current) =>
      current === 'layouts'
        ? 'qr-swap'
        : current === 'qr-swap'
        ? 'youtube'
        : 'layouts'
    );
    setTabCycleKey((k) => k + 1);
  };

  useEffect(() => {
    const update = () => {
      rafRef.current = null;
      const runway = runwayRef.current;
      if (!runway || window.innerWidth < 1024) return;

      const rect = runway.getBoundingClientRect();
      const scrollable = runway.offsetHeight - window.innerHeight;
      if (scrollable <= 0) return;

      const p = clamp01(-rect.top / scrollable);
      setScrollProgress(p);
    };

    const onScroll = () => {
      if (rafRef.current === null) {
        rafRef.current = window.requestAnimationFrame(update);
      }
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    update();

    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const jumpToStep = (stepIdx: number) => {
    const targetProgress = Math.min(0.95, stepIdx * 0.2 + 0.08);
    setScrollProgress(targetProgress);

    const runway = runwayRef.current;
    if (!runway || window.innerWidth < 1024) return;

    const scrollable = runway.offsetHeight - window.innerHeight;
    if (scrollable <= 0) return;

    const runwayTop = runway.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({
      top: runwayTop + targetProgress * scrollable,
      behavior: 'smooth',
    });
  };

  // Determine current step (0..4) and local progress (0..1) within that step
  const stepIndex = Math.min(4, Math.floor(scrollProgress * 5));
  const localT = clamp01((scrollProgress - stepIndex * 0.2) / 0.2);

  // Derived interactive values driven smoothly by scroll (unless overridden manually)
  const autoBgIdx =
    stepIndex === 0 ? Math.min(3, Math.floor(localT * 4)) : 1;
  const activeBgIdx = manualBgIdx !== null ? manualBgIdx : autoBgIdx;
  const activeBackdrop = BACKDROPS[activeBgIdx] || BACKDROPS[0];

  const autoPadding =
    stepIndex === 1
      ? Math.round(44 - localT * 30)
      : stepIndex >= 2
      ? 16
      : 36;
  const activePadding = manualPadding !== null ? manualPadding : autoPadding;

  const autoRadius =
    stepIndex === 1 ? Math.round(10 + localT * 12) : 16;

  const autoPhoneActive =
    stepIndex === 2 ? localT > 0.42 : stepIndex > 2;
  const isPhoneActive =
    manualPhoneActive !== null ? manualPhoneActive : autoPhoneActive;

  const isTimelineOpen = stepIndex >= 3;
  const playheadPercent =
    stepIndex === 3
      ? Math.round(18 + localT * 64)
      : stepIndex === 4
      ? 86
      : 22;

  // Zoom triggers when playhead crosses the Zoom 1.5x pill (between 35% and 62%)
  const isZoomActive =
    stepIndex === 3 && playheadPercent >= 34 && playheadPercent <= 64;

  const isPublishActive = stepIndex === 4;
  const uploadPercent = stepIndex === 4 ? Math.round(35 + localT * 60) : 0;

  // Simulated cursor coordinates inside the left Inspector panel (%)
  let cursorLeft = 28;
  let cursorTop = 52;
  if (stepIndex === 0) {
    const col = autoBgIdx % 3;
    const row = Math.floor(autoBgIdx / 3);
    cursorLeft = 22 + col * 30;
    cursorTop = 44 + row * 22;
  } else if (stepIndex === 1) {
    cursorLeft = 82 - localT * 52;
    cursorTop = 47;
  } else if (stepIndex === 2) {
    cursorLeft = 52;
    cursorTop = 68;
  } else if (stepIndex === 3) {
    cursorLeft = localT < 0.5 ? 64 : 30;
    cursorTop = localT < 0.5 ? 48 : 66;
  } else {
    cursorLeft = 50;
    cursorTop = 62;
  }

  const currentStep = TOUR_STEPS[stepIndex];

  return (
    <section
      aria-label="Interactive FSR Studio Tour and Comparison"
      className="w-full max-w-7xl 2xl:max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pb-16 sm:pb-24 space-y-20 sm:space-y-24"
    >
      {/* 1. OpenScreen-Style Sticky Interactive Editor Tour */}
      <div ref={runwayRef} className="lg:h-[380vh] relative">
        <div className="lg:sticky lg:top-12 lg:h-[calc(100vh-3.25rem)] flex flex-col justify-center gap-3.5 py-2">
          {/* Top Bar: Step Pills + Skip Link */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {TOUR_STEPS.map((st, idx) => {
                const active = idx === stepIndex;
                return (
                  <button
                    key={st.id}
                    type="button"
                    onClick={() => jumpToStep(idx)}
                    className={`px-3 py-1 rounded-full text-[11px] font-semibold transition-all cursor-pointer border ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white shadow-xs'
                        : 'bg-white/80 dark:bg-[#1E2430] text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-white/10 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {st.eyebrow.split(' · ').pop()}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() =>
                comparisonRef.current?.scrollIntoView({ behavior: 'smooth' })
              }
              className="text-xs font-medium text-slate-500 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
            >
              Skip the editor ↓
            </button>
          </div>

          {/* Main 2-Column Interactive Studio Shell */}
          <div className="rounded-3xl border border-slate-200/90 dark:border-white/15 bg-white dark:bg-[#181C25] shadow-2xl overflow-hidden ring-1 ring-black/5 dark:ring-white/10 flex flex-col">
            <div className="grid grid-cols-1 lg:grid-cols-12 min-h-[430px] sm:min-h-[470px]">
              {/* LEFT COLUMN: Live Inspector Panel + Simulated Cursor */}
              <div className="lg:col-span-4 relative border-b lg:border-b-0 lg:border-r border-slate-200/80 dark:border-white/10 p-5 sm:p-6 bg-slate-50/70 dark:bg-[#141821] flex flex-col justify-between overflow-hidden">
                {/* Step Eyebrow & Title */}
                <div className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#D90000]">
                    {currentStep.eyebrow}
                  </span>
                  <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
                    {currentStep.title}
                  </h2>
                </div>

                {/* Dynamic Controls for Active Phase */}
                <div className="my-auto py-4">
                  {stepIndex === 0 && (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                        <span>Canvas Background</span>
                        <span className="text-emerald-600 dark:text-emerald-400">
                          100% Local
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2.5">
                        {BACKDROPS.map((bg, i) => (
                          <button
                            key={bg.id}
                            type="button"
                            onClick={() => setManualBgIdx(i)}
                            className={`h-12 rounded-xl transition-all cursor-pointer ${
                              activeBgIdx === i
                                ? 'ring-2 ring-[#D90000] ring-offset-2 ring-offset-slate-50 dark:ring-offset-[#141821] scale-[1.03]'
                                : 'border border-black/10 dark:border-white/10 opacity-85 hover:opacity-100'
                            }`}
                            style={{ background: bg.gradient }}
                            aria-label={`Select ${bg.name}`}
                          />
                        ))}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-zinc-400 pt-1">
                        Unlimited, cloud-free recording — restyle any take in one click.
                      </p>
                    </div>
                  )}

                  {stepIndex === 1 && (
                    <div className="space-y-4">
                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs font-semibold">
                          <span className="text-slate-600 dark:text-zinc-300">Canvas Padding</span>
                          <span className="font-mono text-[#D90000]">{activePadding}px</span>
                        </div>
                        <input
                          type="range"
                          min={8}
                          max={48}
                          value={activePadding}
                          onChange={(e) => setManualPadding(Number(e.target.value))}
                          className="w-full accent-[#D90000] cursor-pointer"
                          aria-label="Canvas Padding"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex justify-between text-xs font-semibold">
                          <span className="text-slate-600 dark:text-zinc-300">Corner Radius</span>
                          <span className="font-mono text-slate-500 dark:text-zinc-400">
                            {autoRadius}px
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-slate-200 dark:bg-white/10 overflow-hidden">
                          <div
                            className="h-full bg-slate-800 dark:bg-white rounded-full transition-all duration-150"
                            style={{ width: `${(autoRadius / 24) * 100}%` }}
                          />
                        </div>
                      </div>

                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        Expand or frame your recording with live padding, radius, and custom hex borders.
                      </p>
                    </div>
                  )}

                  {stepIndex === 2 && (
                    <div className="space-y-3.5">
                      <div className="rounded-xl bg-white dark:bg-[#1E2430] border border-slate-200 dark:border-white/10 p-3 flex items-center gap-3">
                        <div className="w-11 h-11 rounded-lg bg-slate-900 dark:bg-white p-1.5 grid grid-cols-3 gap-0.5 shrink-0">
                          {[1, 0, 1, 0, 1, 1, 1, 1, 0].map((c, i) => (
                            <div
                              key={i}
                              className={`rounded-[1px] ${
                                c ? 'bg-white dark:bg-slate-900' : 'bg-slate-700 dark:bg-slate-300'
                              }`}
                            />
                          ))}
                        </div>
                        <div>
                          <div className="text-xs font-bold text-slate-900 dark:text-white">
                            Mobile Companion QR
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                            P2P WebRTC · Zero app install
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setManualPhoneActive(!isPhoneActive)}
                        className={`w-full py-2.5 px-3 rounded-xl text-xs font-bold border transition-all cursor-pointer flex items-center justify-between ${
                          isPhoneActive
                            ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                            : 'bg-white dark:bg-[#1E2430] border-slate-200 dark:border-white/15 text-slate-800 dark:text-zinc-200'
                        }`}
                      >
                        <span>{isPhoneActive ? 'Phone Cam (Active)' : 'Laptop Cam (Active)'}</span>
                        <span>⇄ Swap</span>
                      </button>

                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        Switch between your laptop webcam and phone camera mid-recording without stopping.
                      </p>
                    </div>
                  )}

                  {stepIndex === 3 && (
                    <div className="space-y-3">
                      <div className="grid grid-cols-2 gap-2">
                        {[
                          { label: 'Cut', active: false },
                          { label: '+ Zoom 1.5x', active: isZoomActive },
                          { label: '+ Speed 1.5x', active: !isZoomActive },
                          { label: 'Annotate', active: false },
                        ].map((tool) => (
                          <div
                            key={tool.label}
                            className={`py-2.5 px-3 rounded-xl text-xs font-bold border text-center transition-all ${
                              tool.active
                                ? 'bg-[#D90000]/10 border-[#D90000] text-[#D90000] dark:text-red-400 shadow-xs'
                                : 'bg-white dark:bg-[#1E2430] border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-300'
                            }`}
                          >
                            {tool.label}
                          </div>
                        ))}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        Scrub the timeline to place smooth zoom keyframes and speed segments non-destructively.
                      </p>
                    </div>
                  )}

                  {stepIndex === 4 && (
                    <div className="space-y-3">
                      <div className="rounded-xl bg-white dark:bg-[#1E2430] border border-slate-200 dark:border-white/10 p-3 space-y-2">
                        <div className="flex items-center justify-between text-xs font-bold">
                          <span>Google OAuth Connected</span>
                          <span className="text-emerald-600 dark:text-emerald-400">Safe</span>
                        </div>
                        <div className="py-2 px-3 rounded-lg bg-[#D90000] text-white text-xs font-bold text-center">
                          Uploading to YouTube · {uploadPercent}%
                        </div>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        Download watermark-free MP4 locally or stream directly to YouTube — zero intermediary servers.
                      </p>
                    </div>
                  )}
                </div>

                {/* Progress Indicator */}
                <div className="flex items-center justify-between pt-3 border-t border-slate-200/70 dark:border-white/10 text-[11px] font-mono text-slate-400">
                  <span>0{stepIndex + 1} / 05</span>
                  <span>Scroll or click tabs</span>
                </div>

                {/* Simulated Gliding Mouse Cursor (Desktop) */}
                <div
                  aria-hidden="true"
                  className="hidden lg:block pointer-events-none absolute z-30 transition-transform duration-300 ease-out"
                  style={{
                    left: 0,
                    top: 0,
                    transform: `translate3d(${cursorLeft * 3.1}px, ${cursorTop * 4.2}px, 0)`,
                  }}
                >
                  <span className="absolute -left-2 -top-2 w-6 h-6 rounded-full bg-[#D90000]/20 animate-ping" />
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" className="drop-shadow-md">
                    <path
                      d="M4 2L20 10.5L12.5 13L9.5 20.5L4 2Z"
                      fill="#111827"
                      stroke="#FFFFFF"
                      strokeWidth="1.75"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
              </div>

              {/* RIGHT COLUMN: Live Updating Studio Preview Stage */}
              <div className="lg:col-span-8 p-4 sm:p-6 bg-slate-100/70 dark:bg-[#0F131C] flex items-center justify-center relative overflow-hidden">
                <div
                  className="w-full aspect-[16/10] rounded-2xl shadow-xl overflow-hidden flex items-center justify-center transition-all duration-300 relative"
                  style={{
                    background: activeBackdrop.gradient,
                    padding: `${activePadding}px`,
                  }}
                >
                  {/* Simulated Recorded Browser Window */}
                  <div
                    className="relative w-full h-full bg-[#0F172A] text-white border border-white/15 shadow-2xl overflow-hidden flex flex-col transition-transform duration-500 ease-out"
                    style={{
                      borderRadius: `${autoRadius}px`,
                      transform: isZoomActive ? 'scale(1.24) translate(-4%, -3%)' : 'scale(1)',
                    }}
                  >
                    <div className="h-7 px-3 bg-[#1E293B] border-b border-white/10 flex items-center justify-between shrink-0">
                      <div className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-rose-400/80" />
                        <span className="w-2 h-2 rounded-full bg-amber-400/80" />
                        <span className="w-2 h-2 rounded-full bg-emerald-400/80" />
                      </div>
                      <span className="text-[10px] font-mono text-slate-400">
                        freescreenrecord.com — Live Demo Recording
                      </span>
                      <span className="text-[10px] font-mono text-emerald-400">60 FPS</span>
                    </div>

                    <div className="flex-1 p-4 sm:p-5 grid grid-cols-12 gap-3 items-center">
                      <div className="col-span-5 space-y-2">
                        <div className="h-2.5 w-20 rounded bg-white/20" />
                        <div className="h-7 rounded-lg bg-white/10 border border-white/10" />
                        <div className="h-7 rounded-lg bg-[#D90000]/25 border border-[#D90000]/50" />
                        <div className="h-7 rounded-lg bg-white/5 border border-white/10" />
                      </div>
                      <div className="col-span-7 h-full rounded-xl bg-[#090D16] border border-white/10 p-3.5 flex flex-col justify-between">
                        <div className="flex items-center justify-between text-[10px] font-mono">
                          <span className="text-emerald-400">● Local WebCodecs</span>
                          <span className="text-slate-500">0 Watermarks</span>
                        </div>
                        <div className="space-y-2 my-auto">
                          <div className="h-2.5 w-3/4 rounded bg-slate-700" />
                          <div className="h-2.5 w-1/2 rounded bg-slate-800" />
                          <div className="h-2.5 w-5/6 rounded bg-slate-700/60" />
                        </div>
                        <div className="flex gap-2">
                          <span className="px-2 py-0.5 rounded bg-[#D90000] text-[9px] font-bold">
                            Export MP4
                          </span>
                          <span className="px-2 py-0.5 rounded bg-white/10 text-[9px] font-semibold">
                            YouTube OAuth
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Floating PiP Camera Overlay (Swaps between Laptop & Phone Cam!) */}
                    <div
                      className={`absolute bottom-3 right-3 w-24 h-20 rounded-xl border-2 shadow-xl flex flex-col items-center justify-center text-center p-1.5 transition-all duration-300 ${
                        isPhoneActive
                          ? 'bg-emerald-950/95 border-emerald-400'
                          : 'bg-slate-900/95 border-white/80'
                      }`}
                    >
                      <span className="text-[10px] font-bold">
                        {isPhoneActive ? '📱 Phone Cam' : '💻 Laptop Cam'}
                      </span>
                      <span className="text-[9px] text-slate-300">
                        {isPhoneActive ? 'WebRTC 1080p' : 'System Webcam'}
                      </span>
                    </div>

                    {/* Direct YouTube Upload Overlay during Step 5 */}
                    {isPublishActive && (
                      <div className="absolute inset-0 bg-black/65 backdrop-blur-xs flex items-center justify-center p-4">
                        <div className="w-full max-w-xs rounded-2xl bg-[#181C25] border border-white/15 p-4 space-y-3 shadow-2xl">
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span>Direct Browser → YouTube</span>
                            <span className="text-emerald-400 font-mono">{uploadPercent}%</span>
                          </div>
                          <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className="h-full bg-[#D90000] rounded-full transition-all duration-150"
                              style={{ width: `${uploadPercent}%` }}
                            />
                          </div>
                          <div className="text-[10px] text-slate-400">
                            Zero server storage · Token stays in memory
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Full-Width Timeline Drawer (Slides Up on TIMELINE / PUBLISH) */}
            <div
              className={`border-t border-slate-200/80 dark:border-white/10 bg-slate-50 dark:bg-[#12161F] transition-all duration-500 overflow-hidden ${
                isTimelineOpen ? 'max-h-32 py-3 px-4 sm:px-6 opacity-100' : 'max-h-0 py-0 px-6 opacity-0'
              }`}
            >
              <div className="relative space-y-2">
                <div className="flex items-center justify-between text-[10px] font-mono text-slate-500 dark:text-zinc-400">
                  <span>00:00</span>
                  <span>00:08</span>
                  <span>00:16</span>
                  <span>00:24</span>
                </div>

                {/* Track Bars */}
                <div className="relative h-10 rounded-xl bg-white dark:bg-[#1B202B] border border-slate-200 dark:border-white/10 px-2 flex items-center gap-2 overflow-hidden">
                  <div className="h-6 w-[28%] rounded-md bg-emerald-500/20 border border-emerald-500/40 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 flex items-center px-2">
                    Screen + Cam
                  </div>
                  <div
                    className={`h-6 w-[28%] rounded-md border text-[10px] font-bold flex items-center justify-center transition-all ${
                      isZoomActive
                        ? 'bg-[#D90000] text-white border-[#D90000] shadow-xs'
                        : 'bg-[#D90000]/15 text-[#D90000] border-[#D90000]/40'
                    }`}
                  >
                    Zoom 1.5x
                  </div>
                  <div className="h-6 w-[26%] rounded-md bg-amber-500/15 border border-amber-500/40 text-[10px] font-semibold text-amber-700 dark:text-amber-300 flex items-center justify-center">
                    Speed 1.5x
                  </div>

                  {/* Scrubbing Red Playhead */}
                  <div
                    className="absolute top-0 bottom-0 w-0.5 bg-[#D90000] transition-all duration-75"
                    style={{ left: `${playheadPercent}%` }}
                  >
                    <div className="w-2.5 h-2.5 rounded-full bg-[#D90000] -ml-1 -mt-0.5" />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 2. Centered Showcase Section A: Zero-Cloud Browser Studio */}
      <div className="space-y-10 pt-4">
        <div className="max-w-2xl mx-auto text-center space-y-3">
          <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#5B8F0F] dark:text-[#84cc16]">
            Zero Cloud · Zero Installs
          </span>
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-[-0.03em] text-slate-900 dark:text-white leading-[1.1]">
            Studio-grade recording without a single install.
          </h2>
          <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-400 leading-relaxed">
            Every take stays <strong className="text-slate-900 dark:text-white font-semibold">100% local in your browser</strong> — ready to style with wallpapers, padding, rounded corners, and borders before exporting an unlimited, watermark-free MP4.
          </p>
        </div>

        <div
          className="rounded-3xl p-4 sm:p-8 shadow-2xl border border-black/10 dark:border-white/10 overflow-hidden"
          style={{
            background: 'linear-gradient(135deg, #064e3b 0%, #0f172a 55%, #14532d 100%)',
          }}
        >
          <div className="rounded-2xl overflow-hidden border border-white/15 shadow-2xl bg-[#0F172A]">
            <img
              src="/screenshots/editor-studio.jpg"
              alt="FSR Studio Editor with framed screen recording, backdrop, and timeline"
              className="w-full h-auto block object-cover"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8 pt-2">
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              A finished frame.
            </h3>
            <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              Add padding, corner roundness, hex borders, and custom image or gradient backdrops without leaving your browser.
            </p>
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Unlimited &amp; cloud-free.
            </h3>
            <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              No 5-minute timers, no server queues, and no watermarks. Everything stays private inside local IndexedDB storage.
            </p>
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Non-destructive timeline.
            </h3>
            <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              Trim dead air, place smooth zoom keyframes, adjust speed segments, and annotate before exporting to MP4.
            </p>
          </div>
        </div>
      </div>

      {/* 3. Centered Showcase Section B: Phone Sync & Direct Publish */}
      <div className="space-y-10 pt-4">
        <div className="max-w-2xl mx-auto text-center space-y-3">
          <span className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#5B8F0F] dark:text-[#84cc16]">
            Phone Sync &amp; Direct Publish
          </span>
          <h2 className="text-3xl sm:text-5xl font-extrabold tracking-[-0.03em] text-slate-900 dark:text-white leading-[1.1]">
            Swap cameras mid-take. Publish straight to YouTube.
          </h2>
          <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-400 leading-relaxed">
            Pair your phone via QR to switch angles live without stopping, choose from <strong className="text-slate-900 dark:text-white font-semibold">four presets or custom placement</strong>, and upload directly to YouTube via safe in-browser Google OAuth.
          </p>
        </div>

        {/* Large Pill-Tabbed Showcase Card (Auto-Cycling Carousel with Smooth Eased Fill) */}
        <div
          className="relative rounded-3xl p-4 sm:p-8 pt-16 sm:pt-20 shadow-2xl border border-black/10 dark:border-white/10 overflow-hidden transition-[background] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)]"
          style={{
            background:
              cameraSectionTab === 'layouts'
                ? 'linear-gradient(135deg, #4f46e5 0%, #db2777 50%, #f97316 100%)'
                : cameraSectionTab === 'qr-swap'
                ? 'linear-gradient(135deg, #0f172a 0%, #14532d 55%, #5B8F0F 100%)'
                : 'linear-gradient(135deg, #18181b 0%, #7f1d1d 55%, #D90000 100%)',
          }}
        >
          {/* Floating Overlaid Pill Switcher */}
          <div className="absolute top-4 sm:top-5 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1 p-1 rounded-full bg-slate-950/75 backdrop-blur-md border border-white/15 shadow-xl">
            {(
              [
                { id: 'layouts', label: 'Framing Layouts' },
                { id: 'qr-swap', label: 'Phone QR Swap' },
                { id: 'youtube', label: 'Direct YouTube' },
              ] as const
            ).map((tab) => {
              const isActive = cameraSectionTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => {
                    setYtUploaded(false);
                    setCameraSectionTab(tab.id);
                    setTabCycleKey((k) => k + 1);
                  }}
                  className={`relative overflow-hidden px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition-colors duration-300 cursor-pointer ${
                    isActive
                      ? 'bg-white/10 text-white shadow-xs'
                      : 'text-white/70 hover:text-white'
                  }`}
                >
                  {isActive && (
                    <span
                      key={`${tab.id}-${tabCycleKey}`}
                      aria-hidden="true"
                      onAnimationEnd={advanceCameraTab}
                      className="absolute inset-0 bg-white/20 rounded-full animate-tab-fill pointer-events-none"
                    />
                  )}
                  <span className="relative z-10">{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Interactive Stage Inside the Card (Smooth Crossfade + Slide) */}
          <div className="relative rounded-2xl bg-[#0F172A] text-white border border-white/15 shadow-2xl overflow-hidden min-h-[300px] sm:min-h-[360px] xl:min-h-[420px]">
            {/* Tab 1: Framing Layouts */}
            <div
              className={`p-5 sm:p-8 flex items-center min-h-[300px] sm:min-h-[360px] transition-all duration-600 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                cameraSectionTab === 'layouts'
                  ? 'opacity-100 translate-x-0 scale-100 relative z-10'
                  : 'opacity-0 -translate-x-4 scale-[0.985] absolute inset-0 pointer-events-none'
              }`}
            >
              <div className="w-full grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
                {[
                  { name: 'End to End', desc: 'Full screen · Edge cam', type: 'overlay' },
                  { name: 'Floating Corner', desc: 'Inset corner cam', type: 'corner' },
                  { name: 'Spacing Around', desc: 'Padded backdrop', type: 'spaced' },
                  { name: 'Beside', desc: 'Camera next to screen', type: 'split' },
                  { name: 'Custom Placement', desc: 'Drag camera anywhere', type: 'custom' },
                ].map((layout) => (
                  <div
                    key={layout.name}
                    className="rounded-xl bg-white/5 border border-white/10 p-3.5 space-y-3"
                  >
                    <div
                      className={`aspect-video rounded-lg bg-gradient-to-br from-slate-800 to-slate-900 border border-white/10 relative flex items-center justify-center overflow-hidden ${
                        layout.type === 'overlay' ? 'p-0' : 'p-2'
                      }`}
                    >
                      {layout.type === 'split' ? (
                        <div className="w-full h-full flex gap-1.5">
                          <div className="w-1/3 h-full rounded bg-emerald-500/30 border border-emerald-400/50" />
                          <div className="flex-1 h-full rounded bg-white/15" />
                        </div>
                      ) : layout.type === 'custom' ? (
                        <>
                          <div className="w-full h-full rounded bg-white/10" />
                          <div className="absolute top-2 left-2.5 w-7 h-6 rounded-md bg-rose-500/35 border border-dashed border-rose-400 flex items-center justify-center text-[8px] font-bold text-rose-100 animate-custom-cam shadow-md">
                            ✥
                          </div>
                        </>
                      ) : layout.type === 'overlay' ? (
                        <>
                          <div className="w-full h-full bg-white/15" />
                          <div className="absolute bottom-0 right-0 w-7 h-6 rounded-tl-md bg-emerald-500/45 border-t border-l border-emerald-400" />
                        </>
                      ) : (
                        <>
                          <div
                            className={`bg-white/15 rounded ${
                              layout.type === 'spaced' ? 'w-4/5 h-4/5' : 'w-full h-full'
                            }`}
                          />
                          <div className="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-md bg-emerald-500/40 border border-emerald-400" />
                        </>
                      )}
                    </div>
                    <div>
                      <div className="text-xs font-bold text-white">{layout.name}</div>
                      <div className="text-[11px] text-slate-400">{layout.desc}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Tab 2: Phone QR Swap */}
            <div
              className={`p-5 sm:p-8 flex items-center min-h-[300px] sm:min-h-[360px] transition-all duration-600 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                cameraSectionTab === 'qr-swap'
                  ? 'opacity-100 translate-x-0 scale-100 relative z-10'
                  : 'opacity-0 translate-x-4 scale-[0.985] absolute inset-0 pointer-events-none'
              }`}
            >
              <div className="w-full grid grid-cols-1 md:grid-cols-12 gap-6 items-center">
                <div className="md:col-span-7 space-y-3">
                  <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/30 text-emerald-300 text-xs font-semibold">
                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                    WebRTC P2P Connected
                  </span>
                  <h3 className="text-xl sm:text-2xl font-bold">
                    Swap from Laptop Webcam to Phone Camera without stopping
                  </h3>
                  <p className="text-sm text-slate-300 leading-relaxed">
                    Open the QR link in your phone browser, point at a whiteboard, desk hardware, or product demo, and switch camera streams seamlessly mid-recording.
                  </p>
                </div>
                <div className="md:col-span-5 rounded-2xl bg-white text-slate-900 p-5 flex items-center gap-4 shadow-xl">
                  <div className="relative w-20 h-20 rounded-xl bg-slate-900 p-2 grid grid-cols-4 gap-1 shrink-0 overflow-hidden">
                    {[1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 0, 1, 1].map((c, i) => (
                      <div
                        key={i}
                        className={`rounded-[2px] ${
                          c
                            ? i % 3 === 0
                              ? 'bg-emerald-300 animate-pulse'
                              : 'bg-white'
                            : 'bg-slate-700 animate-pulse'
                        }`}
                        style={{ animationDelay: `${(i % 5) * 160}ms` }}
                      />
                    ))}
                    <div className="absolute inset-x-1 top-1 h-0.5 bg-emerald-400 shadow-[0_0_8px_#34d399] animate-qr-scan" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-sm font-extrabold">Scan to Pair Phone</div>
                    <div className="text-xs text-slate-500">
                      Zero app install · 1080p stream
                    </div>
                    <span className="inline-block mt-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                      System Cam ⇄ Phone Cam
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Tab 3: Direct YouTube */}
            <div
              className={`p-5 sm:p-8 flex items-center min-h-[300px] sm:min-h-[360px] transition-all duration-600 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                cameraSectionTab === 'youtube'
                  ? 'opacity-100 translate-x-0 scale-100 relative z-10'
                  : 'opacity-0 translate-x-4 scale-[0.985] absolute inset-0 pointer-events-none'
              }`}
            >
              <div className="max-w-xl mx-auto w-full rounded-2xl bg-white/5 border border-white/15 p-5 sm:p-6 space-y-4 relative overflow-hidden">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg bg-[#D90000] flex items-center justify-center text-xs font-bold">
                      ▶
                    </span>
                    <div>
                      <div className="text-sm font-bold">Direct YouTube Publish</div>
                      <div className="text-[11px] text-slate-400">
                        Client-side Google OAuth · Zero intermediary server
                      </div>
                    </div>
                  </div>
                  <span
                    className={`px-2.5 py-1 rounded-full text-[11px] font-semibold transition-colors ${
                      ytUploaded
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-white/10 text-slate-200'
                    }`}
                  >
                    {ytUploaded ? '100% Complete' : 'Uploading...'}
                  </span>
                </div>

                {/* Progress Bar (0 -> 100%) */}
                <div className="h-2.5 rounded-full bg-white/10 overflow-hidden">
                  {cameraSectionTab === 'youtube' && (
                    <div
                      key={`yt-bar-${tabCycleKey}`}
                      onAnimationEnd={() => setYtUploaded(true)}
                      className={`h-full w-full rounded-full animate-yt-fill ${
                        ytUploaded ? 'bg-emerald-400' : 'bg-[#D90000]'
                      }`}
                    />
                  )}
                </div>

                {/* Completion Celebration State */}
                {ytUploaded ? (
                  <div className="animate-pop-bounce flex items-center justify-between gap-3 rounded-xl bg-emerald-500/15 border border-emerald-400/35 px-3.5 py-2.5">
                    <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                      <span className="text-base leading-none">🎉</span>
                      <span>Video uploaded on YouTube!</span>
                    </div>
                    <span className="text-[10px] font-mono text-emerald-200/80">
                      Unlisted · Ready to share
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center justify-between text-xs text-slate-300">
                    <span>Private · Unlisted · Public</span>
                    <span className="font-mono text-slate-300">Browser → YouTube API</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 sm:gap-8 pt-2">
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Four studio layouts.
            </h3>
            <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              Switch between End-to-End, Floating Corner, Spacing Around, or Beside — or drag your camera anywhere manually.
            </p>
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Phone-as-webcam QR sync.
            </h3>
            <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              Pair your phone over WebRTC in one scan and swap cameras mid-take without interrupting your recording.
            </p>
          </div>
          <div className="space-y-1.5">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Safe YouTube publishing.
            </h3>
            <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              Sign in with Google OAuth inside the editor to upload directly to YouTube while keeping tokens strictly in memory.
            </p>
          </div>
        </div>
      </div>

      {/* 4. OpenScreen-Style Concise Comparison Matrix */}
      <div ref={comparisonRef} className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1.5">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-500 dark:text-zinc-400">
              Comparison
            </span>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              How FSR Studio compares
            </h2>
          </div>
          {onSelectView && (
            <button
              type="button"
              onClick={() => {
                onSelectView('faq');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="text-xs font-semibold text-slate-600 dark:text-zinc-300 hover:text-[#D90000] dark:hover:text-red-400 underline underline-offset-4 cursor-pointer self-start sm:self-auto"
            >
              Read full FAQ & technical guide →
            </button>
          )}
        </div>

        <div className="overflow-x-auto rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#1B202B]">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#131720] border-b border-slate-200 dark:border-white/10">
                <th className="py-3.5 px-5 font-bold text-slate-900 dark:text-white">Capability</th>
                <th className="py-3.5 px-5 font-bold text-[#D90000] dark:text-red-400">FSR Studio</th>
                <th className="py-3.5 px-5 font-semibold text-slate-500 dark:text-zinc-400">
                  Typical Recorders
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-white/10">
              {COMPARISON_ROWS.map((row) => (
                <tr key={row.feature} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                  <td className="py-3.5 px-5 font-semibold text-slate-900 dark:text-white">
                    {row.feature}
                  </td>
                  <td className="py-3.5 px-5 font-semibold text-emerald-700 dark:text-emerald-400">
                    {row.fsr}
                  </td>
                  <td className="py-3.5 px-5 text-slate-600 dark:text-zinc-400">{row.others}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* 3. Final CTA Card */}
      <div className="rounded-3xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#1B202B] p-8 sm:p-12 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-6">
        <div className="space-y-2 max-w-xl">
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Start recording in seconds — no installs, no limits.
          </h2>
          <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-400">
            Open the Screen + Camera studio, capture locally, and export watermark-free MP4 or upload straight to YouTube.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenStudio}
          className="shrink-0 px-7 py-3.5 rounded-full bg-[#D90000] hover:bg-[#B80000] text-white text-sm font-bold shadow-sm hover:shadow-md transition-all cursor-pointer active:scale-[0.98]"
        >
          Open Screen + Camera Studio →
        </button>
      </div>
    </section>
  );
};
