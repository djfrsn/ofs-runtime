import { defineConfig } from 'vitest/config';

// The control room in a real browser (`npm run test:browser`, which builds first: the page is
// served from dist/ui/web). Not part of `npm test`. The browser: OFS_UI_BROWSER, default
// `chrome` (the installed Google Chrome); CI sets `chromium` (Playwright's own build).
export default defineConfig({
  test: {
    include: ['test/browser/**/*.test.ts'],
    exclude: ['node_modules/**', 'dist/**', '.claude/**'],
    // As in `npm test`: no test may touch the machine's default $OFS_HOME.
    setupFiles: ['test/helpers/no-default-home.ts'],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
