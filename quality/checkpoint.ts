/**
 * The check behind each turn of the implementer (the stage `implement` in factory/factory.yaml):
 * the quick check of the delivery (types, format, pins and the tests that hold the whole repository
 * to a rule), then the tests the change can affect, the browser tests it adds or edits, the short one of
 * each page it changes and those that walk everything, when it can break them
 * (quality/walking-tests.ts). No whole suite and no coverage: the whole gate runs once, at the landing, and the rest after it.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import {
  browserTestsOf,
  changedFiles,
  type Package,
  testsReaching,
} from "./moved-tests.ts";
import { branchedFrom, refusal, withoutGroup } from "./test-groups.ts";
import { walkingTestsOf } from "./walking-tests.ts";

/** How many test files run at once: with it the check fits the weight factory.yaml gives it. */
const WORKERS = "--maxWorkers=4";

/**
 * How many browser test files run at once, where the machine has two processors for each. The ones
 * that walk everything are long, and with four at once they took half as long again.
 */
const BROWSER_WORKERS = 8;

const env = { ...process.env };

function npm(...args: string[]): void {
  const ran = spawnSync("npm", args, {
    stdio: "inherit",
    env,
    shell: process.platform === "win32",
  });
  if (ran.error) throw ran.error;
  if (ran.status !== 0) process.exit(ran.status ?? 1);
}
const inPackage = (name: Package) => (name === "." ? [] : ["--prefix", name]);

function git(...args: string[]): string {
  return execFileSync("git", args, {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
}

/** What git says to a question whose answer may be no. */
const asked = (...args: string[]) =>
  spawnSync("git", args, { encoding: "utf8" });

/**
 * The commit a merge that is not committed yet takes in, when it is ahead of `base`. The runtime
 * commits after this check, so its base is still the one from before the merge, and what main
 * brought would count as the change's own.
 */
function mergedOver(base: string): string | undefined {
  const merged = asked("rev-parse", "--quiet", "--verify", "MERGE_HEAD");
  if (merged.status !== 0) return undefined;
  const commit = merged.stdout.trim();
  const ahead = asked("merge-base", "--is-ancestor", base, commit);
  return ahead.status === 0 ? commit : undefined;
}

/** The text of a file at a commit; undefined when it was not there. */
function textAt(commit: string, file: string): string | undefined {
  const shown = spawnSync("git", ["show", `${commit}:${file}`], {
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (shown.error) throw shown.error;
  return shown.status === 0 ? shown.stdout : undefined;
}

// The base the runtime's log holds; for a run by hand, where the branch left main.
const parted = process.env["OFS_TASK_BASE"] || branchedFrom(process.cwd());
if (parted === undefined) {
  console.error(
    "No base to compare with: set OFS_TASK_BASE, or fetch origin/main.",
  );
  process.exit(1);
}
const base = mergedOver(parted) ?? parted;
const changed = changedFiles(process.cwd(), base);

// First, because it takes no time (docs/quality.md, "A test file names its group").
const ungrouped = withoutGroup(process.cwd(), base) ?? [];
if (ungrouped.length > 0) {
  console.error(refusal(ungrouped));
  process.exit(1);
}

npm("run", "check:delivery");

const listed = ["--cached", "--others", "--exclude-standard"];
const sources = [
  ...new Set(git("ls-files", "-z", ...listed, "--").split("\0")),
].filter((file) => /\.[cm]?[jt]sx?$/.test(file) && existsSync(file));
const texts = new Map(
  sources.map((file) => [file, readFileSync(file, "utf8")]),
);
const tests = testsReaching(texts, changed);
for (const name of [".", "app"] as const) {
  const files = tests[name].map((file) =>
    name === "." ? file : file.slice(name.length + 1),
  );
  if (files.length > 0)
    npm(...inPackage(name), "test", "--", WORKERS, ...files);
}

// The script builds the page first: they read it as it was built.
const inBrowser = browserTestsOf(sources, changed);
if (inBrowser.pages !== "all")
  env["OFS_BROWSER_PAGES"] = inBrowser.pages.join(",");
const walking = walkingTestsOf(
  new Map(
    [...texts].filter(([file]) => /^test\/browser\/.*\.test\.ts$/.test(file)),
  ),
  changed
    .filter((file) => file.startsWith("app/src/"))
    .map((file) => ({
      file,
      before: textAt(base, file),
      after: existsSync(file) ? readFileSync(file, "utf8") : undefined,
    })),
);
const browserFiles = [...new Set([...inBrowser.files, ...walking])].toSorted();
env["OFS_BROWSER_WORKERS"] = String(
  Math.max(
    1,
    Math.min(BROWSER_WORKERS, Math.floor(availableParallelism() / 2)),
  ),
);
if (browserFiles.length > 0) npm("run", "test:browser", "--", ...browserFiles);

const count = tests["."].length + tests.app.length;
console.log(
  `the checkpoint passed: the quick check, ${count} test files near the ${changed.length} changed files, and ${browserFiles.length} browser test files; the landing runs the whole gate, and main the whole browser suite`,
);
