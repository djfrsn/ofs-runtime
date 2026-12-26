/**
 * Which tests a check that is not the whole one runs. The short check of a landing
 * (quality/moved-check.ts) takes those that name a changed file, the implementer's checkpoint
 * (quality/checkpoint.ts) also those that reach one through other files, and the browser tests of a
 * changed page. Pure functions over the texts of the files, but for the question to git.
 */
import { execFileSync } from "node:child_process";
import { posix } from "node:path";

/** The packages with a suite. Paths are named from the repository's root. */
export type Package = "." | "app";

/** Test files by the package whose suite runs them. */
export interface PackageTests {
  ".": string[];
  app: string[];
}

/** A test file each suite runs by itself: not the real-model tests, nor the browser's. */
const SUITES = {
  ".": /^test\/(?!real\/|browser\/).*\.test\.ts$/,
  app: /^app\/src\/.*\.test\.tsx?$/,
} satisfies Record<Package, RegExp>;

/** A path without its ending: an import says `x.js` for `x.ts`, and `x.mjs` has `x.d.mts` beside it. */
const bare = (path: string) => path.replace(/(?:\.d)?\.[cm]?[jt]sx?$/, "");

/** Every file a text names by a relative path in quotes: an import, or `new URL("../x", ...)`. */
function named(file: string, text: string): string[] {
  return [...text.matchAll(/["'`](\.{1,2}\/[^"'`\s]+)["'`]/g)].map((found) =>
    bare(posix.join(posix.dirname(file), found[1] ?? "")),
  );
}

/** The files that are among `changed` or name one of them by a relative path. */
function touching(
  texts: ReadonlyMap<string, string>,
  changed: readonly string[],
): string[] {
  const files = new Set(changed);
  const names = new Set(
    changed.flatMap((file) => {
      const name = bare(file);
      return name.endsWith("/index") ? [name, posix.dirname(name)] : [name];
    }),
  );
  return [...texts]
    .filter(
      ([file, text]) =>
        files.has(file) || named(file, text).some((name) => names.has(name)),
    )
    .map(([file]) => file);
}

const byPackage = (files: readonly string[]): PackageTests => ({
  ".": files.filter((file) => SUITES["."].test(file)),
  app: files.filter((file) => SUITES.app.test(file)),
});

/**
 * The tests of each package that changed or name a changed file themselves. A test that reaches a
 * changed file through another module is not among them.
 */
export const testsNaming = (
  texts: ReadonlyMap<string, string>,
  changed: readonly string[],
): PackageTests => byPackage(touching(texts, changed));

/** Past this many test files the ones further from the change are left to the landing. */
const REACHED = 60;

/**
 * The tests that reach a changed file, the nearest first: those that name one, then those that name
 * a file that names one, and so on for as long as they are at most `REACHED` together. Every import
 * followed to its end is most of the suite. `texts` holds the sources and the tests.
 */
export function testsReaching(
  texts: ReadonlyMap<string, string>,
  changed: readonly string[],
): PackageTests {
  let reached = new Set([...changed, ...touching(texts, changed)]);
  let tests = byPackage([...reached].filter((file) => texts.has(file)));
  for (;;) {
    const next = new Set([...reached, ...touching(texts, [...reached])]);
    const further = byPackage([...next].filter((file) => texts.has(file)));
    const many = further["."].length + further.app.length > REACHED;
    if (many || next.size === reached.size) return tests;
    tests = further;
    reached = next;
  }
}

/**
 * The files that differ from `base`, a commit: committed, uncommitted and untracked, and both sides
 * of a rename. Without a base nothing can be said, which is an error.
 */
export function changedFiles(cwd: string, base: string): string[] {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(base))
    throw new Error(
      "OFS_TASK_BASE is not a commit, so what changed is not known",
    );
  const git = (...args: string[]) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    })
      .split("\0")
      .filter(Boolean);
  return [
    ...new Set([
      ...git("diff", "--name-only", "--no-renames", "-z", base, "--"),
      ...git("ls-files", "--others", "--exclude-standard", "-z"),
    ]),
  ];
}

/**
 * The browser tests of a page that do not begin with its name. `test/quality/checkpoint.test.ts` fails
 * for a file that no page has and that is not said there to be of no single page.
 */
const ALSO = new Map([
  ["automations", ["loop-new"]],
  ["benchmarks", ["act-bench", "measure-pages", "measure-pages-live"]],
  ["blueprint", ["checkpoints"]],
  [
    "dashboard",
    [
      "act-task",
      "loading-line",
      "looks-finished",
      "plans",
      "pull-mark",
      "runner-act",
      "titles",
    ],
  ],
  ["improvement", ["act-improve", "loading-line", "titles"]],
  ["inbox", ["pull-mark"]],
  ["metrics", ["dashboard-numbers", "loading-line", "pull-request-outcomes"]],
  ["new-task", ["act", "drafts"]],
  ["scorers", ["measure-pages", "measure-pages-live"]],
  ["settings", ["contributions"]],
  [
    "task",
    [
      "act",
      "act-run-to",
      "act-task",
      "checkpoints",
      "closed-gates",
      "contributions",
      "drafts",
      "guarantees",
      "looks-finished",
      "now-card",
      "path",
      "pull-request-outcomes",
    ],
  ],
  [
    "tasks",
    [
      "contributions",
      "guarantees",
      "looks-finished",
      "now-card",
      "plans",
      "pull-mark",
      "running-tasks",
      "titles",
    ],
  ],
]);
const BROWSER_TEST = /^test\/browser\/next\/(.+)\.test\.ts$/;

/** The browser tests of a page: those named after it, as `task-visit.test.ts` is, and those above. */
export const browserTestsOfPage = (
  files: readonly string[],
  page: string,
): string[] =>
  files.filter((file) => {
    const name = BROWSER_TEST.exec(file)?.[1];
    return (
      name !== undefined &&
      (name === page ||
        name.startsWith(`${page}-`) ||
        ALSO.get(page)?.includes(name))
    );
  });

/**
 * The browser tests that run before the review: those of each page the change touches
 * (`app/src/pages/<page>/`), and those it changes itself. The other pages' run after the merge.
 */
export function browserTestsOf(
  files: readonly string[],
  changed: readonly string[],
): string[] {
  const pages = changed.flatMap(
    (file) => /^app\/src\/pages\/([^/]+)\//.exec(file)?.[1] ?? [],
  );
  const own = files.filter(
    (file) =>
      changed.includes(file) && /^test\/browser\/.*\.test\.ts$/.test(file),
  );
  return [
    ...new Set([
      ...pages.flatMap((page) => browserTestsOfPage(files, page)),
      ...own,
    ]),
  ].toSorted();
}
