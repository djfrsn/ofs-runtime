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
    // The floor of `npm run test:coverage` (docs/quality.md). The page's own code under
    // src/ui/web runs in a browser and is covered by `npm run test:browser`, not here.
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: ["src/ui/web/**"],
      reporter: ["text-summary", "json-summary"],
      thresholds: {
        branches: 80,
        functions: 90,
        lines: 90,
        statements: 90,
      },
    },
  },
});
