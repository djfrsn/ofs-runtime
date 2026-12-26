import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";
import { TAGS } from "./quality/test-groups.ts";
import { ShardsByTime } from "./test/browser/shards.ts";

// The tests run in UTC on every machine. Set here, in the process that starts the workers, which
// inherit it.
process.env["TZ"] = "UTC";

/**
 * How many files run at once. Each has a server and a browser of its own, about two processors' work.
 * The implementer's checkpoint says how many it wants (quality/checkpoint.ts). It is no flag of
 * Vitest's: that would hold for the files of `ALONE` too.
 */
const WORKERS =
  Number(process.env["OFS_BROWSER_WORKERS"]) ||
  Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)));

/**
 * The files that run one at a time, after the others: those that use the system's one clipboard, one
 * that holds measured time against a limit, and one that records a page in real time. A file whose
 * assertion depends on nothing else running belongs here; one that is only slow does not.
 */
const ALONE = [
  "test/browser/next/controls-keyboard.test.ts",
  "test/browser/next/load.test.ts",
  "test/browser/next/task-fixes.test.ts",
  "test/browser/next/walkthrough.test.ts",
];

const NOT_OURS = ["node_modules/**", "dist/**", ".claude/**"];

/** What both projects run with. */
const shared = {
  tags: TAGS,
  // As in `npm test`: no test may touch the machine's default $OFS_HOME, and none may see the
  // agent markers of the shell that runs the suite.
  setupFiles: [
    "test/helpers/no-default-home.ts",
    "test/helpers/no-agent-markers.ts",
  ],
  testTimeout: 60_000,
  hookTimeout: 120_000,
};

// The control room in a real browser (`npm run test:browser`, which builds first: the page is
// served from dist/app/page). Not part of `npm test`. The browser: OFS_UI_BROWSER, default
// `chrome` (the installed Google Chrome); CI sets `chromium` (Playwright's own build).
export default defineConfig({
  test: {
    include: ["test/browser/**/*.test.ts"],
    tags: TAGS,
    projects: [
      {
        extends: false,
        test: {
          ...shared,
          name: "browser",
          include: ["test/browser/**/*.test.ts"],
          exclude: [...NOT_OURS, ...ALONE],
          maxWorkers: WORKERS,
          sequence: { groupOrder: 0 },
        },
      },
      {
        extends: false,
        test: {
          ...shared,
          name: "browser, alone",
          include: ALONE,
          exclude: NOT_OURS,
          maxWorkers: 1,
          sequence: { groupOrder: 1 },
        },
      },
    ],
    // Once per run.
    globalSetup: ["test/helpers/global-setup.ts"],
    // With `--shard` (CI spreads the suite over runners) the files are dealt by the time each
    // took there, not by a hash of their names.
    sequence: { sequencer: ShardsByTime },
  },
});
