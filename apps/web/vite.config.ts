import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { reactRouter } from '@react-router/dev/vite';
import { vanillaExtractPlugin } from '@vanilla-extract/vite-plugin';
import { reactRouterHonoServer } from 'react-router-hono-server/dev';
import UnoCSS from 'unocss/vite';
import { defineConfig, type Plugin } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import { paraglide } from './paraglide.options.ts';

/** The pages a whole class opens at the same time, on lab computers and phones. */
const LIGHT_PAGES = [
  ...['root', 'home', 'login', 'register', 'about', 'user'],
  ...['problems', 'problem', 'submissions', 'submission'],
  ...['contests', 'contest', 'contest-scoreboard', 'boards', 'board'],
];
/**
 * Libraries those pages can do without: the contract's schemas and the larger
 * part of Base UI, which places its menus, selects and comboboxes, take longer
 * to start than the pages do; the date library is only for the forms' dates.
 */
const HEAVY_LIBRARIES = ['arktype', '@floating-ui/react-dom', 'date-fns', '@date-fns/tz'];

/**
 * Fails the build when a light page loads a heavy library, itself or through
 * anything it imports. The usual cause is one import too many in the UI kit
 * or in lib/: import the library where it is needed, or load it on demand
 * with `import()`.
 */
function lightPages(): Plugin {
  return {
    name: 'yato:light-pages',
    applyToEnvironment: ({ name }) => name === 'client',
    generateBundle(_options, bundle) {
      const check = (page: string, file: string, seen: Set<string>) => {
        const chunk = bundle[file];
        if (chunk?.type !== 'chunk' || seen.has(file)) return;
        seen.add(file);
        for (const library of HEAVY_LIBRARIES) {
          if (chunk.moduleIds.some((id) => id.includes(`/node_modules/${library}/`)))
            this.error(`The page "${page}" loads ${library}, through ${file}`);
        }
        for (const imported of chunk.imports) check(page, imported, seen);
      };
      const entries = Object.values(bundle).flatMap((file) => (file.type === 'chunk' && file.isEntry ? [file] : []));
      for (const page of LIGHT_PAGES) {
        const entry = entries.find((chunk) => chunk.facadeModuleId?.includes(`/${page}.tsx?`));
        if (!entry) this.error(`There is no page "${page}" to check`);
        check(page, entry.fileName, new Set());
      }
    },
  };
}

export default defineConfig({
  build: {
    manifest: true,
    cssMinify: 'lightningcss',
    // Fonts stay files of their own, however small: inside the stylesheet every
    // visitor would wait for them, and most are for scripts a page never shows.
    assetsInlineLimit: (file) => (/\.woff2$/.test(file) ? false : undefined),
    // One stylesheet for every .css.ts file. Otherwise each page brings files
    // of its own, and which of two rules comes last would depend on the pages
    // a visitor has been to.
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'styles', test: /\.css\.ts/ }] } } },
  },
  plugins: [
    // Messages (messages/<locale>.json) compile to typed functions in app/paraglide.
    paraglideVitePlugin(paraglide),
    // Utilities from uno.config.ts, served as virtual:uno.css (imported in app/root.tsx).
    UnoCSS(),
    // The styles next to their components (*.css.ts) become a stylesheet and class names.
    vanillaExtractPlugin(),
    reactRouter(),
    lightPages(),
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
