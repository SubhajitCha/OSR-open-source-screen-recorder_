import React from 'react';
import { ActiveView } from '../../types';

interface UpdatesPageProps {
  onOpenStudio: () => void;
  onNavigate?: (view: ActiveView) => void;
}

interface UpdateEntry {
  version: string;
  date: string;
  title: string;
  summary: string;
  items: { tag: 'New' | 'Improved' | 'Fixed'; text: string }[];
}

const UPDATES: UpdateEntry[] = [
  {
    version: 'v2.4',
    date: 'December 2026',
    title: 'Studio Editor Overhaul, Custom Borders & Landing Experience',
    summary:
      'Redesigned the Studio Editor layout, canvas controls, and product landing experience for faster workflows.',
    items: [
      {
        tag: 'New',
        text: 'Added free-flow color wheel picker, hex input, and independent border controls for both Presenter Camera and Screen Canvas.',
      },
      {
        tag: 'New',
        text: 'Added custom Image backdrop upload alongside curated studio wallpapers, plus working Canvas Padding and Corner Radius sliders.',
      },
      {
        tag: 'New',
        text: 'Added a visual 4-corner Presenter Camera grid with a dedicated Custom Placement restore button.',
      },
      {
        tag: 'Improved',
        text: 'Streamlined Inspector tabs, dynamic Zoom/Speed timeline tracks, and smooth non-snapping timeline resizing.',
      },
      {
        tag: 'Fixed',
        text: 'Eliminated black corner artifacts on squircle/circle camera crops and resolved uneven right-edge preview borders.',
      },
    ],
  },
  {
    version: 'v2.3',
    date: 'November 2026',
    title: 'Direct YouTube Upload & Mid-Recording Camera Swap',
    summary:
      'Publish straight to YouTube via client-side OAuth and switch cameras seamlessly while recording.',
    items: [
      {
        tag: 'New',
        text: 'Direct, safe YouTube upload from the Review screen and Studio Editor using in-memory Google OAuth tokens.',
      },
      {
        tag: 'New',
        text: 'Mid-recording camera swap between laptop webcam and QR-paired mobile phone camera without stopping the take.',
      },
      {
        tag: 'Fixed',
        text: 'Preserved manual camera placement across camera off/on toggles and session refreshes.',
      },
    ],
  },
  {
    version: 'v2.2',
    date: 'October 2026',
    title: 'Unlimited Local Recording & Non-Destructive Timeline',
    summary:
      'Zero-cloud browser recording with WebCodecs MP4 export and multi-track timeline editing.',
    items: [
      {
        tag: 'New',
        text: 'Non-destructive Studio Editor with trim handles, zoom keyframes, playback speed segments, and canvas annotations.',
      },
      {
        tag: 'New',
        text: '100% local IndexedDB recordings library with zero watermarks and no recording time limits.',
      },
      {
        tag: 'Improved',
        text: 'Unified Outfit typography and responsive light/dark studio themes.',
      },
    ],
  },
];

export const UpdatesPage: React.FC<UpdatesPageProps> = ({ onOpenStudio }) => {
  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F8FAFC] dark:bg-[#161A22] text-slate-900 dark:text-zinc-100 py-10 sm:py-14 px-4 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-10">
        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200/80 dark:border-white/10">
          <div className="space-y-1.5">
            <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#D90000]">
              Changelog
            </span>
            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Updates Log
            </h1>
            <p className="text-sm text-slate-600 dark:text-zinc-400">
              Latest features, editor improvements, and fixes shipped to FSR Studio.
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenStudio}
            className="shrink-0 self-start sm:self-auto px-5 py-2.5 rounded-full bg-[#D90000] hover:bg-[#B80000] text-white text-xs sm:text-sm font-bold shadow-xs transition-all cursor-pointer active:scale-[0.98]"
          >
            Open Recorder Studio →
          </button>
        </header>

        {/* Timeline Entries */}
        <div className="space-y-8">
          {UPDATES.map((entry) => (
            <article
              key={entry.version}
              className="rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#1B202B] p-6 sm:p-8 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span className="px-2.5 py-0.5 rounded-full bg-slate-900 text-white dark:bg-white dark:text-slate-900 font-mono text-xs font-bold">
                    {entry.version}
                  </span>
                  <span className="text-xs font-medium text-slate-500 dark:text-zinc-400">
                    {entry.date}
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <h2 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white">
                  {entry.title}
                </h2>
                <p className="text-sm text-slate-600 dark:text-zinc-400">{entry.summary}</p>
              </div>

              <ul className="space-y-2.5 pt-2">
                {entry.items.map((item, idx) => (
                  <li key={idx} className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-zinc-300">
                    <span
                      className={`mt-0.5 shrink-0 px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                        item.tag === 'New'
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400'
                          : item.tag === 'Improved'
                          ? 'bg-sky-500/15 text-sky-700 dark:text-sky-400'
                          : 'bg-amber-500/15 text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {item.tag}
                    </span>
                    <span className="leading-relaxed">{item.text}</span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      </div>
    </div>
  );
};
