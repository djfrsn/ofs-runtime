/** The longest reason written to the outputs, in characters. */
export const REASON_LIMIT: number;

/** The folder under the git common directory that holds the landing slot. */
export const SLOT_DIR: string;

/** What the task says while another landing holds the slot. */
export const SLOT_HELD: string;

/** What a remote that refuses a push to an unmoved base is told to a person as. */
export const RULES: string;

/** Where the repository of `cwd` keeps its slot, and the temporary worktree of a check. */
export function landingPaths(cwd?: string): {
  dir: string;
  slot: string;
  tree: string;
};

/** One landing attempt: the outcome, or `{ waiting }` to run again later. */
export function land(env: NodeJS.ProcessEnv): Promise<Record<string, string>>;

/** Runs one attempt and writes its outcome to `OFS_OUTPUTS_FILE`. */
export function main(env?: NodeJS.ProcessEnv): Promise<void>;
