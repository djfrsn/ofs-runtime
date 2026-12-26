/**
 * What the routes of a visit have in common (`visit.ts`, `visit-activity.ts`): the visit an
 * address names, its events as a range of sequence numbers, the kinds that are asked for, and
 * the turn that is running.
 */
import type { LiveToolCall, RawEventRow, Store } from "../../../exec/store.js";
import { runningTurnOf } from "../../../exec/times-running.js";
import type { LiveThought } from "../../../model/conversation.js";
import type { UiContext } from "../context.js";
import { readEventBody } from "../event-body.js";
import { HttpError } from "../http.js";
import { findTask } from "./task.js";
import {
  emptyVisitIndex,
  endOfVisit,
  foldVisitIndex,
  VISIT_INDEX_TYPES,
  VISIT_KINDS,
  type VisitSpan,
} from "./visit-fold.js";
import type { VisitEventKind } from "./visit-types.js";

const VISIT_NUMBER = /^[1-9][0-9]{0,5}$/;
/** How many rows of a range are read from the store at a time. */
const CHUNK = 500;

/** The visits of a task, from the events that begin and end them. */
export function spansOf(store: Store, taskId: string): VisitSpan[] {
  const index = emptyVisitIndex();
  const rows = store.rawTaskEvents(taskId, { types: VISIT_INDEX_TYPES });
  for (const row of rows) {
    const event = readEventBody(row.body);
    if (event !== undefined) foldVisitIndex(index, event, row.seq);
  }
  return index.spans;
}

/** Visit `n` of a task: 400 when `n` is no number of a visit, 404 when the task has no such visit. */
export function findVisit(ctx: UiContext, taskId: string, n: string) {
  const { entry, store, task } = findTask(ctx, taskId);
  if (!VISIT_NUMBER.test(n))
    throw new HttpError(400, "a visit is named by its number, from 1");
  const spans = spansOf(store, task.id);
  const span = spans[Number(n) - 1];
  if (span === undefined)
    throw new HttpError(404, "the task has no such visit");
  return { entry, store, task, spans, span, end: endOfVisit(spans, span.n) };
}

/**
 * The task's events after `afterSeq` and before `end` (to the end of the log without one), read
 * a chunk at a time and stopped at the range's end.
 */
export function* rangeRows(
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

/** The kinds a `kind` parameter asks for: every kind but `runtime` without one; 400 for an unknown one. */
export function kindsOf(url: URL): ReadonlySet<VisitEventKind> {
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

/** A turn as its runner recorded it: where it began in the log, and the calls it had so far. */
interface RecordedTurn {
  seq: number;
  calls: readonly LiveToolCall[];
  /** The newest, while its runner has the task. */
  thoughts: readonly LiveThought[];
  /** Its runner still has the task. A runner that was killed leaves its record behind. */
  running: boolean;
}

/** What is known of a turn the runner's record is not of. */
export const NOT_RECORDED: Omit<RecordedTurn, "seq"> = {
  calls: [],
  thoughts: [],
  running: false,
};

/** The turn of the task that has begun and whose events are not in the log yet. */
export function recordedTurn(
  store: Store,
  taskId: string,
): RecordedTurn | undefined {
  const records = store.liveTurns(taskId);
  const now = runningTurnOf(store.leaseOwner(taskId), records, store.now());
  const [newest] = records.toSorted((a, b) => b.updatedAt - a.updatedAt);
  const record = now ?? newest;
  if (record === undefined) return undefined;
  const started = store.rawEvent(record.startedEvent);
  if (started?.taskId !== taskId) return undefined;
  return {
    seq: started.seq,
    calls: record.toolCalls,
    thoughts: now?.thoughts ?? [],
    running: now !== undefined,
  };
}
