import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { reactRouter } from '@react-router/dev/vite';
import { reactRouterHonoServer } from 'react-router-hono-server/dev';
import { defineConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import { paraglide } from './paraglide.options.ts';

export default defineConfig({
  build: {
    manifest: true,
    cssMinify: 'lightningcss',
  },
  plugins: [
    // Messages (messages/<locale>.json) compile to typed functions in app/paraglide.
    paraglideVitePlugin(paraglide),
    reactRouter(),
    reactRouterHonoServer(),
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
  resolve: { tsconfigPaths: true },
  server: { port: 3000 },
});
