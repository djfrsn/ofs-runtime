/** The lanes of the queue as they are drawn: their tasks, and which of them are shown. */
import type { PlansData, TaskData } from "./reads.ts";

export interface Lane {
  /** Its name in what is folded. */
  readonly id: string;
  readonly name: string;
  readonly tasks: readonly TaskData[];
}

export function lanesOf(
  queue: PlansData["queue"],
  byKey: ReadonlyMap<string, TaskData>,
): Lane[] {
  const lanes = queue?.lanes ?? [];
  return lanes.map(({ lane, tasks }, at) => {
    // By its name and not its place, so that it stays open when the order changes.
    const same = lanes.slice(0, at).filter((other) => other.lane === lane);
    return {
      id: `lane ${same.length} ${lane}`,
      name: lane,
      tasks: tasks.flatMap((key) => byKey.get(key) ?? []),
    };
  });
}

/** What somebody has begun or must do, in the order it is shown. */
const ACTS = ["person", "running", "paused"] as const;

export const isAct = ({ state }: TaskData) => ACTS.some((act) => act === state);

/** How many come next in a lane that is folded, beside those of another machine. */
const NEXT = 3;

/** What is under way, what comes next, and how many more a folded lane has. */
export function shownOf({ tasks }: Lane, open: boolean) {
  const rest = tasks.filter((task) => !isAct(task));
  const away = rest.filter(({ state }) => state === "away").length;
  // One more takes the place of the line that would say so.
  const cut = rest.length > NEXT + 1 + away ? NEXT + away : rest.length;
  return {
    acts: ACTS.flatMap((act) => tasks.filter(({ state }) => state === act)),
    next: open ? rest : rest.slice(0, cut),
    more: rest.length - cut,
  };
}

/** The lane of a task, where it is folded over it. */
export const foldsOver = (lanes: readonly Lane[], key: string): string[] =>
  lanes
    .filter((lane) => {
      const { acts, next } = shownOf(lane, false);
      const isIn = (tasks: readonly TaskData[]) =>
        tasks.some((task) => task.key === key);
      return isIn(lane.tasks) && !isIn([...acts, ...next]);
    })
    .map(({ id }) => id);
