import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { HOME_SEO_META, ROUTE_SEO_META, SITE_ORIGIN, resolveLegacyRedirectUrl } from '../routes';

function checkHtml(filePath: string, expectedPath: string, expectedTitle: string, expectedRobots = 'index, follow') {
  assert.ok(fs.existsSync(filePath), `Missing built HTML: ${filePath}`);
  const html = fs.readFileSync(filePath, 'utf-8');

  const canonicalMatches = [...html.matchAll(/<link\s+rel="canonical"\s+href="([^"]+)"\s*\/?>/gi)];
  assert.equal(canonicalMatches.length, 1, `Expected exactly 1 canonical in ${filePath}, got ${canonicalMatches.length}`);
  assert.equal(canonicalMatches[0][1], `${SITE_ORIGIN}${expectedPath}`);
  assert.ok(canonicalMatches[0][1].startsWith('https://'), 'Canonical must use HTTPS');

  const titleMatch = html.match(/<title>([^<]+)<\/title>/i);
  assert.ok(titleMatch, `Missing <title> in ${filePath}`);
  const decodedTitle = titleMatch[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"');
  assert.equal(decodedTitle, expectedTitle);

  const robotsMatch = html.match(/<meta\s+name="robots"\s+content="([^"]+)"\s*\/?>/i);
  assert.ok(robotsMatch, `Missing robots meta in ${filePath}`);
  assert.equal(robotsMatch[1], expectedRobots);

  // Ensure Vite root-relative asset URLs remain intact
  assert.ok(html.includes('/assets/'), `Expected /assets/ bundle references in ${filePath}`);

  assert.ok(
    !/hreflang=/i.test(html),
    `Do not advertise locale alternates until locale URLs have distinct canonical HTML: ${expectedPath}`,
  );
}

const distDir = path.resolve(process.cwd(), 'dist');
checkHtml(path.join(distDir, 'index.html'), '/', HOME_SEO_META.title, 'index, follow');
checkHtml(path.join(distDir, 'about', 'index.html'), '/about', ROUTE_SEO_META.about.title, 'index, follow');
checkHtml(path.join(distDir, 'docs', 'index.html'), '/docs', ROUTE_SEO_META.docs.title, 'index, follow');
checkHtml(path.join(distDir, 'privacy', 'index.html'), '/privacy', ROUTE_SEO_META.privacy.title, 'index, follow');
checkHtml(path.join(distDir, 'logbook', 'index.html'), '/logbook', ROUTE_SEO_META.logbook.title, 'noindex, follow');

// Legacy ?view= & ?lang=en redirect checks
assert.equal(resolveLegacyRedirectUrl('https://www.freescreenrecord.com/?view=about'), 'https://www.freescreenrecord.com/about');
assert.equal(resolveLegacyRedirectUrl('https://freescreenrecord.com/?view=about-us'), 'https://freescreenrecord.com/about');
assert.equal(resolveLegacyRedirectUrl('https://freescreenrecord.com/?lang=en'), 'https://freescreenrecord.com/');
assert.equal(resolveLegacyRedirectUrl('https://freescreenrecord.com/?pair=AB12CD'), null);
assert.equal(resolveLegacyRedirectUrl('https://freescreenrecord.com/?utm_source=test'), null);
assert.equal(resolveLegacyRedirectUrl('https://freescreenrecord.com/?lang=fr'), null);
assert.equal(resolveLegacyRedirectUrl('https://freescreenrecord.com/?view=unknown-xyz'), null);

// Sitemap coherence checks
const sitemap = fs.readFileSync(path.join(distDir, 'sitemap.xml'), 'utf-8');
assert.ok(sitemap.includes('<loc>https://freescreenrecord.com/about</loc>'));
for (const route of [
  '/faq',
  '/screen-studio-alternative',
  '/camtasia-alternative',
  '/loom-alternative',
  '/fsr-studio-vs-cap',
  '/fsr-studio-vs-obs-studio',
]) {
  assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}${route}</loc>`), `Sitemap must include ${route}`);
}
assert.ok(!sitemap.includes('?view='), 'Sitemap must not include legacy ?view= URLs');
assert.ok(!sitemap.includes('?lang=en'), 'Sitemap must not include ?lang=en');
assert.ok(!/hreflang=/i.test(sitemap), 'Sitemap must not advertise locale alternates until locale URLs are canonicalized');
assert.ok(!sitemap.includes('/logbook'), 'Sitemap must not include noindex /logbook');

console.log('All SEO canonical, hreflang, sitemap, and legacy redirect checks passed!');
