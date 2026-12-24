/**
 * One visit of one stage of a task (`visit-types.ts`): `GET /api/task/<id>/visit/<n>` (the visit
 * in depth), `/api/task/<id>/visit/<n>/events?after=&limit=&kind=` (a page of its events) and
 * `/api/task/<id>/visit/of/<event-id>` (the visit an event is of).
 *
 * The visits are found by reading the few types that begin and end them. The events of one visit
 * are then read as a range of sequence numbers, a page at a time, so a long task costs no more
 * than the visit that is asked for.
 */
import type { RawEventRow, Store } from "../../../exec/store.js";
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
import { slimEvent } from "../slim.js";
import { setIf } from "./lenient-fields.js";
import { findTask } from "./task.js";
import {
  emptyVisitDetail,
  emptyVisitIndex,
  endOfVisit,
  foldVisitDetail,
  foldVisitIndex,
  kindOf,
  REVIEWED_BY_TYPES,
  reviewedBy,
  VISIT_INDEX_TYPES,
  VISIT_KINDS,
  visitAt,
  type VisitSpan,
} from "./visit-fold.js";
import type {
  TaskVisitResponse,
  VisitEventKind,
  VisitEventsResponse,
  VisitOfEventResponse,
} from "./visit-types.js";

const VISIT_NUMBER = /^[1-9][0-9]{0,5}$/;
const EVENT_ID = /^e-[a-z0-9]{4,32}$/;
const DEFAULT_PAGE = 100;
const MAX_PAGE = 500;
/** How many rows of a range are read from the store at a time. */
const CHUNK = 500;

/** The visits of a task, from the events that begin and end them. */
function spansOf(store: Store, taskId: string): VisitSpan[] {
  const index = emptyVisitIndex();
  const rows = store.rawTaskEvents(taskId, { types: VISIT_INDEX_TYPES });
  for (const row of rows) {
    const event = readEventBody(row.body);
    if (event !== undefined) foldVisitIndex(index, event, row.seq);
  }
  return index.spans;
}

/** Visit `n` of a task: 400 when `n` is no number of a visit, 404 when the task has no such visit. */
function findVisit(ctx: UiContext, taskId: string, n: string) {
  const { store, task } = findTask(ctx, taskId);
  if (!VISIT_NUMBER.test(n))
    throw new HttpError(400, "a visit is named by its number, from 1");
  const spans = spansOf(store, task.id);
  const span = spans[Number(n) - 1];
  if (span === undefined)
    throw new HttpError(404, "the task has no such visit");
  return { store, task, spans, span, end: endOfVisit(spans, span.n) };
}

/**
 * The task's events after `afterSeq` and before `end` (to the end of the log without one), read
 * a chunk at a time and stopped at the range's end.
 */
function* rangeRows(
  store: Store,
  taskId: string,
  afterSeq: number,
  end: number | undefined,
): Generator<RawEventRow> {
  let after = afterSeq;
  for (;;) {
    const rows = store.rawTaskEvents(taskId, { afterSeq: after, limit: CHUNK });
    for (const row of rows) {
      if (end !== undefined && row.seq >= end) return;
      yield row;
    }
    const last = rows.at(-1);
    if (last === undefined || rows.length < CHUNK) return;
    after = last.seq;
  }
}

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

/** The kinds a `kind` parameter asks for: every kind but `runtime` without one; 400 for an unknown one. */
function kindsOf(url: URL): ReadonlySet<VisitEventKind> {
  const raw = url.searchParams.get("kind");
  if (raw === null)
    return new Set(VISIT_KINDS.filter((kind) => kind !== "runtime"));
  const asked = new Set<VisitEventKind>();
  for (const name of raw.split(",")) {
    const kind = VISIT_KINDS.find((one) => one === name);
    if (kind === undefined)
      throw new HttpError(
        400,
        `kind must be one or more of ${VISIT_KINDS.join(", ")}, with commas between`,
      );
    asked.add(kind);
  }
  return asked;
}

function visitEvents(
  ctx: UiContext,
  taskId: string,
  n: string,
  url: URL,
): VisitEventsResponse {
  const { store, task, span, end } = findVisit(ctx, taskId, n);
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
    events.push({ ...slimEvent(row.seq, row.type, row.body), kind });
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
  return { n: visitAt(spansOf(store, task.id), row.seq), seq: row.seq };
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
