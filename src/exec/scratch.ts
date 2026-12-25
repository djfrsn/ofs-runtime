/**
 * The scratch folder of a task: a folder every agent turn and command stage of the task may read
 * and write in, for what is not part of the change (a copy of the repository at another commit, a
 * benchmark and its results). The runtime makes it when it prepares the workspace, and it goes with
 * the workspace (`src/runtime/scratch.ts`); no turn's end clears it. See docs/execution.md.
 *
 * Light on purpose: whoever reads a factory's files loads this module for the variable's name.
 */
import { mkdirSync, realpathSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import type { RepoRef } from "../model/types.js";
import { taskWorkspacePath, type FactoryPaths } from "./home.js";

/** The variable that names the folder to an agent and to a command stage. */
export const SCRATCH_ENV = "OFS_SCRATCH";

/** The folder's name beside the task's worktrees. No worktree is given this name (`folderNames`). */
const SCRATCH_FOLDER = ".scratch";

/** A folder name made of letters, digits, `.`, `_` and `-` only. */
function clean(s: string): string {
  return s.replace(/[^A-Za-z0-9._-]+/g, "-");
}

/** True when the name at `i` occurs more than once in `list`. */
function dup(list: string[], i: number): boolean {
  return list.filter((n) => n === list[i]).length > 1;
}

/**
 * The folder of each repository's worktree in a task's workspace folder: the repository name, or
 * `owner-name` (then `forge-owner-name`) when names collide with each other or with the scratch
 * folder. Here, so that the check of a factory's files knows them without loading git.
 */
export function folderNames(repos: readonly RepoRef[]): string[] {
  const names = repos.map((r) => clean(r.name));
  const second = names.map((n, i) =>
    n === SCRATCH_FOLDER || dup(names, i)
      ? clean(`${repos[i]?.owner}-${repos[i]?.name}`)
      : n,
  );
  return second.map((n, i) =>
    dup(second, i)
      ? clean(
          `${repos[i]?.codeForge ?? "repo"}-${repos[i]?.owner}-${repos[i]?.name}`,
        )
      : n,
  );
}

/**
 * Where a task's scratch folder is. With worktrees it is beside them, in the task's workspace
 * folder. Without any, that folder is itself what the task delivers, so it is
 * `factories/<id>/scratch/<task>`.
 */
export function taskScratchPath(
  paths: FactoryPaths,
  taskId: string,
  worktrees: boolean,
): string {
  const workspace = taskWorkspacePath(paths, taskId);
  return worktrees
    ? join(workspace, SCRATCH_FOLDER)
    : join(paths.dir, "scratch", taskId);
}

/**
 * The two folders that hold the files of every task of the factory `scratch` belongs to: the
 * workspaces, and the scratch folders of tasks without worktrees. None for a scratch folder that is
 * not where `taskScratchPath` puts one.
 */
export function factoryTaskFolders(scratch: string): string[] {
  const above = dirname(scratch);
  const holder = basename(scratch) === SCRATCH_FOLDER ? dirname(above) : above;
  const factory = dirname(holder);
  const folders = [join(factory, "workspaces"), join(factory, "scratch")];
  return folders.includes(holder) ? folders : [];
}

/**
 * Makes the folder when it is not there (an agent may have removed it), and returns its path with the links above it resolved. The folder itself is not
 * resolved: a link in its place would make another folder the scratch folder.
 */
export function openScratch(scratch: string): string {
  mkdirSync(scratch, { recursive: true });
  return join(realpathSync.native(dirname(scratch)), basename(scratch));
}

/**
 * What a process that works for the task is given. The folder itself is the temporary folder and not
 * one in it: some tools make sockets there, whose path must be short, and an agent whose own sandbox
 * lets it write in its workspace and in `TMPDIR` can then write in all of the folder.
 */
interface ScratchVariables {
  [SCRATCH_ENV]: string;
  TMPDIR: string;
  /** `TMP` and `TEMP` are what Windows programs read, and some others. */
  TMP: string;
  TEMP: string;
}

export function scratchEnv(scratch: string): ScratchVariables {
  return {
    [SCRATCH_ENV]: scratch,
    TMPDIR: scratch,
    TMP: scratch,
    TEMP: scratch,
  };
}

/** Git's switch for the locks a command can do without, such as the one `git status` takes. */
const OPTIONAL_LOCKS = "GIT_OPTIONAL_LOCKS";

/**
 * What an agent and a command stage are given so that `git status` in another task's worktree does
 * not write its index, which could make that task's own git fail on `index.lock`. A value in the
 * runtime's own environment (`parent`) is kept.
 */
export const readingGitEnv = (parent: NodeJS.ProcessEnv) => ({
  [OPTIONAL_LOCKS]: parent[OPTIONAL_LOCKS] ?? "0",
});

/** What a stage's agent is told of the folder. */
const scratchNote = (scratch: string): string =>
  `The task has a scratch folder, \`${scratch}\` (\`${SCRATCH_ENV}\` in your commands): read and write anything there, such as a copy of the repository at another commit to build, test or measure, also when you may not change the task's files. Prefer it to \`/tmp\`, and use it when a path elsewhere is refused. It lasts until the task's workspace is removed, every stage of the task sees the same folder, and nothing in it is committed or delivered. The folders of the factory's other tasks, beside this task's own, may be read and are not to be changed.`;

/**
 * A stage's prompt with the note, once per conversation: not when an earlier prompt of it already
 * says the same.
 */
export function withScratchNote(
  prompt: string,
  scratch: string | undefined,
  earlier: readonly { prompt: string }[],
): string {
  if (scratch === undefined) return prompt;
  const note = scratchNote(scratch);
  return earlier.some((turn) => turn.prompt.includes(note))
    ? prompt
    : `${prompt}\n\n${note}`;
}
