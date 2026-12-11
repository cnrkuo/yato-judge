import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { defineConfig } from 'vitest/config';
import { paraglide } from './paraglide.options.ts';

export default defineConfig({
  // The messages, as in vite.config.ts: modules under test call them.
  plugins: [paraglideVitePlugin(paraglide)],
  resolve: { tsconfigPaths: true },
});
