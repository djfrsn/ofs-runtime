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
  type ScoreVerdict,
} from "../../numbers/index.js";
import type { ScoredWeekView, ScorerWeekView } from "./api-types.js";
import { readEventBody } from "./event-body.js";

/** One verdict, as far as a rate over time needs it. */
export interface VerdictMark {
  /** In ms; `NaN` when the event's time does not read as one. */
  at: number;
  /** Absent where the grade is not shown. */
  passed?: boolean;
  /** Absent in a mark that only a rate is worked out of. */
  taskId?: string;
}

const DAY = 86_400_000;
const WEEK = 7 * DAY;
/** How many weeks a scorer's course is given for. */
export const WEEKS = 12;

/**
 * The verdicts of the last twelve weeks, a week being seven days and the last one ending with the
 * day `dayStart` begins (this machine's midnight). A week without a verdict has no rate; with a
 * grade that is not shown there is neither a rate nor a number of passes.
 */
export function weeklyOf(
  marks: readonly VerdictMark[],
  dayStart: number,
): ScorerWeekView[] {
  const end = dayStart + DAY;
  return Array.from({ length: WEEKS }, (_, week) => {
    const from = end - (WEEKS - week) * WEEK;
    const mine = marks.filter(({ at }) => at >= from && at < from + WEEK);
    const view: ScorerWeekView = {
      from: new Date(from).toISOString(),
      verdicts: mine.length,
      tasks: new Set(mine.map(({ taskId }) => taskId)).size,
    };
    if (marks.some((mark) => mark.passed === undefined)) return view;
    const passed = mine.filter((mark) => mark.passed).length;
    view.passed = passed;
    view.passRate = mine.length === 0 ? null : passed / mine.length;
    return view;
  });
}

/** When a verdict was given and of which task; not whether it passed. */
export const markOf = ({ at, taskId }: ScoreVerdict): VerdictMark => ({
  at: Date.parse(at),
  taskId,
});

/** The same weeks over the verdicts of every scorer: how many tasks got one in each. */
export function scoredOf(
  marks: readonly VerdictMark[],
  dayStart: number,
): ScoredWeekView[] {
  return weeklyOf(marks, dayStart).map(({ from, tasks = 0 }) => ({
    from,
    tasks,
  }));
}

export class ScoresIndex {
  private lastSeq = 0;
  /** By scorer slug. */
  readonly scorers = new Map<string, ScorerTally>();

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
      foldScore(this.scorers, {
        ...event,
        taskId: event.taskId ?? row.taskId,
      });
    }
    this.lastSeq = max;
    return max;
  }

  get seq(): number {
    return this.lastSeq;
  }
}
