import type { ActiveView } from '../types';

export const SITE_ORIGIN = 'https://freescreenrecord.com';

export interface RouteSeoMeta {
  path: string;
  title: string;
  description: string;
  robots?: string;
}

export const HOME_SEO_META: RouteSeoMeta = {
  path: '/',
  title: 'Free Online Screen Recorder — No Watermark | FSR Studio',
  description:
    'Free online screen recorder & desktop sound recorder. Capture screen, webcam PIP, and system audio in MP4 with no watermark and 100% browser privacy.',
  robots: 'index, follow',
};

export const ROUTE_SEO_META: Record<Exclude<ActiveView, 'studio'>, RouteSeoMeta> = {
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

const ALIAS_MAP: Record<string, ActiveView> = {
  'about-us': 'about',
  'privacy-policy': 'privacy',
  'terms-conditions': 'terms',
  'terms-of-service': 'terms',
  'contact-us': 'contact',
  documentation: 'docs',
  status: 'services',
  recordings: 'library',
  faqs: 'faq',
  changelog: 'updates',
  'whats-new': 'updates',
  'screen-studio-alternative': 'compare-screen-studio',
  'compare/screen-studio': 'compare-screen-studio',
  'camtasia-alternative': 'compare-camtasia',
  'compare/camtasia': 'compare-camtasia',
  'loom-alternative': 'compare-loom',
  'compare/loom': 'compare-loom',
  'fsr-studio-vs-cap': 'compare-cap',
  'compare/cap': 'compare-cap',
  'fsr-studio-vs-obs-studio': 'compare-obs',
  'compare/obs': 'compare-obs',
};

export function normalizeRequestedView(raw: string): ActiveView | null {
  const cleaned = raw.replace(/^\/+|\/+$/g, '').toLowerCase();
  if (!cleaned) return 'studio';
  const mapped = ALIAS_MAP[cleaned] || cleaned;
  if (mapped === 'studio') return 'studio';
  if (mapped in ROUTE_SEO_META) return mapped as ActiveView;
  return null;
}

/**
 * Resolves a legacy ?view=... or ?lang=en URL to its clean canonical redirect target,
 * returning null if no redirect should occur (e.g. unrelated query params).
 */
export function resolveLegacyRedirectUrl(requestUrl: string): string | null {
  let url: URL;
  try {
    url = new URL(requestUrl);
  } catch {
    return null;
  }

  const viewParam = url.searchParams.get('view');
  if (viewParam !== null) {
    const resolved = normalizeRequestedView(viewParam);
    if (!resolved || resolved === '404' || resolved === '500') {
      return null;
    }
    const targetPath = resolved === 'studio' ? '/' : ROUTE_SEO_META[resolved].path;
    const next = new URL(url.toString());
    next.pathname = targetPath;
    next.searchParams.delete('view');
    if (resolved !== 'studio' || next.searchParams.get('lang') === 'en') {
      next.searchParams.delete('lang');
    }
    const targetStr = next.toString();
    return targetStr !== url.toString() ? targetStr : null;
  }

  // Normalize /?lang=en -> / so English alternate & canonical agree
  if (url.pathname === '/' && url.searchParams.get('lang') === 'en') {
    const next = new URL(url.toString());
    next.searchParams.delete('lang');
    const targetStr = next.toString();
    return targetStr !== url.toString() ? targetStr : null;
  }

  return null;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Rewrites the built SPA index.html <head> metadata for a specific static route.
 */
export function injectRouteSeoMeta(baseHtml: string, meta: RouteSeoMeta): string {
  const canonicalUrl = `${SITE_ORIGIN}${meta.path}`;
  const robots = meta.robots || 'index, follow';
  const safeTitle = escapeHtmlAttr(meta.title);
  const safeDesc = escapeHtmlAttr(meta.description);
  const safeCanonical = escapeHtmlAttr(canonicalUrl);
  const safeRobots = escapeHtmlAttr(robots);

  let html = baseHtml;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${safeDesc}" />`
  );
  html = html.replace(
    /<meta\s+name="robots"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="robots" content="${safeRobots}" />`
  );
  html = html.replace(
    /<link\s+rel="canonical"\s+href="[^"]*"\s*\/?>/i,
    `<link rel="canonical" href="${safeCanonical}" />`
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${safeTitle}" />`
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${safeDesc}" />`
  );
  html = html.replace(
    /<meta\s+property="og:url"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:url" content="${safeCanonical}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${safeTitle}" />`
  );
  html = html.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${safeDesc}" />`
  );

  // Strip homepage-only ?lang= hreflang alternates from subpages that have no translated URL variants
  if (meta.path !== '/') {
    html = html.replace(/\s*<!--\s*Multilingual SEO \/ Hreflang Tags\s*-->\s*/i, '\n');
    html = html.replace(/\s*<link\s+rel="alternate"\s+hreflang="[^"]*"\s+href="[^"]*"\s*\/?>/gi, '');
  }

  return html;
}
