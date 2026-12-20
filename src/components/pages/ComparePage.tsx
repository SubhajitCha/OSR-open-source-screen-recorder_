import React from 'react';
import { ActiveView } from '../../types';

export type CompareSlug =
  | 'screen-studio'
  | 'camtasia'
  | 'loom'
  | 'cap'
  | 'obs';

interface ComparePageProps {
  competitor: CompareSlug;
  onOpenStudio: () => void;
  onNavigate: (view: ActiveView) => void;
}

interface CompareProfile {
  view: ActiveView;
  navLabel: string;
  eyebrow: string;
  h1: string;
  subtitle: string;
  competitorName: string;
  rows: { feature: string; fsr: string; other: string }[];
  whyFsr: string[];
  whenOther: string;
}

const COMPARE_DATA: Record<CompareSlug, CompareProfile> = {
  'screen-studio': {
    view: 'compare-screen-studio',
    navLabel: 'Screen Studio alternative',
    eyebrow: 'Compare · Screen Studio Alternative',
    h1: 'A free, browser-based Screen Studio alternative — for any OS.',
    subtitle:
      'Screen Studio is a popular macOS desktop app. FSR Studio brings framing layouts, custom backdrops, zoom keyframes, and MP4 export straight to your browser on Windows, macOS, Linux, and ChromeOS — completely free.',
    competitorName: 'Screen Studio',
    rows: [
      { feature: 'Price', fsr: 'Free & Open Source ($0)', other: 'Paid license / subscription' },
      { feature: 'Operating System', fsr: 'Any OS (runs in browser)', other: 'macOS only' },
      { feature: 'Installation', fsr: 'Zero installs', other: 'Desktop app download required' },
      { feature: 'Watermarks', fsr: 'Never', other: 'Watermark on unpaid exports' },
      { feature: 'Mobile Phone Camera + Live Swap', fsr: 'QR Pair + Mid-Recording Swap', other: 'Not built in' },
      { feature: 'Direct YouTube Upload', fsr: 'Built-in Client OAuth', other: 'Export then upload manually' },
      { feature: 'Privacy / Cloud Uploads', fsr: '100% Local in Browser', other: 'Local app (optional cloud share)' },
    ],
    whyFsr: [
      'Works on Windows, Linux, ChromeOS, and macOS without downloading an installer.',
      'Zero cost and zero watermarks — record, edit, and export unlimited MP4s.',
      'Includes QR mobile camera pairing, mid-recording camera swap, and direct YouTube upload.',
    ],
    whenOther:
      'If you only work on macOS and specifically want native OS-level cursor telemetry and motion-blurred auto-zooms from mouse click hooks, Screen Studio is built natively for macOS.',
  },
  camtasia: {
    view: 'compare-camtasia',
    navLabel: 'Camtasia alternative',
    eyebrow: 'Compare · Camtasia Alternative',
    h1: 'A fast, zero-install Camtasia alternative right in your browser.',
    subtitle:
      'Camtasia is a heavy desktop suite with steep annual pricing. FSR Studio gives you instant browser recording, framing layouts, trimming, zoom keyframes, and MP4 export without a 1 GB download.',
    competitorName: 'Camtasia',
    rows: [
      { feature: 'Price', fsr: 'Free ($0)', other: 'Paid annual subscription' },
      { feature: 'Setup Time', fsr: 'Instant in browser tab', other: 'Large desktop installer' },
      { feature: 'Recording Limit', fsr: 'Unlimited', other: 'Trial watermark / time limits' },
      { feature: 'Phone Camera Pairing', fsr: 'QR Pair + Live Camera Swap', other: 'Separate mobile app' },
      { feature: 'Direct YouTube Upload', fsr: 'Safe in-browser Google OAuth', other: 'Desktop export workflow' },
      { feature: 'Local Browser Privacy', fsr: '100% IndexedDB Local Storage', other: 'Local disk project files' },
    ],
    whyFsr: [
      'Start recording in seconds on any machine without installing heavyweight software.',
      'Clean, focused editor for framing, backgrounds, trim, zoom, speed, and annotations.',
      'Free forever with no watermarks or license renewals.',
    ],
    whenOther:
      'If you need complex multi-hour enterprise video production with dozens of audio/video tracks and SCORM e-learning quizzes, Camtasia offers deep legacy timeline tooling.',
  },
  loom: {
    view: 'compare-loom',
    navLabel: 'Loom alternative',
    eyebrow: 'Compare · Loom Alternative',
    h1: 'An unlimited, cloud-free Loom alternative with zero time caps.',
    subtitle:
      'Loom caps free recordings at 5 minutes and uploads every video to their cloud servers. FSR Studio records unlimited takes locally in your browser — with a real studio editor and direct YouTube publishing.',
    competitorName: 'Loom',
    rows: [
      { feature: 'Free Recording Duration', fsr: 'Unlimited', other: '5-minute limit on Starter plan' },
      { feature: 'Video Storage & Privacy', fsr: '100% Local in Browser (Zero Cloud)', other: 'Uploaded to Loom cloud servers' },
      { feature: 'Account Required', fsr: 'No sign-up needed', other: 'Account required' },
      { feature: 'Built-in Studio Framing & Zoom', fsr: 'Layouts, Backdrops, Zoom & Borders', other: 'Basic trim only' },
      { feature: 'Mobile Phone Camera + Swap', fsr: 'QR Pair + Mid-Recording Swap', other: 'Not supported' },
      { feature: 'Direct YouTube Upload', fsr: 'Built-in Client OAuth', other: 'Download MP4 first' },
    ],
    whyFsr: [
      'Never hit a 5-minute wall or pay per seat just to record longer walkthroughs.',
      'Sensitive code, internal dashboards, and client data never leave your device.',
      'Style your recording with custom backgrounds, borders, and zoom keyframes before exporting.',
    ],
    whenOther:
      'If your team relies on hosted Loom share links with viewer comments and emoji reactions inside Slack/Notion, Loom is built around cloud link hosting.',
  },
  cap: {
    view: 'compare-cap',
    navLabel: 'FSR Studio vs Cap',
    eyebrow: 'Compare · FSR Studio vs Cap',
    h1: 'FSR Studio vs Cap: Zero-install browser studio vs desktop app.',
    subtitle:
      'Both tools value privacy and clean demos. See how FSR Studio’s zero-install browser workflow, QR phone camera swap, and direct YouTube upload compare against Cap.',
    competitorName: 'Cap',
    rows: [
      { feature: 'Runtime & Installs', fsr: '100% Browser-Based (No Install)', other: 'Desktop app download required' },
      { feature: 'Recording Limits', fsr: 'Unlimited & Free', other: 'Free local; cloud share limits' },
      { feature: 'Phone-as-Webcam + Live Swap', fsr: 'QR Pair + Mid-Recording Swap', other: 'Not built in' },
      { feature: 'Studio Framing & Borders', fsr: '4 Layouts + Hex Borders + Backdrops', other: 'Studio mode framing' },
      { feature: 'Direct YouTube Upload', fsr: 'Built-in Client OAuth', other: 'Manual export & upload' },
      { feature: 'Works on Chromebooks / Locked PCs', fsr: 'Yes — runs in Chrome/Edge/Firefox', other: 'Requires install permissions' },
    ],
    whyFsr: [
      'Works immediately on locked-down work laptops, Chromebooks, or any browser with zero install permissions.',
      'Pair your phone via QR code and swap cameras mid-recording without stopping.',
      'Upload finished videos directly to YouTube using client-side Google OAuth.',
    ],
    whenOther:
      'If you prefer a native desktop binary and want Cap’s hosted shareable cloud links, Cap’s desktop app is a solid open-source option.',
  },
  obs: {
    view: 'compare-obs',
    navLabel: 'FSR Studio vs OBS Studio',
    eyebrow: 'Compare · FSR Studio vs OBS Studio',
    h1: 'FSR Studio vs OBS Studio: Instant polished demos vs broadcast rig.',
    subtitle:
      'OBS Studio is unmatched for multi-scene live streaming, but takes time to configure and has no built-in editor. FSR Studio lets you record, frame, zoom, and export in one browser tab.',
    competitorName: 'OBS Studio',
    rows: [
      { feature: 'Setup & Learning Curve', fsr: 'Ready in 1 click in browser', other: 'Scenes, sources & encoder setup' },
      { feature: 'Built-in Video Editor', fsr: 'Trim, Zoom, Speed, Backdrops & Notes', other: 'None (recording only)' },
      { feature: 'Framing & Backgrounds', fsr: 'End-to-End, Corner, Spaced, Beside', other: 'Manual canvas scene building' },
      { feature: 'Mobile Phone Camera + Swap', fsr: 'Built-in QR Pair + Live Swap', other: 'Requires third-party plugins' },
      { feature: 'Direct YouTube Video Upload', fsr: 'Built-in Client OAuth', other: 'Live RTMP stream / manual upload' },
      { feature: 'Installation', fsr: 'Zero installs', other: 'Desktop installer required' },
    ],
    whyFsr: [
      'Go from opening the tab to a framed, trimmed, zoomed MP4 in minutes — no scene configuration.',
      'Built-in non-destructive Studio Editor eliminates the need for a separate editing app.',
      'Native QR phone camera pairing and live mid-take camera swap out of the box.',
    ],
    whenOther:
      'If you are live-streaming to Twitch/YouTube with multi-camera RTMP feeds, VST audio plugins, and complex hardware capture cards, OBS Studio is the industry standard.',
  },
};

const ALL_COMPARES: CompareSlug[] = ['screen-studio', 'camtasia', 'loom', 'cap', 'obs'];

export const ComparePage: React.FC<ComparePageProps> = ({
  competitor,
  onOpenStudio,
  onNavigate,
}) => {
  const data = COMPARE_DATA[competitor];

  return (
    <div className="min-h-[calc(100vh-3rem)] bg-[#F8FAFC] dark:bg-[#161A22] text-slate-900 dark:text-zinc-100 py-10 sm:py-14 px-4 sm:px-6 lg:px-8">
      <div className="max-w-5xl mx-auto space-y-10">
        {/* Header */}
        <header className="space-y-4">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#D90000]">
            {data.eyebrow}
          </span>
          <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-extrabold tracking-tight leading-[1.12] text-slate-900 dark:text-white max-w-3xl">
            {data.h1}
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-zinc-400 max-w-3xl leading-relaxed">
            {data.subtitle}
          </p>

          <div className="pt-1 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onOpenStudio}
              className="px-6 py-2.5 rounded-full bg-[#D90000] hover:bg-[#B80000] text-white text-xs sm:text-sm font-bold shadow-xs transition-all cursor-pointer active:scale-[0.98]"
            >
              Open Screen + Camera Studio →
            </button>
            <button
              type="button"
              onClick={() => {
                onNavigate('faq');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="px-4 py-2.5 rounded-full bg-white dark:bg-[#1E2430] border border-slate-200 dark:border-white/15 text-xs sm:text-sm font-semibold text-slate-800 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-[#252C3B] transition-all cursor-pointer"
            >
              Read FAQ & Guide
            </button>
          </div>
        </header>

        {/* Side-by-Side Comparison Table */}
        <div className="overflow-x-auto rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#1B202B] shadow-xs">
          <table className="w-full text-left border-collapse text-xs sm:text-sm">
            <thead>
              <tr className="bg-slate-50 dark:bg-[#131720] border-b border-slate-200 dark:border-white/10">
                <th className="py-3.5 px-5 font-bold text-slate-900 dark:text-white">Feature</th>
                <th className="py-3.5 px-5 font-bold text-[#D90000] dark:text-red-400">
                  FSR Studio
                </th>
                <th className="py-3.5 px-5 font-semibold text-slate-600 dark:text-zinc-400">
                  {data.competitorName}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/70 dark:divide-white/10">
              {data.rows.map((row) => (
                <tr key={row.feature} className="hover:bg-slate-50/70 dark:hover:bg-white/[0.02]">
                  <td className="py-3.5 px-5 font-semibold text-slate-900 dark:text-white">
                    {row.feature}
                  </td>
                  <td className="py-3.5 px-5 font-semibold text-emerald-700 dark:text-emerald-400">
                    {row.fsr}
                  </td>
                  <td className="py-3.5 px-5 text-slate-600 dark:text-zinc-400">{row.other}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Honest Trade-Off Breakdown */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#1B202B] p-6 space-y-3">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              Why choose FSR Studio
            </h2>
            <ul className="space-y-2 text-sm text-slate-600 dark:text-zinc-300 list-disc list-inside">
              {data.whyFsr.map((point) => (
                <li key={point} className="leading-relaxed">
                  {point}
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-2xl border border-slate-200/90 dark:border-white/10 bg-white dark:bg-[#1B202B] p-6 space-y-3">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              When {data.competitorName} might fit better
            </h2>
            <p className="text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              {data.whenOther}
            </p>
          </div>
        </div>

        {/* Cross-links to Other Comparisons */}
        <div className="pt-4 border-t border-slate-200/80 dark:border-white/10 flex flex-wrap items-center gap-2.5">
          <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400 mr-1">
            More comparisons:
          </span>
          {ALL_COMPARES.filter((slug) => slug !== competitor).map((slug) => {
            const item = COMPARE_DATA[slug];
            return (
              <button
                key={slug}
                type="button"
                onClick={() => {
                  onNavigate(item.view);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="px-3 py-1.5 rounded-full bg-white dark:bg-[#1E2430] border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-zinc-300 hover:border-[#D90000] hover:text-[#D90000] transition-colors cursor-pointer"
              >
                {item.navLabel}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
