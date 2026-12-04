import React from 'react';
import { ActiveView } from '../../types';
import { useLanguage } from '../../context/LanguageContext';

interface SeoContentSectionProps {
  onNavigate?: (view: ActiveView) => void;
}

export const SeoContentSection: React.FC<SeoContentSectionProps> = ({ onNavigate }) => {
  const { t } = useLanguage();
  const seo = t.seoSection;

  const handleLinkClick = (e: React.MouseEvent<HTMLAnchorElement>, target: ActiveView) => {
    if (onNavigate) {
      e.preventDefault();
      onNavigate(target);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <section
      id="seo-knowledge-base"
      aria-label="Comprehensive Free Online Screen Recorder Guide"
      className="w-full border-t border-slate-200 dark:border-white/10 bg-slate-50/50 dark:bg-[#1A1F29] text-slate-800 dark:text-zinc-200 py-12 sm:py-16 px-4 sm:px-6 lg:px-8 transition-colors select-text"
    >
      <div className="max-w-5xl mx-auto space-y-12">
        {/* Header & Main Keyword Introduction */}
        <header className="space-y-4 text-center sm:text-left">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-red-100/70 text-[#D90000] dark:bg-red-950/40 dark:text-red-400 border border-red-200/60 dark:border-red-900/40">
            <span className="w-2 h-2 rounded-full bg-[#D90000] animate-pulse" />
            <span>{seo.badge}</span>
          </div>

          <h2 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight leading-tight">
            {seo.mainHeading}
          </h2>

          <p className="text-base sm:text-lg text-slate-600 dark:text-zinc-400 leading-relaxed">
            {seo.introParagraph}
          </p>
        </header>

        {/* Section 1: In-Browser vs Desktop */}
        <article className="space-y-4">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <span className="w-1.5 h-6 bg-[#D90000] rounded-full" />
            {seo.section1Title}
          </h2>

          <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-300 leading-relaxed">
            {seo.section1P1}
          </p>

          <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-300 leading-relaxed">
            {seo.section1P2}
          </p>
        </article>

        {/* Desktop Sound Recorder Section */}
        {seo.desktopSoundTitle && (
          <article className="space-y-4 bg-white dark:bg-[#212734] p-6 sm:p-8 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-sm">
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
              <span className="w-1.5 h-6 bg-emerald-500 rounded-full" />
              {seo.desktopSoundTitle}
            </h2>

            {seo.desktopSoundP1 && (
              <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-300 leading-relaxed">
                {seo.desktopSoundP1}
              </p>
            )}

            {seo.desktopSoundP2 && (
              <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-300 leading-relaxed">
                {seo.desktopSoundP2}
              </p>
            )}
          </article>
        )}

        {/* Section 2: Step-by-Step Workflow */}
        <article className="space-y-4 bg-white dark:bg-[#212734] p-6 sm:p-8 rounded-2xl border border-slate-200/80 dark:border-white/10 shadow-sm">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            {seo.section2Title}
          </h2>

          <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-300 leading-relaxed">
            {seo.section2Intro}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            {seo.steps.map((item, idx) => (
              <div
                key={idx}
                className="p-4 rounded-xl bg-slate-50 dark:bg-[#283040]/85 border border-slate-200/60 dark:border-white/10 space-y-1.5"
              >
                <span className="text-xs font-bold text-[#D90000] dark:text-red-400 uppercase tracking-wider">
                  {item.step}
                </span>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{item.title}</h3>
                <p className="text-xs text-slate-600 dark:text-zinc-400">{item.desc}</p>
              </div>
            ))}
          </div>
        </article>

        {/* Section 3: Advanced Capabilities */}
        <article className="space-y-4">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <span className="w-1.5 h-6 bg-blue-600 rounded-full" />
            {seo.section3Title}
          </h2>

          <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-300 leading-relaxed">
            {seo.section3P1}
          </p>

          <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-300 leading-relaxed">
            {seo.section3P2}
          </p>
        </article>

        {/* Comparison Table: Browser vs Desktop & Cloud Recorders */}
        {seo.comparisonTitle && seo.comparisonRows && seo.comparisonRows.length > 0 && (
          <article className="space-y-4">
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
              <span className="w-1.5 h-6 bg-amber-500 rounded-full" />
              {seo.comparisonTitle}
            </h2>

            {seo.comparisonIntro && (
              <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-300 leading-relaxed">
                {seo.comparisonIntro}
              </p>
            )}

            <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-[#212734] shadow-sm">
              <table className="w-full text-left border-collapse text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-100/80 dark:bg-[#283040] border-b border-slate-200 dark:border-white/10 text-slate-900 dark:text-white">
                    <th className="py-3 px-4 font-bold">{seo.comparisonColumns?.feature || 'Feature'}</th>
                    <th className="py-3 px-4 font-bold text-emerald-700 dark:text-emerald-400">
                      {seo.comparisonColumns?.fsr || 'FSR Studio'}
                    </th>
                    <th className="py-3 px-4 font-semibold text-slate-600 dark:text-zinc-300">
                      {seo.comparisonColumns?.desktop || 'Desktop Installers'}
                    </th>
                    <th className="py-3 px-4 font-semibold text-slate-600 dark:text-zinc-300">
                      {seo.comparisonColumns?.cloud || 'Cloud Recorders'}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-white/10">
                  {seo.comparisonRows.map((row, idx) => (
                    <tr key={idx} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                      <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">{row.feature}</td>
                      <td className="py-3 px-4 font-medium text-emerald-700 dark:text-emerald-400">{row.fsr}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-zinc-400">{row.desktop}</td>
                      <td className="py-3 px-4 text-slate-600 dark:text-zinc-400">{row.cloud}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </article>
        )}

        {/* Section 4: Privacy & Client-Side Advantages */}
        <article className="space-y-4 bg-slate-100/70 dark:bg-[#212734]/85 p-6 sm:p-8 rounded-2xl border border-slate-200/60 dark:border-white/10">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
            {seo.section4Title}
          </h2>

          <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-300 leading-relaxed">
            {seo.section4Intro}
          </p>

          <ul className="space-y-2.5 text-sm sm:text-base text-slate-700 dark:text-zinc-300 list-disc list-inside">
            <li>
              <strong>{seo.privacyBullet1Title}:</strong> {seo.privacyBullet1Desc}
            </li>
            <li>
              <strong>{seo.privacyBullet2Title}:</strong> {seo.privacyBullet2Desc}
            </li>
            <li>
              <strong>{seo.privacyBullet3Title}:</strong> {seo.privacyBullet3Desc}
            </li>
            <li>
              <strong>{seo.privacyBullet4Title}:</strong> {seo.privacyBullet4Desc}
            </li>
          </ul>

          {/* Contextual Internal Links */}
          <div className="pt-3 border-t border-slate-200/70 dark:border-white/10 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs sm:text-sm">
            <span className="text-slate-500 dark:text-zinc-400 font-medium">
              {seo.exploreMoreLabel || 'Explore more:'}
            </span>
            <a
              href="/docs"
              onClick={(e) => handleLinkClick(e, 'docs')}
              className="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-white/30 underline-offset-4 hover:text-[#D90000] dark:hover:text-red-400 transition-colors"
            >
              {seo.linkDocs || t.footer.tools.architecture}
            </a>
            <a
              href="/about"
              onClick={(e) => handleLinkClick(e, 'about')}
              className="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-white/30 underline-offset-4 hover:text-[#D90000] dark:hover:text-red-400 transition-colors"
            >
              {seo.linkAbout || t.footer.links.about}
            </a>
            <a
              href="/privacy"
              onClick={(e) => handleLinkClick(e, 'privacy')}
              className="font-semibold text-slate-900 dark:text-white underline decoration-slate-300 dark:decoration-white/30 underline-offset-4 hover:text-[#D90000] dark:hover:text-red-400 transition-colors"
            >
              {seo.linkPrivacy || t.footer.links.privacy}
            </a>
          </div>
        </article>

        {/* Section 5: SEO FAQs using semantic details/summary so answers remain in DOM for crawlers */}
        <article className="space-y-4">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white flex items-center gap-2.5">
            <span className="w-1.5 h-6 bg-emerald-500 rounded-full" />
            {seo.faqTitle}
          </h2>

          <div className="space-y-3 pt-2">
            {seo.faqs.map((faq, idx) => (
              <details
                key={idx}
                open={idx < 2}
                className="group border border-slate-200 dark:border-white/10 rounded-xl overflow-hidden bg-white dark:bg-[#212734]"
              >
                <summary className="w-full flex items-center justify-between p-4 text-left font-semibold text-sm sm:text-base text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-white/[0.05] transition-colors cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                  <span>{faq.q}</span>
                  <span
                    aria-hidden="true"
                    className="text-slate-400 dark:text-zinc-500 font-mono text-base ml-2 shrink-0 group-open:rotate-45 transition-transform"
                  >
                    +
                  </span>
                </summary>
                <div className="px-4 pb-4 pt-2 text-xs sm:text-sm text-slate-600 dark:text-zinc-300 leading-relaxed border-t border-slate-100 dark:border-white/10">
                  {faq.a}
                </div>
              </details>
            ))}
          </div>
        </article>
      </div>
    </section>
  );
};
