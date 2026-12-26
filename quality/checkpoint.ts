/**
 * The check behind each turn of the implementer (the stage `implement` in factory/factory.yaml):
 * the quick check of the delivery (types, format, pins and the tests that hold the whole repository
 * to a rule), then the tests the change can affect, and the browser tests of a page it changes. No
 * whole suite and no coverage: the whole gate runs once, at the landing, and the rest after it.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import {
  browserTestsOf,
  changedFiles,
  type Package,
  testsReaching,
} from "./moved-tests.ts";

/** How many test files run at once: with it the check fits the weight factory.yaml gives it. */
const WORKERS = "--maxWorkers=4";

function npm(...args: string[]): void {
  const ran = spawnSync("npm", args, {
    stdio: "inherit",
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

// The base the runtime's log holds; for a run by hand, where the branch left main.
const base =
  process.env["OFS_TASK_BASE"] ||
  git("merge-base", "HEAD", "origin/main").trim();
const changed = changedFiles(process.cwd(), base);

npm("run", "check:delivery");

const listed = ["--cached", "--others", "--exclude-standard"];
const sources = [
  ...new Set(git("ls-files", "-z", ...listed, "--").split("\0")),
].filter((file) => /\.[cm]?[jt]sx?$/.test(file) && existsSync(file));
const tests = testsReaching(
  new Map(sources.map((file) => [file, readFileSync(file, "utf8")])),
  changed,
);
for (const name of [".", "app"] as const) {
  const files = tests[name].map((file) =>
    name === "." ? file : file.slice(name.length + 1),
  );
  if (files.length > 0)
    npm(...inPackage(name), "test", "--", WORKERS, ...files);
}

// The script builds the page first: they read it as it was built.
const inBrowser = browserTestsOf(sources, changed);
if (inBrowser.length > 0) npm("run", "test:browser", "--", ...inBrowser);

const count = tests["."].length + tests.app.length;
console.log(
  `the checkpoint passed: the quick check, ${count} test files near the ${changed.length} changed files, and ${inBrowser.length} browser test files of the pages they change; the landing runs the whole gate`,
);
