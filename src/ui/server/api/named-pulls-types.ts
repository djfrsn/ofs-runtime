/**
 * The pull request of a task as a list names it (`named-pulls.ts`): in a row of `/api/tasks`,
 * `/api/overview`, `/api/inbox` and `/api/spend`. Types only.
 */
import type {
  PullChangesView,
  PullCheckView,
  PullState,
} from "./pull-requests-types.js";

type NamedCheckView = Pick<
  PullCheckView,
  "name" | "state" | "startedAt" | "endedAt"
>;

export interface NamedPullView {
  url: string;
  number: number;
  state: PullState;
  /** When it was known to stand so: the forge's reading, or the event of the task's log. */
  at: string;
  /** The task's branch, and the one it is to go into. */
  head?: string;
  base?: string;
  /** Absent, as `changes` and `checks` are, where this server has not read it from the forge. */
  title?: string;
  changes?: Omit<PullChangesView, "list">;
  /** The checks of the commit pushed last, without those that may have gone on since. */
  checks?: NamedCheckView[];
  /** How many more checks there are, of which nothing is known by now; absent for none. */
  unread?: number;
}

/** What each thing of a list that is of a task has of it; no field for a task without one. */
export interface WithPull {
  pull?: NamedPullView;
}
