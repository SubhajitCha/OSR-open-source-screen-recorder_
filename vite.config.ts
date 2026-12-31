import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {defineConfig} from 'vite';
import {injectRouteSeoMeta, ROUTE_SEO_META} from './src/seo/routes';
import {CompareLandingRoute, compareSlugFromPath} from './src/seo/CompareLandingRoute';

const excludeLargeOrtWasmPlugin = () => ({
  name: 'exclude-large-ort-wasm',
  generateBundle(_options: unknown, bundle: Record<string, unknown>) {
    for (const fileName of Object.keys(bundle)) {
      if (/ort-wasm.*\.wasm$/.test(fileName)) {
        delete bundle[fileName];
      }
    }
  },
});

const generateStaticRouteHtmlPlugin = () => ({
  name: 'generate-static-route-html',
  closeBundle() {
    const distDir = path.resolve(__dirname, 'dist');
    const baseHtmlPath = path.join(distDir, 'index.html');
    if (!fs.existsSync(baseHtmlPath)) return;

    const baseHtml = fs.readFileSync(baseHtmlPath, 'utf-8');
    const seenPaths = new Set<string>(['/']);

    for (const meta of Object.values(ROUTE_SEO_META)) {
      if (!meta.path || meta.path === '/' || seenPaths.has(meta.path)) continue;
      seenPaths.add(meta.path);

      const routeDir = path.join(distDir, meta.path.replace(/^\/+/, ''));
      fs.mkdirSync(routeDir, {recursive: true});
      let routeHtml = injectRouteSeoMeta(baseHtml, meta);
      const compareSlug = compareSlugFromPath(meta.path);
      if (compareSlug) {
        const renderedRoute = renderToStaticMarkup(
          React.createElement(CompareLandingRoute, { competitor: compareSlug }),
        );
        routeHtml = routeHtml.replace(
          /<div id="root">[\s\S]*?<\/div>/,
          `<div id="root">${renderedRoute}</div>`,
        );
      }
      fs.writeFileSync(path.join(routeDir, 'index.html'), routeHtml, 'utf-8');
    }
  },
});

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), excludeLargeOrtWasmPlugin(), generateStaticRouteHtmlPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
