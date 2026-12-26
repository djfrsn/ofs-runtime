/** The queue as YAML, for a person who keeps a copy in git. Nothing reads it back. */
import { stringify } from "yaml";
import type { QueueTaskView, QueueView } from "./view.js";

/** Without what is empty, and without what is worked out or only of the moment. */
function taskOut(task: QueueTaskView) {
  const { key, title, state, feature, plan, after, files, branch, on } = task;
  const { note, pulls, byPerson, request, criteria, documents } = task;
  const out = {
    key,
    title,
    state,
    feature,
    plan,
    task: task.taskId,
    paused: task.paused || null,
    byPerson: byPerson || null,
    after,
    files,
    branch,
    on,
    note,
    pulls,
    removed: task.removed ?? null,
    request: request === "" ? null : request,
    criteria,
    documents: documents.map(({ name, sha256 }) => ({ name, sha256 })),
  };
  return Object.fromEntries(
    Object.entries(out).filter(
      ([, value]) =>
        value !== null && !(Array.isArray(value) && value.length === 0),
    ),
  );
}

export function queueYaml(view: QueueView): string {
  const { paused, slots, lanes, pool, backlog, drafts, tasks } = view;
  const byKey = new Map(tasks.map((task) => [task.key, task]));
  const of = (keys: readonly string[]) =>
    keys.flatMap((key) => {
      const task = byKey.get(key);
      return task === undefined ? [] : [taskOut(task)];
    });
  const elsewhere = tasks.filter(({ place }) => place === undefined);
  const { tasks: _, ...kept } = slots;
  return stringify(
    {
      paused,
      slots: kept,
      lanes: lanes.map((lane) => ({
        lane: lane.name,
        slots: lane.slots,
        paused: lane.paused,
        tasks: of(lane.tasks),
      })),
      ...(pool && { queue: of(pool.tasks) }),
      backlog: of(backlog),
      drafts: drafts.map(({ name, about, tasks: keys }) => ({
        draft: name,
        about,
        tasks: of(keys),
      })),
      ended: elsewhere.map(taskOut),
    },
    { lineWidth: 100 },
  );
}
