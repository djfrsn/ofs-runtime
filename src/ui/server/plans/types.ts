/** The answer of `GET /api/factory/<id>/plans` (`route.ts`). */
import type { TaskStatus } from "../api-types.js";

/** Of a task of this factory with that ticket that has not ended. */
export type OpenState =
  | "running"
  /** It waits for a person. */
  | "person"
  /** No runner is there to go on with it, whatever it waits for. */
  | "paused";

type PlanTaskState =
  | "done"
  /** `person` is also one that a person does and that waits for nothing. */
  | OpenState
  /** The order says it is worked on `on`, a machine this one knows nothing of. */
  | "away"
  /** For the tasks in `waitsFor`. */
  | "waiting"
  | "not-started"
  /** Decided against: nothing waits for it, and it is in no count. */
  | "dropped";

export interface PlanPull {
  number: number;
  /** Absent where the forge is one whose addresses are not known here. */
  url?: string;
}

export interface PlanTaskView {
  key: string;
  title: string;
  note?: string;
  /** A person does it, whatever its state is. */
  byPerson?: true;
  state: PlanTaskState;
  /** The keys of `after` that are not done; only of a task that waits for them. */
  waitsFor?: string[];
  /** How many unfinished tasks wait directly for it; only of one that needs a person, and never 0. */
  holdsUp?: number;
  /** The machine of one that is `away`. */
  on?: string;
  /** The task of this factory that does it or did it; only of one that is done or has not ended. */
  task?: { id: string; status: TaskStatus };
  /** Its pull requests; only of one that has a `task` or landed, where any is known. */
  pulls?: PlanPull[];
}

/** Tasks that were dropped are in none of the three. */
export interface PlanCount {
  done: number;
  running: number;
  total: number;
}

export interface PlanGroupView {
  group: string;
  title?: string;
  count: PlanCount;
  tasks: PlanTaskView[];
}

interface PlanReleaseView {
  /** Groups, or keys of tasks. */
  needs: string[];
  when?: string;
  raises?: string;
  /** The version it became, once a person wrote it into the file. */
  released?: string;
  /** Everything in `needs` is done. */
  met: boolean;
}

export interface PlanView {
  /** The name of its file, in the folder `plans` of the branch. */
  file: string;
  plan: string;
  goal: string;
  /** Why it is paused; `true` where the file does not say. */
  paused?: string | true;
  count: PlanCount;
  groups: PlanGroupView[];
  releases: PlanReleaseView[];
}

/** The order of work: what is written in `next.yaml`, without what is done or dropped. */
export interface PlanQueue {
  lanes: {
    lane: string;
    /** Keys of tasks of the plans, in the written order. */
    tasks: string[];
  }[];
  runnerStopped?: true;
}

/** Why the order cannot be used. */
export interface OrderProblem {
  file: string;
  line?: number;
  /** The task it is about. */
  key?: string;
  reason: string;
}

export interface PlansResponse {
  now: string;
  factory: { id: string; name: string };
  /** In the order of the files' names; `null` when the repository has no branch `plans`. */
  plans: PlanView[] | null;
  /** The files that cannot be read as a plan, each with the reason. */
  unread: { file: string; reason: string }[];
  /** At most one of the two; neither where no order is written. */
  queue?: PlanQueue;
  queueUnread?: OrderProblem;
}
