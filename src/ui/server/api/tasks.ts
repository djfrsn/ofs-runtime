/**
 * `GET /api/tasks`: every task of every factory (or of `?factory=<id>`), newest first, with the
 * numbers of each row. The page filters and renders the list incrementally.
 */
import {
  isTerminalStatus,
  NUMBER_DEFINITIONS,
  reworkCount,
  TASK_STATUSES,
} from "../../../numbers/index.js";
import { labelsOf } from "../../../deliver/state.js";
import { factoryState } from "../../../exec/factory-digest.js";
import { goesOnAt } from "../../../exec/limit-wait.js";
import { taskStates } from "../../../exec/state-routes.js";
import { newTrace } from "../../../exec/task-states.js";
import { taskWaiting } from "../../../runtime/work-status.js";
import type { Store, TaskRecord } from "../../../exec/store.js";
import { taskHolds } from "../../../runtime/records.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import type { TaskRowView, TasksResponse } from "../api-types.js";
import { titleOf, type UiContext } from "../context.js";
import { HttpError } from "../http.js";
import type { FactoryIndex } from "../index-cache.js";
import type { Route } from "../routes.js";
import { doingOf, momentOf } from "./doing.js";
import { blockedInRow } from "./blocked-gates.js";
import { pullOf } from "./named-pulls.js";
import { startOf } from "./overview.js";
import { stepInRow } from "./step-ins.js";

/** The factory files the task runs under, and how far it is in the states they name. */
function factoryFields(
  store: Store,
  { id, status }: TaskRecord,
  { traces }: Pick<FactoryIndex, "traces">,
): Pick<TaskRowView, "factoryDigest" | "states"> {
  const factory = factoryState(store, id);
  const { digest } = factory;
  const states = taskStates(
    store,
    status,
    factory,
    traces.get(id) ?? newTrace(),
  );
  return {
    ...(digest !== undefined && { factoryDigest: digest }),
    ...(states !== undefined && { states }),
  };
}

export function taskRow(
  ctx: UiContext,
  entry: RegisteredFactory,
  task: TaskRecord,
  index = ctx.index(entry),
  /** What a list reads once for all of its rows. */
  moment = momentOf(ctx),
): TaskRowView {
  const facts = index.task(task.id);
  const store = ctx.home.store(entry);
  const row: TaskRowView = {
    factory: { id: entry.id, name: entry.name },
    id: task.id,
    title: titleOf(task.request),
    status: task.status,
    createdAt: new Date(task.createdAt).toISOString(),
    cost: { ...facts.cost },
    rework: reworkCount(facts),
    ...stepInRow(
      task,
      index.stepIns.get(task.id),
      index.nearMatches.get(task.id),
    ),
    ...index.guarantees.get(task.id),
    ...blockedInRow(store, task),
    ...pullOf(ctx, index, task.id),
  };
  Object.assign(row, labelsOf(facts));
  if (facts.stage !== undefined) row.stage = facts.stage;
  if (facts.statusSince !== undefined) row.statusSince = facts.statusSince;
  const due = goesOnAt(store, task);
  if (due !== undefined) row.retryDueAt = new Date(due).toISOString();
  const waiting = taskWaiting(store, task, moment.pool);
  if (waiting !== undefined) row.waiting = waiting;
  // A finished task's terminal event is the one that set its current status.
  if (isTerminalStatus(task.status) && facts.statusSince !== undefined)
    row.finishedAt = facts.statusSince;
  // A person finished this task's work by hand: the status stays as it is (335).
  if (task.resolved !== undefined) row.resolved = task.resolved;
  const startedBy = startOf(facts);
  if (startedBy !== undefined) row.startedBy = startedBy;
  if (task.failureReason !== undefined) row.failureReason = task.failureReason;
  const holds = taskHolds(store, task);
  if (holds.length > 0) row.holds = holds;
  Object.assign(row, factoryFields(store, task, index));
  const doing = doingOf({ store, task, index, moment, now: ctx.now() });
  if (doing !== undefined) row.doing = doing;
  return row;
}

function tasks(ctx: UiContext, url: URL): TasksResponse {
  const factoryId = url.searchParams.get("factory");
  const status = url.searchParams.get("status");
  const wanted = TASK_STATUSES.find((s) => s === status);
  if (status !== null && wanted === undefined)
    throw new HttpError(400, `unknown status ${JSON.stringify(status)}`);
  const entries = ctx.home.factories();
  // A factory registered but never run has no store yet: its list is empty, not an error.
  if (
    factoryId !== null &&
    !ctx.home.registered().some((e) => e.id === factoryId)
  )
    throw new HttpError(404, "no such factory");
  const rows: TaskRowView[] = [];
  const stages = new Set<string>();
  const moment = momentOf(ctx);
  for (const entry of entries) {
    if (factoryId !== null && entry.id !== factoryId) continue;
    const store = ctx.home.store(entry);
    const records =
      wanted !== undefined
        ? store.listTasks({ status: wanted })
        : store.listTasks();
    if (records.length === 0) continue;
    // Refresh the index once for this factory's list, after reading its tasks.
    const index = ctx.index(entry);
    for (const task of records) {
      const row = taskRow(ctx, entry, task, index, moment);
      if (row.stage !== undefined) stages.add(row.stage);
      rows.push(row);
    }
  }
  rows.sort(
    (a, b) =>
      b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id),
  );
  return {
    now: ctx.nowIso(),
    tasks: rows,
    factories: entries.map((e) => ({ id: e.id, name: e.name })),
    stages: [...stages].toSorted(),
    runtimeAlive: moment.runner(),
    definitions: { rework: NUMBER_DEFINITIONS.rework },
  };
}

export const routes: Route[] = [
  { pattern: /^\/api\/tasks$/, handle: ({ ctx, url }) => tasks(ctx, url) },
];
