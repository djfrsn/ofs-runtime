/**
 * The near matches of one factory that wait for an answer, for `GET /api/inbox` and in short for
 * `GET /api/overview`, and what happened with those of one task, for `GET /api/task/<id>`.
 */
import { noteActor } from "../../../exec/actor.js";
import type { NearMatchRefused } from "../../../exec/events/task.js";
import {
  NEAR_MATCH_EVENTS,
  waitingNearMatch,
} from "../../../exec/resolution.js";
import type { Store } from "../../../exec/store.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import { storedLabels } from "../../../runtime/records.js";
import { titleOf } from "../context.js";
import type { FactoryIndex } from "../index-cache.js";
import type { WaitingNearMatchView } from "./inbox-history-types.js";
import type {
  LooksFinishedView,
  NearMatchDetail,
  NearMatchStepView,
} from "./near-match-types.js";

export function waitingNearMatches(
  entry: RegisteredFactory,
  store: Store,
): WaitingNearMatchView[] {
  const ended = [
    ...store.listTasks({ status: "failed" }),
    ...store.listTasks({ status: "cancelled" }),
  ];
  return ended.flatMap((task): WaitingNearMatchView[] => {
    const nearMatch = waitingNearMatch(store, task);
    if (nearMatch === undefined) return [];
    return [
      {
        factory: { id: entry.id, name: entry.name },
        taskId: task.id,
        ...storedLabels(store, task.id),
        taskTitle: titleOf(task.request),
        status: task.status,
        nearMatch,
      },
    ];
  });
}

/** The same tasks in short, from what the index of the factory holds. */
export function tasksThatLookFinished(
  entry: RegisteredFactory,
  store: Store,
  index: FactoryIndex,
): LooksFinishedView[] {
  const views: LooksFinishedView[] = [];
  for (const [id, { waiting: match }] of index.nearMatches) {
    const task = store.getTask(id);
    if (match === undefined || task === undefined) continue;
    if (task.resolved !== undefined) continue;
    const { ticket, name } = index.task(id);
    const view: LooksFinishedView = {
      factory: { id: entry.id, name: entry.name },
      id,
      title: titleOf(task.request),
      status: task.status,
      match,
    };
    if (ticket !== undefined) view.ticket = ticket;
    if (name !== undefined) view.name = name;
    views.push(view);
  }
  return views;
}

/** The most steps that are served with the task. */
const STEPS_MOST = 50;

/** A no to the commit that was found, in the shape of the page. */
function refusedStep(
  found: NearMatchStepView,
  at: string,
  payload: NearMatchRefused,
): NearMatchStepView {
  const { by, delegate, for: person, actor, note } = payload;
  const view: NearMatchStepView = { ...found, kind: "refused", at, by };
  if (delegate !== undefined) view.delegate = delegate;
  if (person !== undefined) view.for = person;
  if (note !== undefined) view.note = note;
  noteActor(view, actor);
  return view;
}

/** What happened with the near matches of a task, without the one that waits. */
export function nearMatchDetail(store: Store, taskId: string): NearMatchDetail {
  const steps: NearMatchStepView[] = [];
  let found: NearMatchStepView | undefined;
  let waits = false;
  for (const event of store.eventsOf(taskId, NEAR_MATCH_EVENTS)) {
    waits = false;
    if (event.type !== "task.near_match") continue;
    const { payload, time: at } = event;
    if (payload.kind === "found") {
      const { repo, branch, commit, matching, total } = payload;
      found = { kind: "found", at, repo, commit, matching, total };
      if (branch !== undefined) found.branch = branch;
      steps.push(found);
      waits = true;
    } else if (found?.commit === payload.commit)
      steps.push(refusedStep(found, at, payload));
  }
  if (waits) steps.pop();
  return steps.length === 0 ? {} : { nearMatchSteps: steps.slice(-STEPS_MOST) };
}
