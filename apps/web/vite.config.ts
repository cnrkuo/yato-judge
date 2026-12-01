import { paraglideVitePlugin } from '@inlang/paraglide-js';
import { reactRouter } from '@react-router/dev/vite';
import { reactRouterHonoServer } from 'react-router-hono-server/dev';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    manifest: true,
    cssMinify: 'lightningcss',
    // rollupOptions: {
    //   plugins: [
    //     corejsPlugin({
    //       targets: ['baseline widely available', 'Firefox ESR'],
    //       exclude: [/^esnext\./],
    //     }),
    //   ],
    // },
  },
  plugins: [
    // Messages (messages/<locale>.json) compile to typed functions in
    // app/paraglide; `pnpm i18n` does the same for typecheck and tests.
    paraglideVitePlugin({
      project: './project.inlang',
      outdir: './app/paraglide',
      // One language for the whole site, chosen by administrators (lib/locale).
      strategy: ['custom-site', 'baseLocale'],
    }),
    reactRouter(),
    reactRouterHonoServer(),
  ],
  resolve: { tsconfigPaths: true },
  server: { port: 3000 },
});
