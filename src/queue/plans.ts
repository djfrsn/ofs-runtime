/**
 * The queue as the plans the tab Plans reads (`src/ui/server/plans/`): what is committed and queued,
 * grouped by the plan it came with, and the lanes as the order of work. Drafts are not in it, and
 * the Backlog is in no lane.
 */
import type { Store } from "../exec/store.js";
import type { Plan, PlanFiles } from "../ui/server/plans/read.js";
import { fieldsOf, type Queue, queueOf, type QueueTask } from "./model.js";

/** The plan of tasks that came with none, and the lane of a queue without lanes. */
const NO_PLAN = "Queue";

type Group = Plan["groups"][number];

function groupsOf(tasks: readonly (readonly [string, QueueTask])[]): Group[] {
  const groups = new Map<string, Group["tasks"]>();
  for (const [key, task] of tasks) {
    const name = task.feature ?? "Tasks";
    const group = groups.get(name) ?? [];
    groups.set(name, group);
    group.push({
      key,
      title: task.title,
      after: task.after,
      landed: task.pulls,
      by: task.byPerson ? "person" : null,
      done: task.state === "landed",
      dropped: task.state === "dropped",
      note: task.note,
    });
  }
  return [...groups].map(([group, of]) => ({ group, title: null, tasks: of }));
}

function planOf(queue: Queue, name: string): Plan {
  const head = queue.plans.find((one) => one.name === name);
  const tasks = [...queue.tasks].filter(
    ([, task]) => task.state !== "draft" && (task.plan ?? NO_PLAN) === name,
  );
  const left = tasks.filter(
    ([, { state }]) => state !== "landed" && state !== "dropped",
  );
  return {
    file: head?.file ?? name,
    plan: name,
    goal: head?.goal ?? name,
    // Until one of its tasks is resumed.
    paused:
      left.length > 0 && left.every(([, task]) => task.paused)
        ? head?.paused
        : null,
    groups: groupsOf(tasks),
    releases: head?.releases ?? [],
  };
}

/** Undefined for a queue that holds nothing the tab shows. */
export function plansInQueue(store: Store | undefined): PlanFiles | undefined {
  const queue = queueOf(fieldsOf(store?.queue.fields() ?? []));
  const queued = [...queue.tasks.values()].filter(
    ({ state }) => state !== "draft",
  );
  const lanes = queue.lanes.filter(
    ({ name, tasks }) => name !== null || tasks.length > 0,
  );
  if (queued.length === 0 && lanes.length === 0) return undefined;
  const names = new Set([
    ...queue.plans.map(({ name }) => name),
    ...queued.map(({ plan }) => plan ?? NO_PLAN),
  ]);
  return {
    plans: [...names].map((name) => planOf(queue, name)),
    unread: [],
    order: {
      lanes: lanes.map(({ name, tasks }) => ({
        lane: name ?? NO_PLAN,
        tasks: tasks.map((key) => ({ key, on: queue.tasks.get(key)?.on })),
      })),
    },
  };
}
