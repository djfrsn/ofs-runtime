/**
 * Which tests a check that is not the whole one runs. The short check of a landing
 * (quality/moved-check.ts) takes those that name a changed file, the implementer's checkpoint
 * (quality/checkpoint.ts) also those that reach one through other files, and a few of the browser's. Pure functions over the texts of the files, but for the question to git.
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

/** The short browser test, with a row for each page. */
const OPENS = "test/browser/next/opens.test.ts";

/** What of the browser suite runs before a merge: whole files, and rows of the short test. */
export interface BrowserTests {
  files: string[];
  /** The pages whose row of the short test runs; all of them when the change is in what they share. */
  pages: string[] | "all";
}

/**
 * The browser tests that run before the review: those the change adds or edits, and the short one of
 * each page it touches (`app/src/pages/<page>/`), or of every page when it touches what the pages
 * are made of. Those that walk everything are chosen in `quality/walking-tests.ts`. The whole suite
 * runs after the merge.
 */
export function browserTestsOf(
  files: readonly string[],
  changed: readonly string[],
): BrowserTests {
  const source = changed.filter(
    (file) =>
      /^app\/src\/.*\.(?:tsx?|css)$/.test(file) &&
      !/\.(?:test|bench)\.tsx?$/.test(file),
  );
  const pages = source.map(
    (file) => /^app\/src\/pages\/([^/]+)\//.exec(file)?.[1],
  );
  const own = files.filter(
    (file) =>
      changed.includes(file) && /^test\/browser\/.*\.test\.ts$/.test(file),
  );
  const short = pages.length > 0 && files.includes(OPENS) ? [OPENS] : [];
  const touched = pages.filter((page) => page !== undefined);
  return {
    files: [...new Set([...own, ...short])].toSorted(),
    pages:
      touched.length < pages.length || own.includes(OPENS)
        ? "all"
        : [...new Set(touched)].toSorted(),
  };
}
