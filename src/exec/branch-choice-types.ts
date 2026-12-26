/**
 * The branch a model chose for a task (`ofs run --branch auto`, docs/delivery.md). Kept apart from
 * `events/task.ts` and without an import, so that the control room's page can read the types.
 */

/** A commit of one of the factory's repositories, named as `workspace.prepared` names it. */
export interface StartAt {
  repository: string;
  commit: string;
}

/** A new branch: its name, what it is cut from, and the commit in each repository. */
export interface NewBranch {
  branch: string;
  /** The branch it is cut from. */
  from: string;
  commits: StartAt[];
  /** The model's sentence of why. */
  why: string;
}

/** The branch a task that asked for a choice begins from and lands on. */
export type BranchChoice =
  /** The factory's branch: chosen (`why`), or taken because nothing else could be (`problem`). */
  | {
      use: "default";
      /** Its name; absent when it is not known, and in a log from before it was recorded. */
      branch?: string;
      why?: string;
      problem?: string;
    }
  | { use: "existing"; branch: string; why: string }
  | ({ use: "new" } & NewBranch);

/** The choice as a reader shows it; `pending` while the task that asked for one has none yet. */
export type BranchChoiceView = BranchChoice | { use: "pending" };
