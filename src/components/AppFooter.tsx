import React from 'react';
import { ActiveView } from '../types';
import { useLanguage } from '../context/LanguageContext';
import { LanguageSelector } from './LanguageSelector';

interface AppFooterProps {
  onNavigate?: (view: ActiveView) => void;
  activeView?: ActiveView;
  isRecording?: boolean;
}

export const AppFooter: React.FC<AppFooterProps> = ({
  onNavigate,
  activeView,
  isRecording = false,
}) => {
  const { t } = useLanguage();
  const f = t.footer;

  const handleLinkNav = (e: React.MouseEvent<HTMLAnchorElement>, targetView: ActiveView) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }

    if (isRecording && targetView !== 'studio') {
      const confirmLeave = window.confirm(
        'A recording is currently in progress. Navigating to another page will stop and reset the current recording. Do you want to continue?'
      );
      if (!confirmLeave) {
        e.preventDefault();
        return;
      }
    }

    if (onNavigate) {
      e.preventDefault();
      onNavigate(targetView);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const linkClass = (view: ActiveView) =>
    `inline-block transition-colors text-left hover:text-slate-900 dark:hover:text-white ${
      activeView === view
        ? 'font-semibold text-[#D90000] dark:text-red-400'
        : 'text-slate-600 dark:text-zinc-400'
    }`;

  return (
    <footer
      id="app-global-footer"
      className="w-full bg-white dark:bg-[#131720] border-t border-slate-200/80 dark:border-white/10 transition-colors duration-200 select-none z-20"
    >
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-14 space-y-10">
        {/* Top Grid: Brand + 4 Clean Navigation Columns (OpenScreen-inspired) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1.15fr_1fr_1fr] gap-8 lg:gap-8">
          {/* Brand Column */}
          <div className="space-y-3.5">
            <a
              href="/"
              onClick={(e) => handleLinkNav(e, 'studio')}
              className="inline-flex items-center gap-2.5 cursor-pointer group"
              aria-label="FSR Studio - Home"
            >
              <div className="w-7 h-7 rounded-lg bg-black flex items-center justify-center p-1 border border-white/10 group-hover:scale-105 transition-transform">
                <div className="w-3.5 h-3.5 rounded-full bg-gradient-to-tr from-[#5B8F0F] to-[#FFEA93] p-[1px] flex items-center justify-center">
                  <div className="w-1.5 h-1.5 rounded-full bg-[#D90000]" />
                </div>
              </div>
              <span className="font-extrabold text-base tracking-tight text-slate-900 dark:text-white">
                FSR Studio
              </span>
            </a>

            <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-400 leading-relaxed max-w-xs">
              Unlimited, cloud-free screen recording and studio editing â€” 100% locally in your browser.
            </p>

            <div className="inline-flex items-center gap-2 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span>{f.clientSideNotice}</span>
            </div>

            <div className="pt-1">
              <a
                href="https://www.betterlaunch.co/product/fsr-studio-free-screen-record"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block transition-transform duration-200 hover:scale-[1.02]"
              >
                <img
                  src="https://www.betterlaunch.co/badge-live-light.svg"
                  alt="Better Launch"
                  width="160"
                  height="40"
                  className="h-8 w-auto object-contain rounded-md"
                />
              </a>
            </div>
          </div>

          {/* Column 1: Product */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
              Product
            </h3>
            <ul className="space-y-2 text-xs sm:text-[13px]">
              <li>
                <a href="/" onClick={(e) => handleLinkNav(e, 'studio')} className={linkClass('studio')}>
                  Recorder Studio
                </a>
              </li>
              <li>
                <a
                  href="/library"
                  id="footer-library-link"
                  onClick={(e) => handleLinkNav(e, 'library')}
                  className={linkClass('library')}
                >
                  {f.links.library}
                </a>
              </li>
              <li>
                <a
                  href="/docs"
                  onClick={(e) => handleLinkNav(e, 'docs')}
                  className={linkClass('docs')}
                >
                  {f.tools.architecture}
                </a>
              </li>
              <li>
                <a
                  href="/services"
                  onClick={(e) => handleLinkNav(e, 'services')}
                  className={linkClass('services')}
                >
                  Browser Diagnostics
                </a>
              </li>
            </ul>
          </div>

          {/* Column 2: Compare */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
              Compare
            </h3>
            <ul className="space-y-2 text-xs sm:text-[13px]">
              <li>
                <a
                  href="/screen-studio-alternative"
                  onClick={(e) => handleLinkNav(e, 'compare-screen-studio')}
                  className={linkClass('compare-screen-studio')}
                >
                  Screen Studio alternative
                </a>
              </li>
              <li>
                <a
                  href="/camtasia-alternative"
                  onClick={(e) => handleLinkNav(e, 'compare-camtasia')}
                  className={linkClass('compare-camtasia')}
                >
                  Camtasia alternative
                </a>
              </li>
              <li>
                <a
                  href="/loom-alternative"
                  onClick={(e) => handleLinkNav(e, 'compare-loom')}
                  className={linkClass('compare-loom')}
                >
                  Loom alternative
                </a>
              </li>
              <li>
                <a
                  href="/fsr-studio-vs-cap"
                  onClick={(e) => handleLinkNav(e, 'compare-cap')}
                  className={linkClass('compare-cap')}
                >
                  FSR Studio vs Cap
                </a>
              </li>
              <li>
                <a
                  href="/fsr-studio-vs-obs-studio"
                  onClick={(e) => handleLinkNav(e, 'compare-obs')}
                  className={linkClass('compare-obs')}
                >
                  FSR Studio vs OBS Studio
                </a>
              </li>
            </ul>
          </div>

          {/* Column 3: Resources */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
              Resources
            </h3>
            <ul className="space-y-2 text-xs sm:text-[13px]">
              <li>
                <a
                  href="/faq"
                  id="footer-faq-link"
                  onClick={(e) => handleLinkNav(e, 'faq')}
                  className={linkClass('faq')}
                >
                  FAQ & Guide
                </a>
              </li>
              <li>
                <a
                  href="/updates"
                  id="footer-updates-link"
                  onClick={(e) => handleLinkNav(e, 'updates')}
                  className={linkClass('updates')}
                >
                  Updates Log
                </a>
              </li>
              <li>
                <a
                  href="/about"
                  id="footer-about-link"
                  onClick={(e) => handleLinkNav(e, 'about')}
                  className={linkClass('about')}
                >
                  {f.links.about}
                </a>
              </li>
              <li>
                <a
                  href="/contact"
                  id="footer-contact-link"
                  onClick={(e) => handleLinkNav(e, 'contact')}
                  className={linkClass('contact')}
                >
                  Feedback &amp; Contact
                </a>
              </li>
            </ul>
          </div>

          {/* Column 3: Legal */}
          <div className="space-y-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-900 dark:text-white">
              Legal
            </h3>
            <ul className="space-y-2 text-xs sm:text-[13px]">
              <li>
                <a
                  href="/privacy"
                  id="footer-privacy-link"
                  onClick={(e) => handleLinkNav(e, 'privacy')}
                  className={linkClass('privacy')}
                >
                  {f.links.privacy}
                </a>
              </li>
              <li>
                <a
                  href="/terms"
                  id="footer-terms-link"
                  onClick={(e) => handleLinkNav(e, 'terms')}
                  className={linkClass('terms')}
                >
                  {f.links.terms}
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Language Selector Strip */}
        <div className="pt-6 border-t border-slate-200/70 dark:border-white/10 space-y-2.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500 block">
            {f.chooseLanguage}
          </span>
          <LanguageSelector variant="inline-links" />
        </div>

        {/* Bottom Copyright Row */}
        <div className="pt-5 border-t border-slate-200/70 dark:border-white/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500 dark:text-zinc-400">
          <p>&copy; {new Date().getFullYear()} {f.copyright}</p>
          <p className="text-[11px] text-slate-400 dark:text-zinc-500">
            Zero cloud storage Â· Everything stays in your browser
          </p>
        </div>
      </div>
    </footer>
  );
};
