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
      exclude: [
        '**/*.test.{ts,tsx}',
        'apps/api/src/testing/**',
        'apps/web/app/testing/**',
        // Paraglide writes this from the messages while building.
        'apps/web/app/paraglide/**',
      ],
      reporter: ['text-summary', 'html', 'lcov'],
      reportsDirectory: 'coverage/node',
      // Just below the coverage on 2026-12-11; raise them as tests are added.
      thresholds: { statements: 85, branches: 84, functions: 81, lines: 86 },
    },
  },
});
