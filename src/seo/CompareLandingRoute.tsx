import React from 'react';
import { ComparePage } from '../components/pages/ComparePage';
import type { CompareSlug } from '../components/pages/ComparePage';
import type { ActiveView } from '../types';

const COMPARE_ROUTE_SLUGS: Record<string, CompareSlug> = {
  '/screen-studio-alternative': 'screen-studio',
  '/camtasia-alternative': 'camtasia',
  '/loom-alternative': 'loom',
  '/fsr-studio-vs-cap': 'cap',
  '/fsr-studio-vs-obs-studio': 'obs',
};

export function compareSlugFromPath(pathname: string): CompareSlug | null {
  return COMPARE_ROUTE_SLUGS[pathname.replace(/\/+$/, '') || '/'] || null;
}

interface CompareLandingRouteProps {
  competitor: CompareSlug;
}

export const CompareLandingRoute: React.FC<CompareLandingRouteProps> = ({ competitor }) => {
  const navigate = (view: ActiveView) => {
    window.location.assign(view === 'studio' ? '/' : `/${view}`);
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-[#161A22] text-slate-900 dark:text-zinc-100">
      <nav aria-label="Main navigation" className="border-b border-slate-200 dark:border-white/10 bg-white dark:bg-[#1B202B]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <a href="/" className="font-extrabold tracking-tight text-slate-900 dark:text-white">FSR Studio</a>
          <div className="flex items-center gap-5 text-sm font-medium">
            <a href="/faq" className="text-slate-600 hover:text-[#D90000] dark:text-zinc-300">Guide & FAQ</a>
            <a href="/" className="rounded-full bg-[#D90000] px-4 py-2 text-white">Open recorder</a>
          </div>
        </div>
      </nav>

      <main>
        <ComparePage
          competitor={competitor}
          onOpenStudio={() => navigate('studio')}
          onNavigate={navigate}
        />
      </main>

      <footer className="border-t border-slate-200 dark:border-white/10 py-7 px-4 text-sm text-slate-500 dark:text-zinc-400">
        <div className="max-w-6xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <span>FSR Studio — Free online screen recording in your browser.</span>
          <div className="flex gap-4">
            <a href="/about" className="hover:text-[#D90000]">About</a>
            <a href="/privacy" className="hover:text-[#D90000]">Privacy</a>
            <a href="/terms" className="hover:text-[#D90000]">Terms</a>
          </div>
        </div>
      </footer>
    </div>
  );
};
