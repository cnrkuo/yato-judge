import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { vanillaExtractPlugin } from '@vanilla-extract/vite-plugin';
import { defineConfig } from 'vitest/config';
import { paraglide } from './paraglide.options.ts';

export default defineConfig({
  // The messages, as in vite.config.ts: modules under test call them.
  plugins: [paraglideVitePlugin(paraglide), vanillaExtractPlugin()],
  resolve: { tsconfigPaths: true },
  // jsdom gets the real styles of the .css.ts files, for tests that ask for them.
  test: { css: { include: [/\.vanilla\.css/] } },
});
