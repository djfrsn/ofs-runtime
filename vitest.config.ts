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
    // A limit finds a test that hangs; it is not a measure of speed. The Windows job starts a
    // process several times slower than Linux, and a loaded machine does too, and tests that
    // run git and the built CLI went past 20 s there while passing.
    // On Windows a test that builds a whole fixture went past 60 s once in a run of 7 minutes.
    testTimeout: process.platform === "win32" ? 180_000 : 60_000,
    // A hook that builds a git repository commit by commit takes over the default 10 s on a
    // slow runner (the Windows job) and under load; it guards nothing a longer limit loses.
    hookTimeout: process.platform === "win32" ? 180_000 : 60_000,
    // The floor of `npm run test:coverage` (docs/quality.md). The page has its own floor in ui/.
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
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
