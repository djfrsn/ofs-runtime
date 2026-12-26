/** Drafts: plans that are still being written, beside the queue and in no lane. */
import {
  type Done,
  forget,
  laneFor,
  listed,
  openDraft,
  orderIn,
  tasksText,
  type Writer,
} from "./edits.js";
import {
  type Draft,
  needsDetails,
  newDraft,
  newPlan,
  type Place,
  placeWords,
  type Queue,
  QueueError,
  type QueueTask,
} from "./model.js";
import { move } from "./order.js";

function checkedName(queue: Queue, name: string, own?: Draft): string {
  const trimmed = name.trim();
  if (trimmed === "") throw new QueueError("a draft needs a name");
  if (/[\r\n]/.test(trimmed))
    throw new QueueError("the name of a draft is one line");
  if (
    queue.drafts.some(
      (one) => one !== own && one.committed === null && one.name === trimmed,
    )
  )
    throw new QueueError(`there is a draft ${trimmed} already`);
  return trimmed;
}

export function addDraft(
  queue: Queue,
  name: string,
  about: string | null,
  id: string,
): Done {
  const draft = newDraft(id, { name: checkedName(queue, name), about });
  queue.drafts.push(draft);
  return { summary: `made the draft ${draft.name}`, draft };
}

export function renameDraft(queue: Queue, named: string, name: string): Done {
  const draft = openDraft(queue, named);
  const old = draft.name;
  draft.name = checkedName(queue, name, draft);
  return { summary: `renamed the draft ${old} to ${draft.name}`, draft };
}

/** What is news in a draft since a person marked it as seen. */
export function newsOf(task: QueueTask): "new" | "changed" | "removed" | null {
  if (task.removed !== null)
    return task.removed === "unseen" ? "removed" : null;
  if (task.isNew) return "new";
  return Object.keys(task.was).length > 0 ? "changed" : null;
}

const tasksOf = (queue: Queue, draft: Draft): [string, QueueTask][] =>
  draft.tasks.flatMap((key) => {
    const task = queue.tasks.get(key);
    return task === undefined ? [] : [[key, task]];
  });

/** Marks everything in a draft as seen. What was removed stays there, marked removed. */
export function seeDraft(queue: Queue, named: string): Done {
  const draft = openDraft(queue, named);
  for (const [key, task] of tasksOf(queue, draft))
    queue.tasks.set(key, {
      ...task,
      isNew: false,
      was: {},
      removed: task.removed === null ? null : "seen",
    });
  return { summary: `marked the draft ${draft.name} as seen` };
}

/** Deletes a draft with its tasks. */
export function discardDraft(
  queue: Queue,
  writer: Writer,
  named: string,
): Done {
  const draft = openDraft(queue, named);
  const written = writer.editing.find(
    (one) =>
      one.draft === draft.id &&
      one.task !== null &&
      one.session !== writer.session,
  );
  if (written !== undefined)
    throw new QueueError(
      `an agent is writing ${written.task} in the draft ${draft.name}: it can be discarded when the agent is done, or two minutes after its last write`,
    );
  const keys = [...draft.tasks];
  const notes = forget(queue, keys);
  queue.drafts = queue.drafts.filter((one) => one !== draft);
  return {
    summary: `discarded the draft ${draft.name} with ${tasksText(keys.length)}`,
    notes,
  };
}

/**
 * Puts the tasks of a draft at the end of a lane, or at its front, in their order, and closes the
 * draft. What one of them needs further down that lane or in the Backlog comes along; what is in
 * another lane stays there.
 */
export function commitDraft(
  queue: Queue,
  writer: Writer,
  named: string,
  where: { lane?: string; front?: boolean },
): Done {
  const draft = openDraft(queue, named);
  const all = tasksOf(queue, draft);
  const kept = all.filter(([, task]) => task.removed === null);
  const keys = kept.map(([key]) => key);
  if (keys.length === 0)
    throw new QueueError(`the draft ${draft.name} has no task to commit`);
  const lane = laneFor(queue, where.lane);
  const notes: string[] = [];
  if (writer.editing.some((one) => one.draft === draft.id))
    notes.push(
      "an agent was still editing it: what was written so far is committed",
    );
  const unseen = all.filter(([, task]) => newsOf(task) !== null).length;
  if (unseen > 0) notes.push(`${unseen} of its changes were not seen`);
  const bare = kept.filter(([, task]) => needsDetails(task));
  if (bare.length > 0)
    notes.push(
      `these need details before they can start: ${listed(bare.map(([key]) => key))}`,
    );

  draft.tasks = [];
  draft.committed = keys;
  const removed = all.filter(([, task]) => task.removed !== null);
  notes.push(
    ...forget(
      queue,
      removed.map(([key]) => key),
    ),
  );
  for (const key of keys) {
    const task = queue.tasks.get(key);
    if (task !== undefined)
      queue.tasks.set(key, {
        ...task,
        state: "queued",
        isNew: false,
        was: {},
        plan: draft.name,
      });
  }
  if (!queue.plans.some(({ name }) => name === draft.name))
    queue.plans.push(newPlan(draft.name, { goal: draft.about ?? draft.name }));
  queue.backlog = [...queue.backlog, ...keys];
  const to: Place = { kind: "lane", lane };
  const at = where.front === true ? 0 : lane.tasks.length;
  const moved = move(queue, { keys, to, at, othersStay: true });
  return {
    summary: `committed ${tasksText(keys.length)} of the draft ${draft.name} to the ${where.front === true ? "front" : "end"} of ${placeWords(to)}${moved.length === 0 ? "" : `, with ${listed(moved)}`}`,
    moved,
    notes,
    order: orderIn(queue, to),
  };
}
