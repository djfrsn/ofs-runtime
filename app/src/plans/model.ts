/**
 * What the list says of a plan, from the server's answer: the state, the order and the counts are
 * the server's. A mark is a state as it is drawn.
 */
import type { CountData, PlanData, TaskData } from "./reads.ts";

export const MARK_NAMES = {
  done: "Done",
  running: "Running",
  person: "Waiting on you",
  waiting: "Waiting for a task",
  "not-started": "Not started",
  partly: "Partly done",
  dropped: "Dropped",
  paused: "Paused",
};

export type MarkId = keyof typeof MARK_NAMES;

/** A task that runs and stands at a gate waits on a person. */
export const markOf = ({ state, task }: TaskData): MarkId =>
  state === "running" && task?.status === "waiting_gate" ? "person" : state;

export interface Tally {
  readonly done: number;
  readonly total: number;
  readonly dropped: number;
  readonly running: number;
  readonly person: number;
}

/** The server's count, with those that wait on a person apart from those that run. */
export function tallyOf(count: CountData, tasks: readonly TaskData[]): Tally {
  const waiting = tasks.filter((task) => markOf(task) === "person");
  const atGate = waiting.filter(({ state }) => state === "running").length;
  return {
    done: count.done,
    total: count.total,
    dropped: tasks.length - count.total,
    running: count.running - atGate,
    person: waiting.length,
  };
}

export const tasksOf = ({ groups }: PlanData): TaskData[] =>
  groups.flatMap(({ tasks }) => tasks);

export const planTally = (plan: PlanData) => tallyOf(plan.count, tasksOf(plan));

/** Nothing is left to do. What holds no task yet is still being written. */
export const isDone = ({ done, total, dropped }: Tally) =>
  done === total && total + dropped > 0;

export function markOfAll(tally: Tally): MarkId {
  if (isDone(tally)) return "done";
  if (tally.running > 0) return "running";
  if (tally.person > 0) return "person";
  return tally.done > 0 ? "partly" : "not-started";
}

/** The first plan that is not finished and not paused. */
export const currentOf = (plans: readonly PlanData[]): PlanData | undefined =>
  plans.find((plan) => plan.paused === undefined && !isDone(planTally(plan)));

export const VERSION_NAMES = {
  major: "Major version",
  minor: "Minor version",
  patch: "Patch",
};

export type VersionId = keyof typeof VERSION_NAMES;

/** The number of a version a release raises, in the word of the files. */
const RAISED: ReadonlyMap<string | undefined, VersionId> = new Map([
  ["first", "major"],
  ["middle", "minor"],
  ["last", "patch"],
]);

export interface Version {
  readonly id: string;
  readonly kind: VersionId;
  /** Its number, once it is released. */
  readonly number: string | undefined;
  /** How far what it needs is, in words. */
  readonly tested: string;
}

/** The versions a plan leads to; a release that names no number it raises is none. */
export function versionsOf({ groups, releases }: PlanData): Version[] {
  return releases.flatMap(({ needs, raises, released, met }) => {
    const kind = RAISED.get(raises);
    if (kind === undefined) return [];
    const needed = groups.filter(({ group }) => needs.includes(group));
    const done = needed.filter(({ count, tasks }) =>
      isDone(tallyOf(count, tasks)),
    ).length;
    // One that needs single tasks, or groups of another plan, is only met or not.
    const tested =
      needed.length === needs.length
        ? `${done} of ${needs.length} ${needs.length === 1 ? "group" : "groups"} tested`
        : met
          ? "Tested"
          : "Not tested";
    return [
      { id: `${raises} ${needs.join()}`, kind, number: released, tested },
    ];
  });
}
