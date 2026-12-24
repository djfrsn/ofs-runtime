/**
 * The history of answered gates as the Inbox of the new control room asks for it: what
 * `GET /api/inbox` is narrowed by (`factory`, `gate`, `by`, `started`, `days`), who answered each
 * gate in one word a page can draw, and what the answer has more than `InboxResponse` says.
 *
 * Everything here is a function of what the handler already read (`inbox.ts`): no store is opened
 * and nothing is written.
 */
import { isPersonAction } from "../../../numbers/gates.js";
import type {
  ActorView,
  AnsweredGateView,
  TaskStartView,
} from "../api-types.js";
import { HttpError, intParam } from "../http.js";
import type {
  AnswerDirection,
  AnswererKind,
  AnswererView,
  HistoryGateView,
} from "./inbox-history-types.js";

/** The groups `by` narrows to: a page asks for people, delegates, scripts, or what is not known. */
const BY_GROUPS = {
  person: ["person"],
  delegate: ["delegate"],
  script: ["script", "runtime", "agent"],
  unrecorded: ["unconfirmed", "unrecorded"],
} satisfies Record<string, readonly AnswererKind[]>;

type ByGroup = keyof typeof BY_GROUPS;

/** The longest range a page may ask for, in days: ten years. */
const MAX_DAYS = 3660;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface HistoryQuery {
  /** A factory's id; every factory without it. */
  factory?: string;
  /** A gate's name. */
  gate?: string;
  by?: ByGroup;
  /** `manual`, or `by:<automation>`. */
  started?: string;
  /** Answered in the last so many days. */
  days?: number;
}

const isGroup = (value: string): value is ByGroup =>
  Object.hasOwn(BY_GROUPS, value);

/** What the address asks for. A value that names nothing is a 400, never read as no filter. */
export function historyQuery(url: URL): HistoryQuery {
  const query: HistoryQuery = {};
  const text = (name: string) => url.searchParams.get(name) || undefined;
  const factory = text("factory");
  if (factory !== undefined) query.factory = factory;
  const gate = text("gate");
  if (gate !== undefined) query.gate = gate;
  const by = text("by");
  if (by !== undefined) {
    if (!isGroup(by))
      throw new HttpError(
        400,
        `by must be one of ${Object.keys(BY_GROUPS).join(", ")}`,
      );
    query.by = by;
  }
  const started = text("started");
  if (started !== undefined) {
    if (!["manual", "agent"].includes(started) && !/^by:./.test(started))
      throw new HttpError(
        400,
        "started must be manual, agent or by:<automation>",
      );
    query.started = started;
  }
  const days = intParam(url, "days", 0, MAX_DAYS);
  if (days > 0) query.days = days;
  return query;
}

/** Who answered `gate`, from its actor where the log has one, else from `by` and what stands beside it. */
export function whoAnswered(gate: AnsweredGateView): AnswererView {
  const { actor, by, delegate } = gate;
  // A person's answer is one typed at a terminal; with an actor, one the log does not call otherwise.
  const scripted =
    gate.interactive === false ||
    !isPersonAction({ by, channel: gate.channel, interactive: true });
  if (actor !== undefined) {
    const { name, via } = actor;
    if (actor.kind !== "person") return { kind: actor.kind, name, via };
    // A click on the control room's page is no typed answer, and it is a person's: the server
    // records one only for a session that acts as a person (docs/ui.md, "Acting from the page").
    const clicked = via === "control-room" && gate.channel === "control-room";
    return { kind: scripted && !clicked ? "script" : "person", name, via };
  }
  if (delegate !== undefined || by === "delegate")
    return delegate === undefined
      ? { kind: "delegate" }
      : { kind: "delegate", name: delegate };
  if (by === undefined) return { kind: "unrecorded" };
  if (scripted) return { kind: "script", name: by };
  return {
    kind: gate.interactive === true ? "person" : "unconfirmed",
    name: by,
  };
}

/** Whoever a task of nobody known was started by, it was by hand: `manual`, as for a person. */
const startKey = (start: TaskStartView | undefined) => {
  if (start === undefined) return undefined;
  if (start.kind === "trigger") return `by:${start.automation}`;
  return ["agent", "delegate"].includes(start.by?.kind ?? "")
    ? "agent"
    : "manual";
};

/** Whether `gate` is one the query asks for; the factory is the caller's to narrow by. */
export function inHistory(
  gate: HistoryGateView,
  query: HistoryQuery,
  nowMs: number,
): boolean {
  if (query.gate !== undefined && gate.gate !== query.gate) return false;
  if (query.by !== undefined) {
    const kinds: readonly AnswererKind[] = BY_GROUPS[query.by];
    if (!kinds.includes(gate.who.kind)) return false;
  }
  if (query.started !== undefined && startKey(gate.startedBy) !== query.started)
    return false;
  if (query.days !== undefined) {
    // A gate whose answer has no time is in no range.
    const at = Date.parse(gate.answeredAt ?? "");
    if (!(at >= nowMs - query.days * DAY_MS)) return false;
  }
  return true;
}

const sorted = (values: Iterable<string>) =>
  [...new Set(values)].toSorted((a, b) => a.localeCompare(b));

/** What a page lists as the choices of its filters: of every answered gate, before it is narrowed. */
export function historyChoices(all: readonly HistoryGateView[]) {
  return {
    answeredGates: sorted(all.map(({ gate }) => gate)),
    answeredStarts: sorted(
      all.flatMap(({ startedBy }) =>
        startedBy?.kind === "trigger" ? [startedBy.automation] : [],
      ),
    ),
  };
}

/** The events of a task that say where an answer sent it. */
export const DIRECTION_EVENTS = ["gate.answered", "edge.chosen"] as const;

/** What is read of those events: the stored ones fit it. */
export type DirectionEvent =
  | { type: "gate.answered"; seq: number; payload: { gateId: string } }
  | {
      type: "edge.chosen";
      seq: number;
      payload: { from: string; kickback: boolean; afterGates?: string[] };
    };

/**
 * Where the answer of `gate` sent its task, as the runtime recorded it: the first edge it chose
 * out of the gate's stage after the answer says whether it was a kickback. Undefined where the log
 * has no such edge: a gate a stage asked for in the middle of its work, a task that was cancelled
 * before it went on, a log from before the answer was recorded.
 */
export function answerDirection(
  events: readonly DirectionEvent[],
  gate: { id: string; stage: string; gate: string },
): AnswerDirection | undefined {
  const answered = events.find(
    (event) =>
      event.type === "gate.answered" && event.payload.gateId === gate.id,
  );
  if (answered === undefined) return undefined;
  const after = `${gate.stage}/${gate.gate}`;
  for (const event of events) {
    if (event.type !== "edge.chosen" || event.seq < answered.seq) continue;
    const { from, afterGates, kickback } = event.payload;
    if (from !== gate.stage) continue;
    // The first edge out of the stage is the answer's, if it says it follows this gate.
    if (afterGates?.includes(after) !== true) return undefined;
    return kickback ? "back" : "on";
  }
  return undefined;
}

/**
 * Who started a task: the actor its `task.created` carries, the first of `events`. Absent for a
 * task from before the record.
 */
export function startedTask(
  events: readonly { payload: { actor?: ActorView } }[],
): ActorView | undefined {
  return events[0]?.payload.actor;
}
