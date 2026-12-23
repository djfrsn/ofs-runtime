import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";

// The tests run in UTC on every machine. Set here, in the process that starts the workers, which
// inherit it.
process.env["TZ"] = "UTC";

// The control room in a real browser (`npm run test:browser`, which builds first: the page is
// served from dist/ui/app). Not part of `npm test`. The browser: OFS_UI_BROWSER, default
// `chrome` (the installed Google Chrome); CI sets `chromium` (Playwright's own build).
export default defineConfig({
  test: {
    include: ["test/browser/**/*.test.ts"],
    exclude: ["node_modules/**", "dist/**", ".claude/**"],
    // As in `npm test`: no test may touch the machine's default $OFS_HOME, and none may see the
    // agent markers of the shell that runs the suite.
    globalSetup: ["test/helpers/global-setup.ts"],
    setupFiles: [
      "test/helpers/no-default-home.ts",
      "test/helpers/no-agent-markers.ts",
    ],
    testTimeout: 60_000,
    hookTimeout: 120_000,
    // Keyboard and improve exercise the system clipboard. A second file can steal focus
    // or overwrite the clipboard, and load measures real latency against fixed bounds.
    fileParallelism: false,
    // Only the axe matrix opts in. Each case owns a context and unique screenshot paths.
    maxConcurrency: Math.min(
      3,
      Math.max(1, Math.floor(availableParallelism() / 2)),
    ),
  },
});
