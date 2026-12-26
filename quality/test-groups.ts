/**
 * The groups of the test files (docs/quality.md, "A test file names its group"): the test files a
 * branch adds without naming one, and the files of a group. What a group is, and which one a file
 * is in, is in factory/land/groups.mjs.
 */
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
  type Group,
  GROUPS,
  groupNamed,
  groupOf,
} from "../factory/land/groups.mjs";

/** The tags as a configuration of Vitest declares them: it refuses a file with any other. */
export const TAGS = Object.entries(GROUPS).map(([name, description]) => ({
  name,
  description,
}));

const TEST_FILE = /^(?:test|app\/src)\/.*\.test\.tsx?$/;

const git = (cwd: string, ...args: string[]): string =>
  execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 16 * 1024 * 1024,
  });

/** The test files among the paths git printed with `-z`, less those that are gone. */
const testFiles = (cwd: string, printed: string): string[] =>
  printed
    .split("\0")
    .filter((file) => TEST_FILE.test(file) && existsSync(join(cwd, file)));

const untracked = ["ls-files", "--others", "--exclude-standard", "-z"];

/** The commit a branch began at when nobody says which: where it left main, as the remote has it. */
export function branchedFrom(cwd: string): string | undefined {
  try {
    return git(cwd, "merge-base", "HEAD", "origin/main").trim();
  } catch {
    return undefined;
  }
}

/** The test files that are there now and were not at `from`. */
function addedSince(cwd: string, from: string): string[] {
  const added = ["diff", "--name-only", "--diff-filter=A", "-M", "-z", from];
  return testFiles(cwd, git(cwd, ...added, "--") + git(cwd, ...untracked));
}

/**
 * The test files added since `base` that name no group; undefined when there is no base to compare
 * with. What a merge of a newer main brought is main's and not the branch's. A file that was moved is not a new one, once git knows of the move (`git mv`, or a commit)
 * and still finds most of the old text in it.
 */
export function withoutGroup(
  cwd: string,
  base: string | undefined = branchedFrom(cwd),
): string[] | undefined {
  if (!base) return undefined;
  let added: string[];
  try {
    const own = new Set(addedSince(cwd, branchedFrom(cwd) ?? base));
    added = addedSince(cwd, base).filter((file) => own.has(file));
  } catch {
    // A plain folder, or a history without that commit.
    return undefined;
  }
  return added.filter(
    (file) => groupNamed(readFileSync(join(cwd, file), "utf8")) === undefined,
  );
}

/** What the author of these files is told. */
export function refusal(files: readonly string[]): string {
  const choices = Object.entries(GROUPS).map(
    ([group, meaning]) => `\`${group}\` (${meaning})`,
  );
  return `${files.join(", ")}: a new test file names its group in a line at its top, \`// @module-tag <group>\`, one of ${choices.join(", ")}.`;
}

/** The test files of a group, less those a suite of their own runs: the browser's, the real models'. */
export function filesOf(cwd: string, group: Group): string[] {
  return testFiles(cwd, git(cwd, "ls-files", "-z") + git(cwd, ...untracked))
    .filter((file) => !/^test\/(?:browser|real)\//.test(file))
    .filter((file) => groupOf(file, cwd) === group);
}
