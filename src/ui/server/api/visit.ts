/**
 * One visit of one stage of a task (`visit-types.ts`): `GET /api/task/<id>/visit/<n>` (the visit
 * in depth), `/api/task/<id>/visit/<n>/events?after=&limit=&kind=` (a page of its events),
 * `/api/task/<id>/visit/of/<event-id>` (the visit an event is of).
 *
 * The visits are found by reading the few types that begin and end them. The events of one visit
 * are then read as a range of sequence numbers, a page at a time, so a long task costs no more
 * than the visit that is asked for.
 */
import type { Store } from "../../../exec/store.js";
import {
  asCorrected,
  CORRECTION_TYPE,
  correctedModels,
  type CorrectedModels,
  type VisitEvent,
} from "../../../numbers/index.js";
import type { UiContext } from "../context.js";
import { readEventBody } from "../event-body.js";
import { HttpError, intParam } from "../http.js";
import type { Route } from "../routes.js";
import { taskVeil } from "../grade-veil.js";
import { slimEvent } from "../slim.js";
import { setIf } from "./lenient-fields.js";
import { findTask } from "./task.js";
import { callOfEvent } from "./visit-activity.js";
import {
  emptyVisitDetail,
  foldLiveCalls,
  foldVisitDetail,
  kindOf,
  REVIEWED_BY_TYPES,
  reviewedBy,
  visitAt,
} from "./visit-fold.js";
import {
  findVisit,
  kindsOf,
  rangeRows,
  recordedTurn,
  spansOf,
} from "./visit-range.js";
import type {
  TaskVisitResponse,
  VisitEventsResponse,
  VisitOfEventResponse,
} from "./visit-types.js";

const EVENT_ID = /^e-[a-z0-9]{4,32}$/;
const DEFAULT_PAGE = 100;
const MAX_PAGE = 500;

/** The review events after visit `span`, each with its sequence number. */
function laterReviews(
  store: Store,
  taskId: string,
  end: number | undefined,
): { event: VisitEvent; seq: number }[] {
  if (end === undefined) return [];
  const out: { event: VisitEvent; seq: number }[] = [];
  const rows = store.rawTaskEvents(taskId, {
    afterSeq: end - 1,
    types: REVIEWED_BY_TYPES,
  });
  for (const row of rows) {
    const event = readEventBody(row.body);
    if (event !== undefined) out.push({ event, seq: row.seq });
  }
  return out;
}

/** The corrections of the task's turns: one stands after its turn, often in a later visit's range. */
function correctionsOf(store: Store, taskId: string): CorrectedModels {
  const rows = store.rawTaskEvents(taskId, { types: [CORRECTION_TYPE] });
  return correctedModels(rows.flatMap((row) => readEventBody(row.body) ?? []));
}

function visit(ctx: UiContext, taskId: string, n: string): TaskVisitResponse {
  const { store, task, spans, span, end } = findVisit(ctx, taskId, n);
  const detail = emptyVisitDetail();
  const models = correctionsOf(store, task.id);
  for (const row of rangeRows(store, task.id, span.seq - 1, end)) {
    const event = readEventBody(row.body);
    foldVisitDetail(
      detail,
      row.type,
      event === undefined ? undefined : asCorrected(event, models),
    );
  }
  // A turn's requests are in the log when it ends; until then its runner's record has them.
  const running = recordedTurn(store, task.id);
  if (running?.running && visitAt(spans, running.seq) === span.n)
    foldLiveCalls(detail, running.calls);
  const view: TaskVisitResponse = {
    n: span.n,
    of: spans.length,
    stage: span.stage,
    visit: span.visit,
    startedAt: span.startedAt,
    checks: detail.checks,
    allowed: detail.allowed,
    denied: detail.denied,
    permissions: detail.permissions,
    commits: detail.commits,
    turns: detail.turns,
    counts: detail.counts,
    total: detail.total,
  };
  for (const key of [
    "maxVisits",
    "endedAt",
    "baseCommit",
    "headCommit",
  ] as const)
    setIf(view, key, span[key]);
  // The worker of the stage's own turn, else the one the stage was entered with.
  setIf(view, "worker", detail.worker ?? span.worker);
  setIf(view, "adapter", detail.adapter);
  setIf(view, "model", detail.model);
  setIf(
    view,
    "reviewedBy",
    reviewedBy(spans, span.n, laterReviews(store, task.id, end)),
  );
  return view;
}

function visitEvents(
  ctx: UiContext,
  taskId: string,
  n: string,
  url: URL,
): VisitEventsResponse {
  const { entry, store, task, span, end } = findVisit(ctx, taskId, n);
  const veil = taskVeil(ctx, { entry, store }, task.id);
  const kinds = kindsOf(url);
  // A page begins inside the visit's range, wherever `after` points.
  const after = Math.max(intParam(url, "after", 0), span.seq - 1);
  const limit = Math.max(1, intParam(url, "limit", DEFAULT_PAGE, MAX_PAGE));
  const events: VisitEventsResponse["events"] = [];
  let next = after;
  for (const row of rangeRows(store, task.id, after, end)) {
    const kind = kindOf(row.type);
    if (!kinds.has(kind)) continue;
    // One more event of these kinds lies in the range: the page is full and not the last.
    if (events.length === limit) return { events, next, done: false };
    events.push({ ...slimEvent(row.seq, row.type, veil.row(row).body), kind });
    next = row.seq;
  }
  return { events, next, done: true };
}

function visitOfEvent(
  ctx: UiContext,
  taskId: string,
  eventId: string,
): VisitOfEventResponse {
  const { store, task } = findTask(ctx, taskId);
  if (!EVENT_ID.test(eventId)) throw new HttpError(400, "not an event id");
  const row = store.rawEvent(eventId);
  if (!row || row.taskId !== task.id)
    throw new HttpError(404, "no such event in this task");
  const view: VisitOfEventResponse = {
    n: visitAt(spansOf(store, task.id), row.seq),
    seq: row.seq,
    kind: kindOf(row.type),
  };
  if (row.type === "permission.decided")
    setIf(view, "call", callOfEvent(store, task.id, row.seq));
  return view;
}

// `/visit/of/<event>` stands before `/visit/<n>/events`: both patterns match `/visit/of/events`.
export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/visit\/of\/(?<event>[^/]+)$/,
    handle: ({ ctx, params }) =>
      visitOfEvent(ctx, params["task"] ?? "", params["event"] ?? ""),
  },
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/visit\/(?<n>[^/]+)\/events$/,
    handle: ({ ctx, params, url }) =>
      visitEvents(ctx, params["task"] ?? "", params["n"] ?? "", url),
  },
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/visit\/(?<n>[^/]+)$/,
    handle: ({ ctx, params }) =>
      visit(ctx, params["task"] ?? "", params["n"] ?? ""),
  },
];
