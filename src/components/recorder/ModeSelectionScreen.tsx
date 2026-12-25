import React from 'react';
import { ActiveView, CompositionLayout, RecordingMode } from '../../types';
import { LandingShowcase } from '../home/LandingShowcase';

interface ModeSelectionScreenProps {
  onSelectSetup: (mode: RecordingMode, layout: CompositionLayout) => void;
  currentMode?: RecordingMode;
  onSelectView?: (view: ActiveView) => void;
}

export const ModeSelectionScreen: React.FC<ModeSelectionScreenProps> = ({
  onSelectSetup,
  onSelectView,
}) => {
  const handleOpenStudio = () => {
    onSelectSetup('screen_cam', 'overlay');
  };

  return (
    <div
      id="mode-selection-screen"
      className="w-full min-h-[calc(100vh-3rem)] flex flex-col items-center bg-[#F8FAFC] dark:bg-[#161A22] text-slate-900 dark:text-white transition-colors"
    >
      {/* Clean Hero Header */}
      <section className="w-full relative px-4 sm:px-6 lg:px-8 pt-7 pb-6 sm:pt-10 sm:pb-8 xl:pt-12 xl:pb-10">
        <div
          aria-hidden="true"
          className="absolute top-0 inset-x-0 h-72 pointer-events-none bg-gradient-to-b from-slate-200/45 via-slate-100/15 to-transparent dark:from-white/[0.04] dark:via-white/[0.01] dark:to-transparent z-0"
        />

        <div className="relative z-10 max-w-5xl mx-auto flex flex-col items-center text-center space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white dark:bg-[#1E2430] border border-slate-200/90 dark:border-white/10 shadow-2xs text-[11px] font-semibold text-slate-700 dark:text-zinc-300">
            <span className="w-2 h-2 rounded-full bg-[#D90000]" />
            <span>Unlimited · Cloud-Free · Zero Installs</span>
          </div>

          <h1 className="text-3xl sm:text-5xl lg:text-[52px] font-extrabold tracking-[-0.03em] leading-[1.08] text-slate-900 dark:text-white max-w-3xl">
            Unlimited, cloud-free screen recording right in your browser.
          </h1>

          <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-400 max-w-2xl leading-relaxed">
            Record your screen, webcam, and phone camera with zero watermarks or cloud uploads. Edit on a real studio timeline, export MP4, or publish straight to YouTube.
          </p>

          <div className="pt-1 flex flex-wrap items-center justify-center gap-2.5 sm:gap-3">
            <button
              type="button"
              onClick={handleOpenStudio}
              className="px-6 py-2.5 rounded-full bg-[#D90000] hover:bg-[#B80000] text-white text-xs sm:text-sm font-bold shadow-sm hover:shadow-md transition-all cursor-pointer active:scale-[0.98]"
            >
              Open Screen + Camera Studio →
            </button>
            {onSelectView && (
              <button
                type="button"
                onClick={() => {
                  onSelectView('faq');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="px-4 py-2.5 rounded-full bg-white dark:bg-[#1E2430] hover:bg-slate-100 dark:hover:bg-[#252C3B] border border-slate-200 dark:border-white/15 text-slate-800 dark:text-zinc-200 text-xs sm:text-sm font-semibold transition-all cursor-pointer"
              >
                FAQ & Comparison
              </button>
            )}
            <a
              href="https://www.betterlaunch.co/product/fsr-studio-free-screen-record"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center transition-transform duration-200 hover:scale-[1.02]"
            >
              <img
                src="https://www.betterlaunch.co/badge-live-light.svg"
                alt="Featured on Better Launch"
                width="148"
                height="36"
                className="h-8 w-auto object-contain rounded-lg"
              />
            </a>
          </div>
        </div>
      </section>

      {/* Pinned OpenScreen-Style Interactive Editor Tour + Comparison + CTA */}
      <LandingShowcase onOpenStudio={handleOpenStudio} onSelectView={onSelectView} />
    </div>
  );
};
