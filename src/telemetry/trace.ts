/**
 * The trace of one task (docs/telemetry.md): what its event log tells and what the runtime recorded
 * of its own operations, as one tree, with each moment given to one owner. The log's side of the
 * time is that of `ofs show --times` (`src/exec/times.ts`), so the two cannot disagree on how long
 * the agent worked or a person was waited for. Nothing here reads a store or a clock.
 */
import type { TimedTurn } from "../exec/command-times.js";
import { isCheckRun } from "../exec/check-runs.js";
import type { OfsEvent } from "../exec/events.js";
import type { StretchKind } from "../exec/stretches.js";
import {
  type TaskTimes,
  taskTimes,
  type TimesOptions,
  type VisitTimes,
} from "../exec/times.js";
import { type LogOperation, type LogSpan, logSpans } from "./log-spans.js";
import {
  type Facts,
  type Operation,
  type RecordedSpan,
  ruleOf,
  type Size,
  type SpanEnd,
  type WaitCause,
} from "./names.js";
import { type Owned, type Owner, sharesOf, type Shares } from "./owners.js";
import type { RecordedTask } from "./read.js";

export interface TraceSpan {
  id: string;
  /** The span this one ran inside; the spans without one are the stages, in order. */
  parent?: string;
  /** Which process recorded it; absent for what the log tells. */
  process?: string;
  name: Operation | LogOperation;
  /** `factory`: from the event log. `runtime`: recorded. */
  layer: "factory" | "runtime";
  feature?: string;
  /** Milliseconds since the epoch. */
  startedAt: number;
  /** Absent while it runs. */
  durationMs?: number;
  end?: SpanEnd;
  waitedMs?: number;
  waitedFor?: WaitCause;
  size?: Size;
  facts?: Facts;
}

export interface Trace extends Shares {
  task: string;
  state: "running" | "completed" | "failed" | "cancelled";
  /** The time on the clock: `owners` and `notRecordedMs` add up to it. */
  wallMs: number;
  spans: TraceSpan[];
  /**
   * Stages without a recorded operation, by the id of their span: nothing says what the runtime did
   * in them.
   */
  withoutDetail: string[];
  /** Operations that the processes of this task had no room for, whatever task they were of. */
  dropped: number;
  /** The recorded operations are there and could not be read. */
  unreadable?: true;
}

export interface TraceAsk {
  task: string;
  state: Trace["state"];
  events: readonly OfsEvent[];
  turns: readonly TimedTurn[];
  times: TimesOptions & { now: number };
  recorded: RecordedTask;
}

/** Whose a stretch of the log is. `setup` is nobody's: only a recorded operation explains it. */
const OWNER_OF = {
  thinking: "agent",
  commands: "agent",
  agent: "agent",
  checks: "factory",
  "machine-wait": "waiting",
  "forge-wait": "waiting",
  approval: "person",
  setup: undefined,
} as const satisfies Record<StretchKind, Owner | undefined>;

const endOf = (span: RecordedSpan, now: number): number =>
  span.durationMs === undefined
    ? Math.max(now, span.startedAt)
    : span.startedAt + span.durationMs;

/** The operations that are a step of the task: what the log tells of a step is inside one of them. */
const STEPS: ReadonlySet<Operation> = new Set(["step.run", "edge.choose"]);

/**
 * When each check ended. Its `check.ran` is written with what followed the check (the commit, the
 * delivery), so the check itself was over before the operations that began after it.
 */
function checkEnds(
  events: readonly OfsEvent[],
  recorded: readonly RecordedSpan[],
  now: number,
): Map<string, number> {
  const latest = recorded
    .filter(({ name }) => !STEPS.has(name))
    .toSorted((a, b) => b.startedAt - a.startedAt);
  const ends = new Map<string, number>();
  for (const event of events) {
    if (!isCheckRun(event)) continue;
    const { durationMs } = event.payload;
    let end = Date.parse(event.time);
    for (const span of latest)
      if (span.startedAt < end && endOf(span, now) > end - durationMs)
        end = span.startedAt;
    ends.set(event.id, end);
  }
  return ends;
}

/** When the runner that had the task died, when no other took the task up since. */
function diedAt(recorded: readonly RecordedSpan[]): number | undefined {
  const cut = recorded.findLast(({ end }) => end === "interrupted");
  if (cut?.durationMs === undefined) return undefined;
  return recorded.some(
    (one) => one.process !== cut.process && one.startedAt > cut.startedAt,
  )
    ? undefined
    : cut.startedAt + cut.durationMs;
}

/** A stretch of the task, with the stage visit it is of. */
interface Piece {
  /** The id of the visit's span. */
  of: string;
  kind: StretchKind;
  start: number;
  end: number;
}

const visitId = (index: number): string => `stage-${index}`;

function piecesOf(times: TaskTimes, now: number): Piece[] {
  const visits: VisitTimes[] = [times.beforeFirstStage, ...times.visits];
  return visits
    .flatMap(({ attempts }, index) =>
      attempts.flatMap(({ stretches }) =>
        stretches.map(({ kind, start, ms }) => {
          const from = Date.parse(start);
          const end = ms === undefined ? Math.max(now, from) : from + ms;
          return { of: visitId(index), kind, start: from, end };
        }),
      ),
    )
    .toSorted((a, b) => a.start - b.start);
}

/** The spans of the stages, and before them that of the time before the first when there was any. */
function stageSpans(times: TaskTimes, pieces: readonly Piece[]): TraceSpan[] {
  const before = { name: "before-stages" as const, facts: undefined };
  const visits = times.visits.map(({ stage = "?", visit = 1 }) => ({
    name: "stage" as const,
    facts: { stage, visit },
  }));
  return [before, ...visits].flatMap(({ name, facts }, index) => {
    const id = visitId(index);
    const own = pieces.filter(({ of }) => of === id);
    const [first] = own;
    const last = own.at(-1);
    if (first === undefined || last === undefined) return [];
    const span: TraceSpan = {
      id,
      name,
      layer: "factory",
      startedAt: first.start,
      durationMs: last.end - first.start,
    };
    if (facts !== undefined) span.facts = facts;
    return [span];
  });
}

/**
 * The waits, which the log tells by what is missing in it. One is over when the runtime began to
 * work, which the log says only with the first event of that work.
 */
function waitSpans(
  pieces: readonly Piece[],
  recorded: readonly RecordedSpan[],
): LogSpan[] {
  const out: LogSpan[] = [];
  for (const [index, { kind, start, end: until }] of pieces.entries()) {
    if (kind !== "machine-wait" && kind !== "forge-wait") continue;
    const work = recorded.find(
      ({ startedAt, waitedFor }) =>
        waitedFor === undefined && startedAt > start && startedAt < until,
    );
    const end = work?.startedAt ?? until;
    const name = kind === "machine-wait" ? "wait.machine" : "wait.retry";
    const id = `wait-${index}`;
    out.push({ id, name, startedAt: start, durationMs: end - start });
  }
  return out;
}

/** What the log tells, with an end for what died with its runner. */
function toldBy(ask: TraceAsk, noted: NonNullable<TimesOptions["noted"]>) {
  const { events, times, state } = ask;
  const spans = logSpans(events, noted.checkEnds ?? new Map());
  const last = Date.parse(events.at(-1)?.time ?? "");
  for (const span of spans) {
    if (span.durationMs !== undefined || span.name === "gate") continue;
    if (times.live !== undefined && state === "running") continue;
    const end = noted.diedAt ?? last;
    span.durationMs = Math.max(0, end - span.startedAt);
    span.end = "interrupted";
  }
  return spans;
}

/** Gives each span the one it ran inside: a step of the runtime, or else its stage. */
function placing(
  recorded: readonly RecordedSpan[],
  pieces: readonly Piece[],
  now: number,
) {
  const ids = new Set(recorded.map(({ id }) => id));
  const steps = recorded.filter(({ name }) => STEPS.has(name));
  const stageAt = (time: number): string | undefined =>
    (pieces.findLast(({ start }) => start <= time) ?? pieces[0])?.of;
  return {
    recorded: ({ parent, startedAt }: RecordedSpan) =>
      parent !== undefined && ids.has(parent) ? parent : stageAt(startedAt),
    told: ({ startedAt }: LogSpan) =>
      steps.findLast(
        (step) => step.startedAt <= startedAt && startedAt < endOf(step, now),
      )?.id ?? stageAt(startedAt),
  };
}

/** `span` as the trace gives it: without what is not known of it. */
function shown(
  span: Omit<RecordedSpan, "name" | "process" | "feature"> &
    Pick<TraceSpan, "name" | "layer" | "process" | "feature">,
  parent: string | undefined,
): TraceSpan {
  const out: TraceSpan = {
    id: span.id,
    name: span.name,
    layer: span.layer,
    startedAt: span.startedAt,
  };
  if (parent !== undefined) out.parent = parent;
  if (span.process !== undefined) out.process = span.process;
  if (span.feature !== undefined) out.feature = span.feature;
  if (span.durationMs !== undefined) out.durationMs = span.durationMs;
  if (span.end !== undefined) out.end = span.end;
  if (span.waitedMs !== undefined) out.waitedMs = span.waitedMs;
  if (span.waitedFor !== undefined) out.waitedFor = span.waitedFor;
  if (span.size !== undefined) out.size = span.size;
  if (span.facts !== undefined) out.facts = span.facts;
  return out;
}

function ownerOf({ name, waitedFor }: RecordedSpan): Owner {
  if (waitedFor !== undefined) return "waiting";
  return ruleOf(name).ofFactory === true ? "factory" : "runtime";
}

/** Everything that had some of the task's time, for `sharesOf`. */
function ownedBy(
  pieces: readonly Piece[],
  told: readonly LogSpan[],
  recorded: readonly RecordedSpan[],
  now: number,
): Owned[] {
  const out: Owned[] = [];
  // The log's stretches hold no setup step and no step of the end: these are the factory's.
  for (const { name, startedAt: start, durationMs } of told) {
    if (name !== "setup" && name !== "finally") continue;
    const end = durationMs === undefined ? now : start + durationMs;
    out.push({ owner: "factory", start, end: Math.max(start, end) });
  }
  for (const { kind, start, end } of pieces) {
    const owner = OWNER_OF[kind];
    if (owner !== undefined) out.push({ owner, start, end });
  }
  for (const span of recorded)
    out.push({
      owner: ownerOf(span),
      start: span.startedAt,
      end: endOf(span, now),
    });
  return out;
}

/** Whether anything was done in the stage: one that was only waited in has nothing to tell. */
const worked = (pieces: readonly Piece[], id: string): boolean =>
  pieces.some(
    ({ of, kind }) =>
      of === id && OWNER_OF[kind] !== "waiting" && kind !== "approval",
  );

export function traceOf(ask: TraceAsk): Trace {
  const { task, state, events, turns, times: options, recorded } = ask;
  const { now } = options;
  const noted: NonNullable<TimesOptions["noted"]> = {
    checkEnds: checkEnds(events, recorded.spans, now),
  };
  const died = options.live === undefined ? diedAt(recorded.spans) : undefined;
  if (died !== undefined) noted.diedAt = died;
  const times = taskTimes(events, turns, { ...options, noted });
  const pieces = piecesOf(times, now);
  const told = toldBy(ask, noted);
  const stages = stageSpans(times, pieces);
  const place = placing(recorded.spans, pieces, now);
  const from = pieces[0]?.start ?? now;
  const to = from + times.task.wallMs;
  const operations = recorded.spans.map((span) =>
    shown({ ...span, layer: "runtime" }, place.recorded(span)),
  );
  const withDetail = new Set(operations.map(({ parent }) => parent));
  const trace: Trace = {
    task,
    state,
    wallMs: times.task.wallMs,
    ...sharesOf(ownedBy(pieces, told, recorded.spans, now), from, to),
    spans: [
      ...stages,
      ...[...told, ...waitSpans(pieces, recorded.spans)].map((span) =>
        shown({ ...span, layer: "factory" }, place.told(span)),
      ),
      ...operations,
    ],
    withoutDetail: stages
      .map(({ id }) => id)
      .filter((id) => !withDetail.has(id) && worked(pieces, id)),
    dropped: recorded.dropped,
  };
  if (recorded.unreadable === true) trace.unreadable = true;
  return trace;
}
