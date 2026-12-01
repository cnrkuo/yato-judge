import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  // The messages, as in vite.config.ts: modules under test call them.
  plugins: [
    paraglideVitePlugin({
      project: './project.inlang',
      outdir: './app/paraglide',
      strategy: ['custom-site', 'baseLocale'],
    }),
  ],
  resolve: { tsconfigPaths: true },
});
