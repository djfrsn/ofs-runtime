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
  InboxResponse,
  TaskStartView,
} from "../api-types.js";
import { HttpError, intParam } from "../http.js";

/**
 * Who gave an answer. `person` only where the log says that a person did; an answer the log marks
 * as a script's, a test's or non-interactive is `script` whatever name it carries (decision 86),
 * `unconfirmed` is an answer with a name and no word on whether a person typed it, and
 * `unrecorded` one the log says nothing about.
 */
export type AnswererKind =
  | "person"
  | "delegate"
  | "script"
  | "runtime"
  | "agent"
  | "unconfirmed"
  | "unrecorded";

export interface AnswererView {
  kind: AnswererKind;
  /** The person's or the delegate's name, or what the log has as `by`; absent where it has none. */
  name?: string;
  /** The way in, where the answer's actor records it. */
  via?: ActorView["via"];
}

/** An answered gate of the history: who answered, in one word, and how its task was started. */
export interface HistoryGateView extends AnsweredGateView {
  who: AnswererView;
  /** Absent for a task whose start the index does not hold. */
  startedBy?: TaskStartView;
}

/** `InboxResponse`, with what the history has more. The totals are of what the query leaves. */
export interface InboxHistoryResponse extends InboxResponse {
  answered: HistoryGateView[];
  /** The name of every gate that was answered in the factories asked for, whatever else narrows. */
  answeredGates: string[];
  /** The automations that started a task with an answered gate there, in the same way. */
  answeredStarts: string[];
}

/** The groups `by` narrows to: a page asks for people, delegates, scripts, or what is not known. */
export const BY_GROUPS = {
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
    if (started !== "manual" && !/^by:./.test(started))
      throw new HttpError(400, "started must be manual or by:<automation>");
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
    return { kind: scripted ? "script" : "person", name, via };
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

const startKey = (start: TaskStartView | undefined) => {
  if (start === undefined) return undefined;
  return start.kind === "manual" ? "manual" : `by:${start.automation}`;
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
