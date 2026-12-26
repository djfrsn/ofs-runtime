/**
 * One difference between a task's rows and its log, and how it is said.
 *
 * `verify.ts` decides what is compared; this module holds the record a comparison produces and
 * the two ways of reporting a value: a short value (a status, a choice, a name, a count) printed
 * as it is, and a text or a JSON value reported by length and digest only, so that a gate
 * answer's text or an agent's output is never printed.
 */
import { createHash } from "node:crypto";
import type { Json } from "../model/types.js";
import type { OfsEvent } from "./events.js";
import { PAUSE_EVENTS } from "./pause-record.js";
import { RESOLVED_EVENTS } from "./resolution.js";
import { RETRY_DUE_EVENTS } from "./retry.js";

/** Kinds of difference, stable enough for a script to match on. */
export type DifferenceKind =
  | "task-request"
  | "task-ticket"
  | "task-name"
  | "task-trigger"
  | "task-source"
  | "task-entry-stage"
  | "task-status"
  | "task-failure-reason"
  | "task-result"
  | "task-retry-due"
  | "task-resolved"
  | "task-paused"
  | "task-position"
  | "stage-visits"
  | "stage-outputs"
  | "gate-not-in-log"
  | "gate-not-in-table"
  | "gate-opened-differs"
  | "gate-answered-without-event"
  | "gate-answer-not-in-table"
  | "gate-answer-differs"
  | "log-gap"
  | "log-unrebuildable";

/** How long a value is and what it hashes to, in place of its content. */
export interface ValueDigest {
  /** Length in bytes (UTF-8). */
  bytes: number;
  sha256: string;
}

/** Both sides of a text or a JSON value, by length and digest. */
interface Digests {
  table?: ValueDigest;
  log?: ValueDigest;
}

/** The event of the task's log that decides what the log leads to. */
export interface DifferenceEvent {
  seq: number;
  type: string;
  id: string;
}

/** One place where the tables and the log disagree. */
export interface Difference {
  kind: DifferenceKind;
  /** What it is about: `status`, `position`, `gate g-x7cw2p (stage implement, gate ship) answer`. */
  field: string;
  /** The gate, when it is about a gate. */
  gateId?: string;
  /** What the tables hold. */
  table: string;
  /** What the log leads to. */
  log: string;
  event?: DifferenceEvent;
  /** For a text or a JSON value: both sides by length and digest, instead of their content. */
  digests?: Digests;
  /** Everything above in one sentence a person can act on. */
  message: string;
}

/** What a difference is about, before its sentence is written. */
export interface Draft {
  kind: DifferenceKind;
  field: string;
  gateId: string | undefined;
  event: DifferenceEvent | undefined;
  note: string | undefined;
}

/** The two sides as the report shows them. */
interface Shown {
  table: string;
  log: string;
}

/** How much of a digest a message shows. */
const DIGEST_SHOWN = 12;

export function draft(
  kind: DifferenceKind,
  field: string,
  event: DifferenceEvent | undefined,
  note?: string,
): Draft {
  return { kind, field, gateId: undefined, event, note };
}

export function digestOf(text: string): ValueDigest {
  return {
    bytes: Buffer.byteLength(text, "utf8"),
    sha256: createHash("sha256").update(text, "utf8").digest("hex"),
  };
}

export function digestText(digest: ValueDigest): string {
  return `${digest.bytes} bytes, sha256 ${digest.sha256.slice(0, DIGEST_SHOWN)}`;
}

function eventText(event: DifferenceEvent | undefined): string {
  return event === undefined
    ? "; no event of the task decides this"
    : `; the event that matters: seq ${event.seq} ${event.type} (${event.id})`;
}

/** The difference as a record and as one sentence. `differs` marks a text reported by digest. */
export function make(d: Draft, shown: Shown, differs = false): Difference {
  const out: Difference = {
    kind: d.kind,
    field: d.field,
    table: shown.table,
    log: shown.log,
    message: `${d.field}: ${differs ? "differs — " : ""}the table holds ${shown.table}, the log leads to ${shown.log}${eventText(d.event)}${d.note === undefined ? "" : `; ${d.note}`}`,
  };
  if (d.gateId !== undefined) out.gateId = d.gateId;
  if (d.event !== undefined) out.event = d.event;
  return out;
}

const quoted = (value: string | undefined): string =>
  value === undefined ? "nothing" : JSON.stringify(value);

/** A short value (a status, a choice, a name, a count) compared and printed as it is. */
export function valueDifference(
  d: Draft,
  table: string | undefined,
  log: string | undefined,
): Difference | undefined {
  if (table === log) return undefined;
  return make(d, { table: quoted(table), log: quoted(log) });
}

/** A text or a JSON value compared by content and reported by length and digest only. */
export function textDifference(
  d: Draft,
  table: string | undefined,
  log: string | undefined,
): Difference | undefined {
  if (table === log) return undefined;
  const digests: Digests = {};
  if (table !== undefined) digests.table = digestOf(table);
  if (log !== undefined) digests.log = digestOf(log);
  const out = make(
    d,
    {
      table:
        digests.table === undefined ? "nothing" : digestText(digests.table),
      log: digests.log === undefined ? "nothing" : digestText(digests.log),
    },
    true,
  );
  out.digests = digests;
  return out;
}

/** Keeps the comparisons that found something (a type guard for `filter`). */
export const kept = (d: Difference | undefined): d is Difference =>
  d !== undefined;

export const jsonText = (value: Json | undefined): string | undefined =>
  value === undefined ? undefined : JSON.stringify(value);

export const countText = (value: number | undefined): string | undefined =>
  value === undefined ? undefined : String(value);

// ---------------------------------------------------------------------------
// The log, indexed: which event a difference points at
// ---------------------------------------------------------------------------

/** The event of each part of the state that decides it: the last one of its kind. */
export interface LogIndex {
  created: DifferenceEvent | undefined;
  /** The event that gave the task the name it has: `task.created` or the last `task.renamed`. */
  named: DifferenceEvent | undefined;
  lastStep: DifferenceEvent | undefined;
  completed: DifferenceEvent | undefined;
  failed: DifferenceEvent | undefined;
  cancelled: DifferenceEvent | undefined;
  /** The last event that set or cleared the due time of a waiting command stage. */
  retryDue: DifferenceEvent | undefined;
  /** The last event that set or ended the task's resolution (335). */
  resolved: DifferenceEvent | undefined;
  /** The last event that set or ended a pause of the task. */
  paused: DifferenceEvent | undefined;
  visit: Map<string, DifferenceEvent>;
  output: Map<string, DifferenceEvent>;
  gateOpened: Map<string, DifferenceEvent>;
  gateAnswered: Map<string, DifferenceEvent>;
}

export const ref = (event: OfsEvent): DifferenceEvent => ({
  seq: event.seq,
  type: event.type,
  id: event.id,
});

export function indexLog(events: readonly OfsEvent[]): LogIndex {
  const index: LogIndex = {
    created: undefined,
    named: undefined,
    lastStep: undefined,
    completed: undefined,
    failed: undefined,
    cancelled: undefined,
    retryDue: undefined,
    resolved: undefined,
    paused: undefined,
    visit: new Map(),
    output: new Map(),
    gateOpened: new Map(),
    gateAnswered: new Map(),
  };
  for (const event of events) {
    indexStanding(index, event);
    switch (event.type) {
      case "task.created":
        index.created ??= ref(event);
        index.named = ref(event);
        break;
      case "task.renamed":
        index.named = ref(event);
        break;
      case "step.committed":
        index.lastStep = ref(event);
        break;
      case "task.completed":
        index.completed = ref(event);
        break;
      case "task.failed":
        index.failed = ref(event);
        break;
      case "task.cancelled":
        index.cancelled = ref(event);
        break;
      case "visit.counted":
        index.visit.set(event.stage ?? "", ref(event));
        break;
      case "output.accepted":
        index.output.set(event.stage ?? "", ref(event));
        break;
      default:
        indexGate(index, event);
        break;
    }
  }
  return index;
}

/** The events of what several types set and end, each the last word while it stands. */
function indexStanding(index: LogIndex, event: OfsEvent): void {
  // The due time of a waiting command stage is set and cleared by several types, each the last
  // word while it stands (`retry.ts`), so they are taken together rather than case by case.
  if (RETRY_DUE_EVENTS.has(event.type)) index.retryDue = ref(event);
  // The resolution a person recorded is set and ended by two types, each the last word while
  // it stands (`resolution.ts`), so they are taken together as well.
  if (RESOLVED_EVENTS.has(event.type)) index.resolved = ref(event);
  if (PAUSE_EVENTS.has(event.type)) index.paused = ref(event);
}

/** The gate events of the log: the last opening and the answer that stands for it. */
function indexGate(index: LogIndex, event: OfsEvent): void {
  if (event.type === "gate.opened")
    index.gateOpened.set(event.payload.gateId, ref(event));
  else if (event.type === "gate.answered")
    index.gateAnswered.set(event.payload.gateId, ref(event));
  // An answer counts for the opening it was given in (decision 254).
  else if (event.type === "gate.reopened")
    index.gateAnswered.delete(event.payload.gateId);
}
