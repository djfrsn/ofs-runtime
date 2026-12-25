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
import { taskWorkspacePath, type FactoryPaths } from "./home.js";

/** The variable that names the folder to an agent and to a command stage. */
export const SCRATCH_ENV = "OFS_SCRATCH";

/** The folder's name beside the task's worktrees. No worktree is given this name (`worktrees.ts`). */
export const SCRATCH_FOLDER = ".scratch";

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

/** The temporary folder inside a scratch folder. Short: some tools make sockets in it. */
export const temporaryIn = (scratch: string): string => join(scratch, "tmp");

/**
 * Makes the folder and the temporary folder in it, when they are not there (an agent may have
 * removed them), and returns its path with the links above it resolved. The folder itself is not
 * resolved: a link in its place would make another folder the scratch folder.
 */
export function openScratch(scratch: string): string {
  mkdirSync(temporaryIn(scratch), { recursive: true });
  return join(realpathSync.native(dirname(scratch)), basename(scratch));
}

/** What a process that works for the task is given: the folder, and its temporary folder in it. */
interface ScratchVariables {
  [SCRATCH_ENV]: string;
  TMPDIR: string;
  /** `TMP` and `TEMP` are what Windows programs read, and some others. */
  TMP: string;
  TEMP: string;
}

export function scratchEnv(scratch: string): ScratchVariables {
  const temporary = temporaryIn(scratch);
  return {
    [SCRATCH_ENV]: scratch,
    TMPDIR: temporary,
    TMP: temporary,
    TEMP: temporary,
  };
}

/** What a stage's agent is told of the folder. */
const scratchNote = (scratch: string): string =>
  `The task has a scratch folder, \`${scratch}\` (\`${SCRATCH_ENV}\` in your commands, whose temporary folder is inside it): read and write anything there, such as a copy of the repository at another commit to build, test or measure, also when you may not change the task's files. Prefer it to \`/tmp\`, and use it when a path elsewhere is refused. It lasts until the task's workspace is removed, every stage of the task sees the same folder, and nothing in it is committed or delivered.`;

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
