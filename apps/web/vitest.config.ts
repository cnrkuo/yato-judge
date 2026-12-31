import { paraglideVitePlugin } from '@inlang/paraglide-js';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { paraglide } from './paraglide.options.ts';

/** The stylesheet that UnoCSS writes in a build, which the root imports: empty, as tests look at no styles. */
const emptyUnoCss: Plugin = {
  name: 'yato:empty-uno-css',
  resolveId: (id) => (id === 'virtual:uno.css' ? '\0uno' : undefined),
  load: (id) => (id === '\0uno' ? '' : undefined),
};

export default defineConfig({
  // The messages, as in vite.config.ts: modules under test call them.
  plugins: [paraglideVitePlugin(paraglide), emptyUnoCss],
  resolve: { tsconfigPaths: true },
});
