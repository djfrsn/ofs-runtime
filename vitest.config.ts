import { availableParallelism } from "node:os";
import { defineConfig } from "vitest/config";
import { shardsByTime } from "./test/helpers/shards-by-time.ts";

// The tests run in UTC on every machine. Set here, in the process that starts the workers, which
// inherit it, as do the programs a test starts with its own environment.
process.env["TZ"] = "UTC";

/**
 * How many test files run at the same time (one worker process each). The default is one per
 * core, and the files of this suite run git, the built CLI and whole fixture homes: on a machine
 * with many cores that also runs a runtime process beside the suite, a few dozen of them at once
 * only fight for the machine — the wall time is decided by a handful of long files — and a worker
 * the pool kills while it starts fails the whole run. A runner with fewer cores than the cap keeps
 * one worker per core, so CI runs as it did.
 *
 * Measured on a 30-core macOS machine, the whole suite: 10 workers 30 s, 20 workers 28 s, 28
 * workers 28 s. The time past 10 is the longest file (`test/harness/turn-limits.test.ts`, 23 s of
 * real timers a test waits out), and the sum of the files' own times doubles, so the cap stays.
 * Before the shared fake `gh` (380) the same runs took 72 s, 69 s and 68 s.
 */
const MAX_WORKERS = Math.max(2, Math.min(availableParallelism(), 10));

/** What every project of this suite runs with. */
const shared = {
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
    "test/helpers/count-spawns.ts",
    // Starts the tests' clock at `OFS_TEST_NOW` when that is set, and does nothing otherwise.
    "test/helpers/start-clock.ts",
  ],
  // A limit finds a test that hangs; it is not a measure of speed. The Windows job starts a
  // process several times slower than Linux, and a loaded machine does too, and tests that
  // run git and the built CLI went past 20 s there while passing.
  // On Windows a test that builds a whole fixture went past 60 s once in a run of 7 minutes.
  testTimeout: process.platform === "win32" ? 180_000 : 60_000,
  // A hook that builds a git repository commit by commit takes over the default 10 s on a
  // slow runner (the Windows job) and under load; it guards nothing a longer limit loses.
  hookTimeout: process.platform === "win32" ? 180_000 : 60_000,
  // The pool reads this from the project and not from the root.
  maxWorkers: MAX_WORKERS,
};

/**
 * Where to write Vitest's JSON report as well, when a path is given: the report the time budget
 * reads (quality/time.ts). `npm run check` cannot pass a flag through to the test run, so CI sets
 * this instead. The other reporters are the ones a run has without it.
 */
const REPORT = process.env["OFS_TEST_REPORT"];
const reporting =
  REPORT === undefined || REPORT === ""
    ? {}
    : {
        reporters: [
          "default",
          ...(process.env["GITHUB_ACTIONS"] === "true"
            ? ["github-actions"]
            : []),
          "json",
        ],
        outputFile: { json: REPORT },
      };

// Deterministic tests only. Tests that call a real model live in test/real and
// run with `npm run test:real` (never in CI). Browser tests live in test/browser and run
// with `npm run test:browser` (vitest.browser.config.ts).
export default defineConfig({
  test: {
    // For Knip, which without it would take the tests of ui/ and app/ for this suite's. A project
    // that extended this configuration would add it to its own list and run every test, so none
    // does (`extends: false`; test/quality/projects.test.ts checks the lists).
    include: ["test/**/*.test.ts"],
    projects: [
      {
        extends: false,
        test: { ...shared, name: "suite", include: ["test/**/*.test.ts"] },
      },
      {
        extends: false,
        // The control room's server tests once more, against the server of `ofs ui --next`
        // (`startUiServer` in test/ui/helpers.ts). Two files are not tests of a server: one is of
        // the command, one reads the source.
        test: {
          ...shared,
          name: "next-server",
          include: ["test/ui/**/*.test.ts"],
          exclude: [
            ...shared.exclude,
            "test/ui/cli.test.ts",
            "test/ui/imports.test.ts",
          ],
          env: { OFS_TEST_UI_SERVER: "next" },
        },
      },
    ],
    ...reporting,
    // Once per run, for both projects.
    globalSetup: ["test/helpers/global-setup.ts"],
    // With `--shard` (CI spreads the suite over runners) the files are dealt by the time each
    // took on that system's runners, not by a hash of their names (docs/quality.md).
    sequence: {
      sequencer: shardsByTime(
        new URL(
          process.platform === "win32"
            ? "./test/weights/windows.json"
            : "./test/weights/linux.json",
          import.meta.url,
        ),
      ),
    },
    // The floor of `npm run test:coverage` (docs/quality.md). Each page has its own, in ui/ and app/.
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
