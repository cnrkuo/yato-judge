import { defineConfig } from 'vitest/config';

// Runs every package's tests as one run, for one coverage report.
export default defineConfig({
  test: {
    projects: ['apps/*', 'packages/*'],
    coverage: {
      provider: 'v8',
      include: [
        'apps/api/src/**/*.ts',
        'apps/web/app/**/*.{ts,tsx}',
        'packages/contract/src/**/*.ts',
        'packages/docs-sync/src/**/*.ts',
      ],
      exclude: ['**/*.test.{ts,tsx}', 'apps/api/src/testing/**', 'apps/web/app/testing/**'],
      reporter: ['text-summary', 'html', 'lcov'],
      reportsDirectory: 'coverage/node',
      // Just below the coverage on 2026-12-10; raise them as tests are added.
      thresholds: { statements: 84, branches: 84, functions: 80, lines: 85 },
    },
  },
});
