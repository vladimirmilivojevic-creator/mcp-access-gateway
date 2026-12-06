import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/main.ts', 'src/index.ts'],
      thresholds: { lines: 85, statements: 85, functions: 85, branches: 75 },
      reporter: ['text-summary', 'json-summary'],
    },
  },
});
