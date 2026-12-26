/** The longest reason written to the outputs, in characters. */
export const REASON_LIMIT: number;

/** What stands behind the sentence of a git command that failed: `; git said: ...`, or nothing. */
export function gitSaid(run: { err: string }): string;

/** The folder under the git common directory that holds the landing slot. */
export const SLOT_DIR: string;

/** What the task says while another landing holds the slot. */
export const SLOT_HELD: string;

/** What the task says while its own landing from before a restart has not ended yet. */
export const SLOT_OWN: string;

/** What the task says while a task that mends the base waits for the slot too. */
export const MEND_FIRST: string;

/** What it says when a change of its batch went away and there is no time for another check. */
export const BATCH_LEFT: string;

/** What it says when `count` changes failed together and there is no time to check fewer. */
export function batchFailed(count: number): string;

/** What a remote that refuses a push to an unmoved base is told to a person as. */
export const RULES: string;

/** The note of a landing that ended the check an earlier one left running. */
export const CHECK_ENDED: string;

/** The note of a landing that left a process alone it could not show to be an earlier check. */
export const CHECK_LEFT: string;

/** Where the repository of `cwd` keeps its slot, and the temporary worktree of a check. */
export function landingPaths(cwd?: string): {
  dir: string;
  slot: string;
  /** What the path of every temporary worktree of this repository starts with. */
  trees: string;
  /** The temporary worktree of this process's own landing. */
  tree: string;
};

/** Says why the tree that would land needs no run of the command, or nothing. */
type Vouch = (landing: {
  tree: string;
  command: string;
  base: string;
  tip: string;
}) => string | undefined;

interface Options {
  /** The task repairs the base: it lands alone and goes first. */
  mend?: boolean;
}

/** One landing attempt: the outcome, or `{ waiting }` to run again later. */
export function land(
  env: NodeJS.ProcessEnv,
  vouch?: Vouch,
  options?: Options,
): Promise<Record<string, string>>;

/** Runs one attempt and writes its outcome to `OFS_OUTPUTS_FILE`. */
export function main(
  env?: NodeJS.ProcessEnv,
  vouch?: Vouch,
  options?: Options,
): Promise<void>;
