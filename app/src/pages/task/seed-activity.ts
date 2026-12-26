/**
 * Made-up answers for the activity of a visit (`VisitActivityResponse`, `TurnCallsResponse`),
 * made of made-up events the way the server makes them of a task's log: a turn is one row, its
 * calls are rows of their own, and what lies between how it began and what is newest is counted.
 */
import { z } from "zod";
import { NOT_KEPT } from "../../../../src/model/conversation.ts";
import type { ConversationTurnView } from "../../../../src/ui/server/api/conversation-types.ts";
import type {
  ActivityMiddle,
  ActivityUnit,
  TurnCallView,
  TurnView,
  VisitActivityResponse,
  VisitEventKind,
} from "../../../../src/ui/server/api/visit-types.ts";
import type { Listed } from "./seed-visit-events.ts";

/** As the server has them (`visit-activity.ts`). */
const START = 2;
const END = 6;
const FEW = 5;

/** The kinds in the order the page asks for all of them, the runtime's own steps last. */
const KINDS: readonly VisitEventKind[] = [
  "turns",
  "permissions",
  "checks",
  "commits",
  "gates",
  "errors",
  "other",
  "runtime",
];

/** A call as a state makes it up: its turn and its place are given when it is listed. */
export type MadeCall = Omit<TurnCallView, "turn" | "n">;

interface Turn {
  readonly view: TurnView;
  calls: TurnCallView[];
}

type Piece =
  | { readonly kind: VisitEventKind; readonly event: Listed }
  | { readonly kind: "turns"; readonly turn: Turn }
  | { readonly kind: "permissions"; readonly callsOf: Turn };

const sizeOf = (piece: Piece) =>
  "callsOf" in piece ? piece.callsOf.calls.length : 1;

const Asked = z.object({
  toolKind: z.string(),
  command: z.string().optional(),
  decision: z.enum(["allowed", "denied"]),
});

const TurnBegan = z.object({ kind: z.string(), attempt: z.number() });

/** What an agent calls a look at a file and a change of one. */
const TITLES: ReadonlyMap<string, string> = new Map([
  ["read", "Read src/settings/Notifications.tsx (1 - 80)"],
  ["edit", "Edit src/settings/Notifications.tsx"],
]);

const SECOND = 1000;
const later = (time: string, seconds: number) =>
  new Date(Date.parse(time) + seconds * SECOND).toISOString();

/** The call a `permission.decided` is of. */
function callOf(event: Listed): MadeCall | undefined {
  const asked = Asked.safeParse(event.payload);
  if (!asked.success) return undefined;
  const { toolKind, command, decision } = asked.data;
  const call: MadeCall = {
    kind: toolKind,
    title: command ?? TITLES.get(toolKind) ?? toolKind,
    decision,
    at: event.time,
    event: event.id,
  };
  if (decision === "allowed") {
    call.status = "completed";
    call.endedAt = later(event.time, command === undefined ? 1 : 12);
  }
  return call;
}

export interface Made {
  /** The calls of the turn at that place, from 1, in place of those its events tell of. */
  readonly calls?: (n: number) => readonly MadeCall[] | undefined;
  /** A runner is at work on the turn that has not ended. */
  readonly running?: boolean;
}

function begin(event: Listed, n: number): Turn {
  const began = TurnBegan.safeParse(event.payload);
  return {
    view: {
      seq: event.seq,
      n,
      events: [event.id],
      kind: began.success ? began.data.kind : "stage",
      attempt: began.success ? began.data.attempt : 1,
      stage: event.stage,
      startedAt: event.time,
      running: false,
      calls: 0,
    },
    calls: [],
  };
}

/** The rows of a list of events, in their order. */
export function piecesOf(events: readonly Listed[], made: Made = {}): Piece[] {
  const pieces: Piece[] = [];
  const turns: Turn[] = [];
  for (const event of events) {
    const last = turns.at(-1);
    if (event.type === "turn.started") {
      const turn = begin(event, turns.length + 1);
      turns.push(turn);
      pieces.push(
        { kind: "turns", turn },
        { kind: "permissions", callsOf: turn },
      );
    } else if (event.type === "turn.completed") {
      if (last === undefined) continue;
      last.view.endedAt = event.time;
      last.view.events.push(event.id);
    } else if (event.type === "permission.decided") {
      const call = callOf(event);
      if (last !== undefined && call !== undefined)
        last.calls.push({ ...call, turn: last.view.seq, n: 0 });
    } else pieces.push({ kind: event.kind, event });
  }
  for (const turn of turns) {
    const given = made.calls?.(turn.view.n) ?? turn.calls;
    turn.calls = given.map((call, at) => ({
      ...call,
      turn: turn.view.seq,
      n: at + 1,
    }));
    turn.view.calls = turn.calls.length;
    turn.view.running =
      made.running === true && turn.view.endedAt === undefined;
  }
  return pieces;
}

function unitsOf(
  pieces: readonly Piece[],
  from: number,
  to: number,
  folded: boolean,
): ActivityUnit[] {
  const units: ActivityUnit[] = [];
  let at = 0;
  for (const piece of pieces) {
    const first = Math.max(0, from - at);
    const last = Math.min(sizeOf(piece), to - at);
    at += sizeOf(piece);
    if (first >= last) continue;
    if ("turn" in piece) units.push({ turn: piece.turn.view });
    else if ("event" in piece)
      units.push({ event: { ...piece.event, kind: piece.kind } });
    else if (folded) {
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
        ...piece.callsOf.calls.slice(first, last).map((call) => ({ call })),
      );
  }
  return units;
}

function placeOfStart(pieces: readonly Piece[], turnsListed: boolean): number {
  let place = 0;
  for (const piece of pieces) {
    if (place >= START || ("callsOf" in piece && turnsListed)) break;
    place += sizeOf(piece);
  }
  return Math.min(place, START);
}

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

const Check = z.object({ passed: z.boolean() });

const failedCheck = (event: Listed) =>
  event.type === "check.ran" &&
  Check.safeParse(event.payload).data?.passed !== true;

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
        ({ decision }) => decision === "denied",
      ).length;
    } else {
      if (piece.kind === "commits") middle.commits += 1;
      if (failedCheck(piece.event)) middle.failedChecks += 1;
    }
  }
  return middle;
}

/** The place of a piece's first row. */
function placeOf(pieces: readonly Piece[], piece: Piece): number {
  let at = 0;
  for (const one of pieces) {
    if (one === piece) return at;
    at += sizeOf(one);
  }
  return -1;
}

/** The last turn, when its own row lies in `[from, to)`. */
function turnWithin(
  pieces: readonly Piece[],
  from: number,
  to: number,
): TurnView | undefined {
  const last = pieces.findLast((piece) => "turn" in piece);
  if (last === undefined || !("turn" in last)) return undefined;
  const at = placeOf(pieces, last);
  return at >= from && at < to ? last.turn.view : undefined;
}

const countsOf = (pieces: readonly Piece[]) => {
  const counts = {
    turns: 0,
    checks: 0,
    permissions: 0,
    commits: 0,
    gates: 0,
    errors: 0,
    runtime: 0,
    other: 0,
  } satisfies Record<VisitEventKind, number>;
  for (const piece of pieces) counts[piece.kind] += sizeOf(piece);
  return counts;
};

/** The answer for the rows of those kinds, with what lies in the middle when it is asked for. */
function activityOf(
  all: readonly Piece[],
  kinds: readonly VisitEventKind[],
  withMiddle: boolean,
): VisitActivityResponse {
  const pieces = all.filter(({ kind }) => kinds.includes(kind));
  const total = pieces.reduce((sum, piece) => sum + sizeOf(piece), 0);
  const live = all.some((piece) => "turn" in piece && piece.turn.view.running);
  const counts = countsOf(all);
  const turnsListed = kinds.includes("turns");
  const from = placeOfStart(pieces, turnsListed);
  const to = Math.max(from, placeOfEnd(pieces, total, turnsListed));
  const current = turnWithin(pieces, from, to);
  const hidden = to - from - (current === undefined ? 0 : 1);
  if (hidden <= FEW)
    return {
      counts,
      total,
      live,
      start: unitsOf(pieces, 0, total, false),
      end: [],
    };
  const middle = countMiddle(pieces, from, to);
  if (current !== undefined) {
    middle.count -= 1;
    middle.turns -= 1;
  }
  if (withMiddle) middle.units = unitsOf(pieces, from, to, true);
  const answer: VisitActivityResponse = {
    counts,
    total,
    live,
    start: unitsOf(pieces, 0, from, false),
    middle,
    end: unitsOf(pieces, to, total, false),
  };
  if (current !== undefined) answer.current = current;
  return answer;
}

const SHOWN = KINDS.filter((kind) => kind !== "runtime");

/** What the page asks for: no kind, every kind, and each kind alone. */
const ASKED: readonly (readonly VisitEventKind[] | undefined)[] = [
  undefined,
  KINDS,
  ...SHOWN.map((kind) => [kind]),
];

/** The address the page writes for a list of kinds, as a search writes it. */
function activityPath(
  base: string,
  kinds: readonly VisitEventKind[] | undefined,
  middle: boolean,
): string {
  const search = new URLSearchParams();
  if (kinds !== undefined) search.set("kind", kinds.join(","));
  if (middle) search.set("middle", "1");
  return `${base}/activity${search.size === 0 ? "" : `?${search}`}`;
}

/** How many calls of a turn the page lists at first. */
const LAST = 8;

/** The calls of the lines of an answer, as the page asks for them: the last, and all of them. */
function callsAnswers(
  base: string,
  pieces: readonly Piece[],
  units: readonly ActivityUnit[],
): [string, object][] {
  return units.flatMap((unit) => {
    if (!("calls" in unit)) return [];
    const { turn, from, to } = unit.calls;
    const calls = pieces.flatMap((piece) =>
      "callsOf" in piece && piece.callsOf.view.seq === turn
        ? piece.callsOf.calls
        : [],
    );
    return [Math.max(from, to - LAST), from].map((first): [string, object] => [
      `${base}/calls/${turn}?from=${first}&to=${to}`,
      { calls: calls.slice(first, to), of: calls.length },
    ]);
  });
}

/** The conversation of a visit whose turns ran before what comes back was recorded: its calls. */
export const talkOf = (pieces: readonly Piece[]): ConversationTurnView[] =>
  pieces.flatMap((piece) => {
    if (!("callsOf" in piece)) return [];
    const { view, calls } = piece.callsOf;
    const talk: ConversationTurnView = {
      turn: view,
      entries: calls.map((call) => ({ type: "call", n: call.n, call })),
    };
    const end = view.endedAt === undefined ? undefined : view.events.at(-1);
    if (end !== undefined) talk.event = end;
    if (!view.running)
      talk.notKept = {
        why: "not-recorded",
        text: NOT_KEPT["not-recorded"],
      };
    return [talk];
  });

/**
 * Every answer the page can ask for under `base` (`/api/task/<id>/visit/<n>`, or `.../visit/all`):
 * the activity by kind, without and with its middle, and the calls of the turns in it.
 */
export function activityAnswers(
  base: string,
  pieces: readonly Piece[],
): [string, object][] {
  const answers = new Map<string, object>();
  for (const kinds of ASKED)
    for (const middle of [false, true]) {
      const answer = activityOf(pieces, kinds ?? SHOWN, middle);
      answers.set(activityPath(base, kinds, middle), answer);
      for (const [path, calls] of callsAnswers(
        base,
        pieces,
        answer.middle?.units ?? [],
      ))
        answers.set(path, calls);
    }
  answers.set(`${base}/conversation`, { turns: talkOf(pieces) });
  return [...answers];
}
