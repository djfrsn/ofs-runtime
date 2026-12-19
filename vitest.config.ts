import { defineConfig } from "vitest/config";

// Deterministic tests only. Tests that call a real model live in test/real and
// run with `npm run test:real` (never in CI). Browser tests live in test/browser and run
// with `npm run test:browser` (vitest.browser.config.ts).
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    exclude: [
      "test/real/**",
      "test/browser/**",
      "node_modules/**",
      "dist/**",
      ".claude/**",
    ],
    // No test may touch the machine's default $OFS_HOME, and no test may see the agent markers of
    // the shell that runs the suite: see the files.
    setupFiles: [
      "test/helpers/no-default-home.ts",
      "test/helpers/no-agent-markers.ts",
    ],
    testTimeout: 20_000,
  },
});
