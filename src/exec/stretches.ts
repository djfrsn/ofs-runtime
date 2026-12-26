/**
 * The time of a task as stretches: which kinds there are, and how what the record says of a time
 * becomes a row of stretches that do not overlap and leave nothing out (`times.ts` reads the
 * record, `times-fold.ts` says what each event tells). No event, store or clock is known here.
 */
import { mergeIntervals, type Interval } from "./turn-times.js";

/** What a stretch of a task's time was spent on, in the order a report lists them. */
export const STRETCH_KINDS = [
  /** The agent thinks and writes. */
  "thinking",
  /** The agent's tool calls. */
  "commands",
  /** An agent's turn whose record does not split thinking from commands. */
  "agent",
  /** The checks of a stage, and the command of a command stage. */
  "checks",
  /** Waiting for the machine: for its work pool, or for a runner to take the task. */
  "machine-wait",
  /** Waiting until a command stage asks again (`x-ofs.run.retry`): for the forge, for a landing. */
  "forge-wait",
  /** Waiting for a person: a gate is open. */
  "approval",
  /** The setup, and the runtime's own steps. */
  "setup",
] as const;

export type StretchKind = (typeof STRETCH_KINDS)[number];

export type StretchGroup = "work" | "waiting" | "setup";

export const GROUP_OF = {
  thinking: "work",
  commands: "work",
  agent: "work",
  checks: "work",
  "machine-wait": "waiting",
  "forge-wait": "waiting",
  approval: "waiting",
  setup: "setup",
} as const satisfies Record<StretchKind, StretchGroup>;

const NO_TIMES = {
  thinking: 0,
  commands: 0,
  agent: 0,
  checks: 0,
  "machine-wait": 0,
  "forge-wait": 0,
  approval: 0,
  setup: 0,
} satisfies Record<StretchKind, number>;

/** The time of each kind, in milliseconds. */
export type KindTimes = typeof NO_TIMES;

export const noTimes = (): KindTimes => ({ ...NO_TIMES });

/** A time that is of one kind, in milliseconds since the epoch. */
export interface Span extends Interval {
  kind: StretchKind;
}

/**
 * `under` with the times of `over` made `kind`. `under` is in order, without gaps or overlaps, and
 * so is the answer: what of `over` lies outside it is dropped.
 */
export function paint(
  under: readonly Span[],
  over: readonly Interval[],
  kind: StretchKind,
): readonly Span[] {
  const marks = mergeIntervals(over.filter(({ start, end }) => end > start));
  if (marks.length === 0) return under;
  const out: Span[] = [];
  let next = 0;
  for (const span of under) {
    let from = span.start;
    for (;;) {
      const mark = marks[next];
      if (mark === undefined || mark.start >= span.end) break;
      const start = Math.max(from, mark.start);
      const end = Math.min(span.end, mark.end);
      if (end > start) {
        if (start > from)
          out.push({ kind: span.kind, start: from, end: start });
        out.push({ kind, start, end });
        from = end;
      }
      // One that goes on past this span is met again by the next.
      if (mark.end > span.end) break;
      next += 1;
    }
    if (from < span.end)
      out.push({ kind: span.kind, start: from, end: span.end });
  }
  return out;
}

/** Who a time belongs to, from `from` until the next one's. */
export interface Owner {
  from: number;
  spans: Span[];
}

/** Hands each owner its part of `spans`, neighbours of one kind as one. Both are in order. */
export function deal(spans: readonly Span[], owners: readonly Owner[]): void {
  let at = 0;
  for (const [i, owner] of owners.entries()) {
    const until = owners[i + 1]?.from ?? Number.POSITIVE_INFINITY;
    for (; at < spans.length; at += 1) {
      const span = spans[at];
      if (span === undefined || span.start >= until) break;
      const start = Math.max(span.start, owner.from);
      const end = Math.min(span.end, until);
      const last = owner.spans.at(-1);
      if (end > start) {
        if (last?.kind === span.kind && last.end === start) last.end = end;
        else owner.spans.push({ kind: span.kind, start, end });
      }
      if (span.end > until) break;
    }
  }
}
