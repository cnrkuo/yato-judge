import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { reactRouter } from '@react-router/dev/vite';
import { reactRouterHonoServer } from 'react-router-hono-server/dev';
import UnoCSS from 'unocss/vite';
import { defineConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import { paraglide } from './paraglide.options.ts';

export default defineConfig({
  build: {
    manifest: true,
    cssMinify: 'lightningcss',
    // Fonts stay files of their own, however small: inside the stylesheet every
    // visitor would wait for them, and most are for scripts a page never shows.
    assetsInlineLimit: (file) => (/\.woff2$/.test(file) ? false : undefined),
  },
  plugins: [
    // Messages (messages/<locale>.json) compile to typed functions in app/paraglide.
    paraglideVitePlugin(paraglide),
    // Utilities from uno.config.ts, served as virtual:uno.css (imported in app/root.tsx).
    UnoCSS(),
    reactRouter(),
    // Hono's dev middleware runs before Vite's, so UnoCSS's virtual stylesheet
    // (a bare /__uno.css request, not a file) would get its 404, not the CSS.
    reactRouterHonoServer({ dev: { exclude: [/^\/__uno(?:_[^/]*)?\.css(?:\?.*)?$/] } }),
    // pdf.js fetches its character maps, standard fonts, wasm decoders and
    // ICC profiles from this site's own /pdfjs/; the CSP allows no CDN.
    viteStaticCopy({
      // stripBase drops `node_modules/pdfjs-dist/`, so each folder lands at /pdfjs/<folder>/.
      targets: [
        {
          src: 'node_modules/pdfjs-dist/{cmaps,standard_fonts,wasm,iccs}',
          dest: 'pdfjs',
          rename: { stripBase: 2 },
        },
      ],
    }),
  ],
  resolve: {
    tsconfigPaths: true,
    // pdf.js's modern build needs built-ins of the newest browsers; lab
    // computers lag behind. Its legacy build brings its own.
    alias: [
      { find: /^pdfjs-dist$/, replacement: 'pdfjs-dist/legacy/build/pdf.mjs' },
      { find: /^pdfjs-dist\/web\/pdf_viewer\.mjs$/, replacement: 'pdfjs-dist/legacy/web/pdf_viewer.mjs' },
    ],
  },
  // The unpacked C++ reference is thousands of files that never change while the server runs.
  server: { port: 3000, watch: { ignored: ['**/cppreference/dist/**'] } },
});
