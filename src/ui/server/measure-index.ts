/**
 * Per factory, the verdicts of every scorer, folded from the log and kept up to date by reading
 * only the events appended since the last read (the log is append-only, so nothing read changes).
 * Only the Measure route uses it, so the other views pay nothing for it.
 */
import type { Store } from "../../exec/store.js";
import {
  foldScore,
  SCORE_EVENT_TYPES,
  type ScorerTally,
} from "../../numbers/index.js";
import type { ScoredWeekView, ScorerWeekView } from "./api-types.js";
import { readEventBody } from "./event-body.js";

/** One verdict, as far as a rate over time needs it. */
export interface VerdictMark {
  /** In ms; `NaN` when the event's time does not read as one. */
  at: number;
  passed: boolean;
  /** Absent in a mark that only a rate is worked out of. */
  taskId?: string;
}

const DAY = 86_400_000;
const WEEK = 7 * DAY;
/** How many weeks a scorer's course is given for. */
export const WEEKS = 12;

function slugOf(payload: unknown): string {
  if (typeof payload !== "object" || payload === null) return "";
  const slug: unknown = Reflect.get(payload, "slug");
  return typeof slug === "string" ? slug : "";
}

/**
 * The verdicts of the last twelve weeks, a week being seven days and the last one ending with the
 * day `dayStart` begins (this machine's midnight). A week without a verdict has no rate.
 */
export function weeklyOf(
  marks: readonly VerdictMark[],
  dayStart: number,
): ScorerWeekView[] {
  const end = dayStart + DAY;
  return Array.from({ length: WEEKS }, (_, week) => {
    const from = end - (WEEKS - week) * WEEK;
    const mine = marks.filter(({ at }) => at >= from && at < from + WEEK);
    const passed = mine.filter((mark) => mark.passed).length;
    return {
      from: new Date(from).toISOString(),
      verdicts: mine.length,
      passed,
      passRate: mine.length === 0 ? null : passed / mine.length,
      tasks: new Set(mine.map(({ taskId }) => taskId)).size,
    };
  });
}

/** The same weeks over every scorer: how many tasks got a verdict in each. */
export function scoredOf(
  history: ReadonlyMap<string, readonly VerdictMark[]>,
  dayStart: number,
): ScoredWeekView[] {
  const all = [...history.values()].flat();
  return weeklyOf(all, dayStart).map(({ from, tasks = 0 }) => ({
    from,
    tasks,
  }));
}

export class ScoresIndex {
  private lastSeq = 0;
  /** By scorer slug. */
  readonly scorers = new Map<string, ScorerTally>();
  /** By scorer slug: when each verdict was given and whether it passed, in the log's order. */
  readonly history = new Map<string, VerdictMark[]>();

  private readonly store: Store;

  constructor(store: Store) {
    this.store = store;
  }

  /** Reads the events appended since the last call. Returns the new highest sequence number. */
  refresh(): number {
    const max = this.store.maxSeq();
    if (max <= this.lastSeq) return this.lastSeq;
    for (const row of this.store.rawEvents({
      afterSeq: this.lastSeq,
      types: SCORE_EVENT_TYPES,
    })) {
      if (row.seq > max) break;
      const event = readEventBody(row.body);
      if (event === undefined) continue;
      this.fold({ ...event, taskId: event.taskId ?? row.taskId });
    }
    this.lastSeq = max;
    return max;
  }

  /** Folds one event into the tallies, and a verdict it added into the history. */
  private fold(event: Parameters<typeof foldScore>[1]): void {
    const slug = slugOf(event.payload);
    const before = this.scorers.get(slug)?.verdicts ?? 0;
    foldScore(this.scorers, event);
    const tally = this.scorers.get(slug);
    const newest = tally?.last[0];
    if (tally === undefined || tally.verdicts === before) return;
    if (newest === undefined) return;
    const marks = this.history.get(slug) ?? [];
    marks.push({
      at: Date.parse(newest.at),
      passed: newest.passed,
      taskId: newest.taskId,
    });
    this.history.set(slug, marks);
  }

  get seq(): number {
    return this.lastSeq;
  }
}
