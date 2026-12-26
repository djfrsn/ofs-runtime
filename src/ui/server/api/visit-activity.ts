/**
 * What happened in a visit as the page lists it (`visit-types.ts`):
 * `GET /api/task/<id>/visit/<n>/activity?kind=&middle=` and
 * `GET /api/task/<id>/visit/<n>/calls/<turn>?from=&to=`; `all` for `<n>` is the whole task.
 *
 * The rows are the events of the log, with two differences. A turn is one row, though it has two
 * events. Its tool calls are rows of their own, from the store's record of the turn: the log has
 * only the calls a permission was asked for, and has them when the turn ends. While the turn runs
 * they come from its runner's record. Both are the same list, so a row keeps its place and its
 * number when the turn ends, and nothing is listed twice.
 */
import type { LiveToolCall, RawEventRow, Store } from "../../../exec/store.js";
import type { LiveThought } from "../../../model/conversation.js";
import type { ToolCallRecord } from "../../../model/types.js";
import { fieldsOf, finiteOf, textOf } from "../../../numbers/payload.js";
import type { UiContext } from "../context.js";
import { readEventBody } from "../event-body.js";
import { HttpError, intParam } from "../http.js";
import type { Route } from "../routes.js";
import { taskVeil } from "../grade-veil.js";
import { slimEvent } from "../slim.js";
import { setIf } from "./lenient-fields.js";
import { findTask } from "./task.js";
import { kindOf } from "./visit-fold.js";
import {
  findVisit,
  kindsOf,
  NOT_RECORDED,
  rangeRows,
  recordedTurn,
} from "./visit-range.js";
import type {
  ActivityMiddle,
  ActivityUnit,
  TurnCallsResponse,
  TurnCallView,
  TurnView,
  VisitActivityResponse,
  VisitEventKind,
} from "./visit-types.js";

/** How many rows begin the list, and how many end it. */
const START = 2;
const END = 6;
/** As many rows as this between the two are given with them: hiding them would hide little. */
const FEW = 5;
/** How much of a command is given: a script may be written into one whole. */
const LONGEST = 20_000;
const MAX_CALLS = 1000;

// ---------------------------------------------------------------------------
// The turns and their calls
// ---------------------------------------------------------------------------

interface Turn {
  view: TurnView;
  sessionKey: string;
  calls: readonly LiveToolCall[];
  /** While it runs: the newest of what its agent thought. */
  thoughts: readonly LiveThought[];
  /** The `permission.decided` of its calls, in the calls' order. */
  decided: RawEventRow[];
}

/**
 * The calls of the task's ended turns, by the id of the turn's `turn.completed`. A turn is stored
 * with its events, so the turns of a session are its `turn.completed`, one for one.
 */
function storedCalls(
  store: Store,
  taskId: string,
): Map<string, readonly ToolCallRecord[]> {
  const bySession = new Map<string, (readonly ToolCallRecord[])[]>();
  for (const { sessionKey, toolCalls } of store.turns(taskId)) {
    const of = bySession.get(sessionKey) ?? [];
    of.push(toolCalls);
    bySession.set(sessionKey, of);
  }
  const out = new Map<string, readonly ToolCallRecord[]>();
  for (const row of store.rawTaskEvents(taskId, {
    types: ["turn.completed"],
  })) {
    const event = readEventBody(row.body);
    const key = textOf(fieldsOf(event?.payload)["sessionKey"]) ?? "";
    const calls = bySession.get(key)?.shift();
    if (event?.id !== undefined && calls !== undefined)
      out.set(event.id, calls);
  }
  return out;
}

/** The view of a call: its times are its own, not those of the event that is stored later. */
function callView(turn: Turn, at: number): TurnCallView | undefined {
  const call = turn.calls[at];
  if (call === undefined) return undefined;
  const view: TurnCallView = {
    turn: turn.view.seq,
    n: at + 1,
    kind: call.kind,
    title: cut(call.title),
  };
  if (call.command !== undefined && call.command !== call.title)
    view.command = cut(call.command);
  setIf(view, "decision", call.permission);
  if (call.permission === "denied") {
    setIf(view, "reason", call.permissionReason);
    setIf(view, "from", call.permissionFrom);
  }
  setIf(view, "status", call.status);
  setIf(view, "at", call.permissionAt ?? call.startedAt);
  setIf(view, "endedAt", call.endedAt);
  if (turn.view.running && call.endedAt === undefined)
    setIf(view, "output", call.output);
  if (call.permission === undefined) return view;
  const place = turn.calls
    .slice(0, at)
    .filter(({ permission }) => permission !== undefined).length;
  const row = turn.decided[place];
  if (row !== undefined) setIf(view, "event", readEventBody(row.body)?.id);
  return view;
}

const cut = (text: string) =>
  text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text;

const callsOf = (turn: Turn, from: number, to: number): TurnCallView[] =>
  Array.from({ length: to - from }, (_, at) =>
    callView(turn, from + at),
  ).filter((view) => view !== undefined);

// ---------------------------------------------------------------------------
// The rows, in the order of the log
// ---------------------------------------------------------------------------

/** A part of the list: one row, or the rows of a turn's calls. */
type Piece =
  | { kind: VisitEventKind; row: RawEventRow }
  | { kind: "turns"; turn: Turn }
  | { kind: "permissions"; callsOf: Turn };

const sizeOf = (piece: Piece) =>
  "callsOf" in piece ? piece.callsOf.calls.length : 1;

interface Listed {
  pieces: Piece[];
  turns: Turn[];
  live: boolean;
}

/** Reads the range `[after + 1, end)` of the task's log as the pieces of the list. */
function readPieces(
  store: Store,
  taskId: string,
  after: number,
  end: number | undefined,
): Listed {
  const pieces: Piece[] = [];
  const turns: Turn[] = [];
  const stored = storedCalls(store, taskId);
  const recorded = recordedTurn(store, taskId);

  const begin = (row: RawEventRow) => {
    const event = readEventBody(row.body);
    const payload = fieldsOf(event?.payload);
    const { calls, thoughts, running } =
      recorded?.seq === row.seq ? recorded : NOT_RECORDED;
    const view: TurnView = {
      seq: row.seq,
      n: turns.length + 1,
      events: event?.id === undefined ? [] : [event.id],
      kind: textOf(payload["kind"]) ?? "stage",
      attempt: finiteOf(payload["attempt"]) ?? 1,
      startedAt: event?.time ?? "",
      running,
      calls: 0,
    };
    setIf(view, "stage", event?.stage);
    const turn: Turn = {
      view,
      sessionKey: textOf(payload["sessionKey"]) ?? "",
      calls,
      thoughts,
      decided: [],
    };
    turns.push(turn);
    pieces.push(
      { kind: "turns", turn },
      { kind: "permissions", callsOf: turn },
    );
  };

  let ended: Turn | undefined;
  const complete = (row: RawEventRow) => {
    const event = readEventBody(row.body);
    const key = textOf(fieldsOf(event?.payload)["sessionKey"]) ?? "";
    ended = turns.findLast(
      ({ view, sessionKey }) =>
        sessionKey === key && view.endedAt === undefined,
    );
    if (ended === undefined || event === undefined) return;
    ended.view.endedAt = event.time;
    ended.view.running = false;
    ended.thoughts = [];
    if (event.id === undefined) return;
    ended.view.events.push(event.id);
    ended.calls = stored.get(event.id) ?? [];
  };

  for (const row of rangeRows(store, taskId, after, end)) {
    if (row.type === "turn.started") begin(row);
    else if (row.type === "turn.completed") complete(row);
    else if (row.type === "permission.decided") ended?.decided.push(row);
    else {
      // Its own row says why the turn ended without an answer.
      if (row.type === "turn.limited") complete(row);
      pieces.push({ kind: kindOf(row.type), row });
    }
  }
  for (const { view, calls } of turns) view.calls = calls.length;
  return { pieces, turns, live: turns.some(({ view }) => view.running) };
}

/** The call a `permission.decided` is of, by its turn and its place in it. */
export function callOfEvent(
  store: Store,
  taskId: string,
  seq: number,
): { turn: number; n: number } | undefined {
  for (const turn of readPieces(store, taskId, 0, undefined).turns) {
    const place = turn.decided.findIndex((row) => row.seq === seq);
    if (place < 0) continue;
    const asked = turn.calls.flatMap(({ permission }, at) =>
      permission === undefined ? [] : [at + 1],
    );
    const n = asked[place];
    return n === undefined ? undefined : { turn: turn.view.seq, n };
  }
  return undefined;
}

type Veil = ReturnType<typeof taskVeil>;

/** The rows from place `from` up to `to`; with `folded`, the calls of a turn are one row. */
function unitsOf(
  veil: Veil,
  pieces: readonly Piece[],
  from: number,
  to: number,
  folded: boolean,
): ActivityUnit[] {
  const units: ActivityUnit[] = [];
  let at = 0;
  for (const piece of pieces) {
    const size = sizeOf(piece);
    const first = Math.max(0, from - at);
    const last = Math.min(size, to - at);
    at += size;
    if (first >= last) continue;
    if ("turn" in piece) units.push({ turn: piece.turn.view });
    else if ("row" in piece) {
      const { seq, type, body } = veil.row(piece.row);
      units.push({
        event: { ...slimEvent(seq, type, body), kind: piece.kind },
      });
    } else if (folded) {
      const { view, calls } = piece.callsOf;
      units.push({
        calls: {
          turn: view.seq,
          n: view.n,
          from: first,
          to: last,
          of: calls.length,
        },
      });
    } else
      units.push(
        ...callsOf(piece.callsOf, first, last).map((call) => ({ call })),
      );
  }
  return units;
}

// ---------------------------------------------------------------------------
// The start, the middle and the end
// ---------------------------------------------------------------------------

/** The place after the first rows. The calls of a turn whose row is listed are not among them. */
function placeOfStart(pieces: readonly Piece[], turnsListed: boolean): number {
  let place = 0;
  for (const piece of pieces) {
    if (place >= START || ("callsOf" in piece && turnsListed)) break;
    place += sizeOf(piece);
  }
  return Math.min(place, START);
}

/**
 * The place the last rows begin at. Once something came after a turn, what it came to says more
 * than its last calls do: they are left to the middle.
 */
function placeOfEnd(
  pieces: readonly Piece[],
  total: number,
  turnsListed: boolean,
): number {
  const place = Math.max(0, total - END);
  let at = 0;
  for (const piece of pieces) {
    const next = at + sizeOf(piece);
    if (place < next)
      return turnsListed && "callsOf" in piece && next < total ? next : place;
    at = next;
  }
  return place;
}

const failedCheck = (row: RawEventRow) =>
  row.type === "check.ran" &&
  fieldsOf(readEventBody(row.body)?.payload)["passed"] !== true;

/** What the rows from place `from` up to `to` are. */
function countMiddle(
  pieces: readonly Piece[],
  from: number,
  to: number,
): ActivityMiddle {
  const middle: ActivityMiddle = {
    count: to - from,
    calls: 0,
    turns: 0,
    commits: 0,
    failedChecks: 0,
    deniedCalls: 0,
  };
  let at = 0;
  for (const piece of pieces) {
    const first = Math.max(0, from - at);
    const last = Math.min(sizeOf(piece), to - at);
    at += sizeOf(piece);
    if (first >= last) continue;
    if ("turn" in piece) middle.turns += 1;
    else if ("callsOf" in piece) {
      const calls = piece.callsOf.calls.slice(first, last);
      middle.calls += calls.length;
      middle.deniedCalls += calls.filter(
        ({ permission }) => permission === "denied",
      ).length;
    } else {
      if (piece.kind === "commits") middle.commits += 1;
      if (failedCheck(piece.row)) middle.failedChecks += 1;
    }
  }
  return middle;
}

/** The place of the last turn's own row, when it lies in `[from, to)`. */
function turnWithin(
  pieces: readonly Piece[],
  from: number,
  to: number,
): Turn | undefined {
  let at = 0;
  let found: Turn | undefined;
  for (const piece of pieces) {
    if ("turn" in piece) found = at >= from && at < to ? piece.turn : undefined;
    at += sizeOf(piece);
  }
  return found;
}

function rangeOf(ctx: UiContext, taskId: string, n: string) {
  if (n === "all") {
    const { entry, store, task } = findTask(ctx, taskId);
    return { entry, store, task, after: 0, end: undefined };
  }
  const { entry, store, task, span, end } = findVisit(ctx, taskId, n);
  return { entry, store, task, after: span.seq - 1, end };
}

/** A turn with all of its calls, and while it runs its thoughts. */
export interface TurnListed {
  turn: TurnView;
  calls: TurnCallView[];
  thoughts: readonly LiveThought[];
}

/** The turns of a visit, or with `all` those of the task, for the conversation (`conversation.ts`). */
export function turnsOfRange(ctx: UiContext, taskId: string, n: string) {
  const { store, task, after, end } = rangeOf(ctx, taskId, n);
  const turns = readPieces(store, task.id, after, end).turns.map(
    (turn): TurnListed => ({
      turn: turn.view,
      calls: callsOf(turn, 0, turn.calls.length),
      thoughts: turn.thoughts,
    }),
  );
  return { store, turns };
}

function activity(
  ctx: UiContext,
  taskId: string,
  n: string,
  url: URL,
): VisitActivityResponse {
  const { entry, store, task, after, end } = rangeOf(ctx, taskId, n);
  const veil = taskVeil(ctx, { entry, store }, task.id);
  const kinds = kindsOf(url);
  const listed = readPieces(store, task.id, after, end);
  const counts: VisitActivityResponse["counts"] = {
    turns: 0,
    checks: 0,
    permissions: 0,
    commits: 0,
    gates: 0,
    errors: 0,
    runtime: 0,
    other: 0,
  };
  for (const piece of listed.pieces) counts[piece.kind] += sizeOf(piece);
  const pieces = listed.pieces.filter(({ kind }) => kinds.has(kind));
  const total = pieces.reduce((sum, piece) => sum + sizeOf(piece), 0);
  const { live } = listed;
  const turnsListed = kinds.has("turns");
  const from = placeOfStart(pieces, turnsListed);
  const to = Math.max(from, placeOfEnd(pieces, total, turnsListed));
  const current = turnWithin(pieces, from, to);
  const hidden = to - from - (current === undefined ? 0 : 1);
  if (hidden <= FEW)
    return {
      counts,
      total,
      live,
      start: unitsOf(veil, pieces, 0, total, false),
      end: [],
    };
  const middle = countMiddle(pieces, from, to);
  if (current !== undefined) {
    // Its row is shown beside the middle as well as in it, so it is not one that is hidden.
    middle.count -= 1;
    middle.turns -= 1;
  }
  if (url.searchParams.get("middle") === "1")
    middle.units = unitsOf(veil, pieces, from, to, true);
  const answer: VisitActivityResponse = {
    counts,
    total,
    live,
    start: unitsOf(veil, pieces, 0, from, false),
    middle,
    end: unitsOf(veil, pieces, to, total, false),
  };
  setIf(answer, "current", current?.view);
  return answer;
}

function turnCalls(
  ctx: UiContext,
  taskId: string,
  n: string,
  seq: string,
  url: URL,
): TurnCallsResponse {
  const { store, task, after, end } = rangeOf(ctx, taskId, n);
  const { turns } = readPieces(store, task.id, after, end);
  const turn = turns.find(({ view }) => String(view.seq) === seq);
  if (turn === undefined)
    throw new HttpError(404, "no such turn in this visit");
  const of = turn.calls.length;
  const to = Math.min(of, intParam(url, "to", of));
  const from = Math.max(to - MAX_CALLS, Math.min(to, intParam(url, "from", 0)));
  return { calls: callsOf(turn, from, to), of };
}

const at = (rest: string) =>
  new RegExp(`^/api/task/(?<task>[^/]+)/visit/(?<n>[^/]+)/${rest}$`);

export const routes: Route[] = [
  {
    pattern: at("activity"),
    handle: ({ ctx, params, url }) =>
      findTask(ctx, params["task"] ?? "").store.snapshot(() =>
        activity(ctx, params["task"] ?? "", params["n"] ?? "", url),
      ),
  },
  {
    pattern: at("calls/(?<turn>[0-9]+)"),
    handle: ({ ctx, params, url }) =>
      findTask(ctx, params["task"] ?? "").store.snapshot(() =>
        turnCalls(
          ctx,
          params["task"] ?? "",
          params["n"] ?? "",
          params["turn"] ?? "",
          url,
        ),
      ),
  },
];
