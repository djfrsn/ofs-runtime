import { defineConfig } from 'vitest/config';

// Deterministic tests only. Tests that call a real model live in test/real and
// run with `npm run test:real` (never in CI).
export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    exclude: ['test/real/**', 'node_modules/**', 'dist/**', '.claude/**'],
    testTimeout: 20_000,
  },
});
