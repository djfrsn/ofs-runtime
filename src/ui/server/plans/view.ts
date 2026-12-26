/**
 * The plans with the state of each task, worked out from what landed and from the factory's own
 * tasks, and stored nowhere.
 */
import type { TaskStatus } from "../../../exec/store.js";
import { isTerminalStatus } from "../../../numbers/index.js";
import { setIf } from "../api/lenient-fields.js";
import { type Landed, pullAt } from "./landed.js";
import type { Plan, PlannedTask } from "./read.js";
import type {
  PlanCount,
  PlanGroupView,
  PlanPull,
  PlanTaskView,
  PlanView,
} from "./types.js";

/** A task of the factory that carries a ticket. */
export interface TaskHere {
  id: string;
  status: TaskStatus;
  /** The pull requests its log says it delivered. */
  pulls: PlanPull[];
}

interface Known {
  landed: Landed;
  /** The factory's tasks by their ticket, oldest first. */
  here: ReadonlyMap<string, readonly TaskHere[]>;
}

function isDone(task: PlannedTask, { tickets, pulls }: Landed): boolean {
  return (
    task.done ||
    tickets.has(task.key) ||
    (task.landed.length > 0 && task.landed.every((one) => pulls.has(one)))
  );
}

type Work = Pick<PlanTaskView, "task" | "pulls">;

/** What a task that is done or running says of who does it. */
function workOf(task: TaskHere | undefined, pulls: PlanPull[]): Work {
  const work: Work = {};
  if (task !== undefined) work.task = { id: task.id, status: task.status };
  if (pulls.length > 0) work.pulls = pulls;
  return work;
}

function doneBy(
  task: PlannedTask,
  landed: Landed,
  tasks: readonly TaskHere[],
): Work {
  const by =
    tasks.findLast(({ status }) => status === "completed") ?? tasks.at(-1);
  const numbers = new Set([
    ...task.landed.filter((one) => landed.pulls.has(one)),
    ...(landed.tickets.get(task.key) ?? []),
  ]);
  const pulls = [...numbers].map((one) => pullAt(landed, one));
  return workOf(by, pulls.length > 0 ? pulls : (by?.pulls ?? []));
}

function progressOf(
  task: PlannedTask,
  { landed, here }: Known,
  isSettled: (key: string) => boolean,
): Work & Pick<PlanTaskView, "state" | "waitsFor"> {
  const tasks = here.get(task.key) ?? [];
  if (isDone(task, landed))
    return { state: "done", ...doneBy(task, landed, tasks) };
  if (task.dropped) return { state: "dropped" };
  const open = tasks.findLast(({ status }) => !isTerminalStatus(status));
  if (open !== undefined)
    return { state: "running", ...workOf(open, open.pulls) };
  const waitsFor = task.after.filter((key) => !isSettled(key));
  if (waitsFor.length > 0) return { state: "waiting", waitsFor };
  return { state: task.by === "person" ? "person" : "not-started" };
}

function countOf(tasks: readonly PlanTaskView[]): PlanCount {
  const having = (state: PlanTaskView["state"]) =>
    tasks.filter((task) => task.state === state).length;
  return {
    done: having("done"),
    running: having("running"),
    total: tasks.length - having("dropped"),
  };
}

/** Whether nothing of these groups is left to do. One that holds no task yet is not done. */
const areDone = (groups: readonly PlanGroupView[]): boolean =>
  groups.length > 0 &&
  groups.every(
    ({ tasks, count }) => tasks.length > 0 && count.done === count.total,
  );

export function planViews(plans: readonly Plan[], known: Known): PlanView[] {
  // A task may wait for one of another plan, or for a ticket that is in no plan.
  const settled = new Set<string>(known.landed.tickets.keys());
  for (const { groups } of plans)
    for (const task of groups.flatMap(({ tasks }) => tasks))
      if (task.dropped || isDone(task, known.landed)) settled.add(task.key);
  const isSettled = (key: string) => settled.has(key);

  const taskView = (task: PlannedTask): PlanTaskView => {
    const view: PlanTaskView = {
      key: task.key,
      title: task.title,
      ...progressOf(task, known, isSettled),
    };
    setIf(view, "note", task.note ?? undefined);
    if (task.by === "person") view.byPerson = true;
    return view;
  };
  const groupView = ({ group, title, tasks }: Plan["groups"][number]) => {
    const shown = tasks.map(taskView);
    const view: PlanGroupView = { group, count: countOf(shown), tasks: shown };
    setIf(view, "title", title ?? undefined);
    return view;
  };
  const groupsOf = new Map(
    plans.map((plan) => [plan, plan.groups.map(groupView)]),
  );
  const everyGroup = [...groupsOf.values()].flat();

  return plans.map((plan) => {
    const groups = groupsOf.get(plan) ?? [];
    /** A group of this plan, else a task or a group of any. */
    const isMet = (need: string): boolean => {
      const named = ({ group }: PlanGroupView) => group === need;
      return groups.some(named)
        ? areDone(groups.filter(named))
        : isSettled(need) || areDone(everyGroup.filter(named));
    };
    const view: PlanView = {
      file: plan.file,
      plan: plan.plan,
      goal: plan.goal,
      count: countOf(groups.flatMap(({ tasks }) => tasks)),
      groups,
      releases: plan.releases.map(({ needs, when, raises, released }) => {
        const met = needs.length > 0 && needs.every(isMet);
        const release: PlanView["releases"][number] = { needs, met };
        setIf(release, "when", when ?? undefined);
        setIf(release, "raises", raises ?? undefined);
        setIf(release, "released", released ?? undefined);
        return release;
      }),
    };
    if (plan.paused) view.paused = plan.paused;
    return view;
  });
}
