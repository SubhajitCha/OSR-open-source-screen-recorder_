import React from 'react';
import { ActiveView } from '../../types';
import { SeoContentSection } from '../home/SeoContentSection';

interface FaqPageProps {
  onOpenStudio: () => void;
  onNavigate: (view: ActiveView) => void;
}

export const FaqPage: React.FC<FaqPageProps> = ({ onOpenStudio, onNavigate }) => {
  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F8FAFC] dark:bg-[#161A22] text-slate-900 dark:text-zinc-100">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-8 pb-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#D90000]">
            Help & Comparison
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            Frequently Asked Questions & Guide
          </h1>
        </div>

        <button
          type="button"
          onClick={onOpenStudio}
          className="px-5 py-2.5 rounded-full bg-[#D90000] hover:bg-[#B80000] text-white text-xs sm:text-sm font-bold shadow-xs transition-all cursor-pointer active:scale-[0.98]"
        >
          Open Recorder Studio →
        </button>
      </div>

      <SeoContentSection onNavigate={onNavigate} />
    </div>
  );
};
