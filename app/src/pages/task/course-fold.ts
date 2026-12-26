/**
 * Where the course of a task's visits meets the rows of what happened. A visit the runtime worked
 * itself (a delivery, a command) gives up its stage's row to the body the course draws, and its
 * worker's line where that had no turn, a review says its verdict in its stage's row and has no body of its own, and a
 * task with more than one review has a line over each. Without a course no row changes.
 */
import type { LineFact } from "../../kit/line-facts.tsx";
import type { StageEnd } from "../../kit/stage-list.tsx";
import type { CourseVisitData, ReviewData } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";
import { riskOf } from "./risk-words.ts";
import type { Entry } from "./rows.ts";
import { turnsOf } from "./visit-kind.ts";
import { ago } from "./words.ts";

/** The small steps that came after a visit, for the card of its row. */
export const followedFacts = (names: string | undefined): LineFact[] =>
  names === undefined ? [] : [{ label: "Followed by", value: names }];

/** A visit of the course as a row of what happened, with what the rows around it said. */
export type CoursePart = CourseVisitData & {
  /** `round`: the line over a review, and not the visit's body. */
  readonly part?: "round";
  /** What the visit's own row said, which the body draws in its place. */
  readonly row?: {
    readonly end: StageEnd;
    readonly words: string;
    readonly brief?: string;
    readonly live?: true;
  };
  /** The names of the small steps after it that have no row of their own (`small-steps.ts`). */
  readonly followedBy?: string;
  /** When the visit began, in words, for the line over a review. */
  readonly when?: string;
  /** The gate that is open again after this command ended. */
  readonly reopened?: string;
};

type CourseEntry = Extract<Entry, { kind: "course" }>;

/** What a review came to, for the row of its stage; nothing while it has no verdict. */
export function reviewWords(review: ReviewData): string | undefined {
  if (review.skipped !== undefined) return "Review skipped";
  if (review.verdict === undefined) return undefined;
  return review.verdict === "approved" ? "Approved" : "Changes requested";
}

/** The runtime worked the visit itself: no agent's row stands for it. */
const byRuntime = (visit: CourseVisitData) =>
  visit.delivery !== undefined || visit.command !== undefined;

/**
 * The gate a command's end opened again: the visit after it is of a stage whose gate waits now and
 * was answered before the command began.
 */
export function reopenedBy(visit: CourseVisitData, task: TaskData) {
  const { command } = visit;
  if (command === undefined || command.wait !== undefined) return undefined;
  const next = task.stageVisits[visit.n];
  if (next === undefined) return undefined;
  const open = task.openGates.find(({ stage }) => stage === next.stage);
  const before = (task.answeredGates ?? []).some(
    (gate) =>
      gate.gate === open?.gate &&
      Date.parse(gate.openedAt) < Date.parse(visit.startedAt),
  );
  return open !== undefined && before ? open.gate : undefined;
}

/** A part of the course while it is put together. */
type Mutable = { -readonly [Key in keyof CoursePart]: CoursePart[Key] };

type Numbered = Extract<Entry, { kind: "worked" | "stage" | "workers" }>;

const numbered = (entry: Entry): entry is Numbered =>
  entry.kind === "worked" || entry.kind === "stage" || entry.kind === "workers";

type Row = NonNullable<CoursePart["row"]>;

/** The row of a stage that reviewed: its verdict, with how many findings there were in its card. */
function withReview(
  entry: Extract<Numbered, { kind: "stage" }>,
  review: NonNullable<CourseVisitData["review"]>,
): Entry {
  const words = entry.end === "done" ? reviewWords(review) : undefined;
  if (words === undefined) return { ...entry, reviewed: true };
  const risk = riskOf(review);
  const found: LineFact[] =
    review.skipped === undefined
      ? [{ label: "Findings", value: (review.findings ?? []).length }]
      : [];
  const facts = [...(entry.facts ?? []), ...found];
  const { brief: _, ...row } = entry;
  return { ...row, reviewed: true, words, facts, ...(risk && { risk }) };
}

/**
 * A row of a visit that has a course, as it stands with it: the runtime's own visit keeps only the
 * line over it, reworded, and its stage's row is kept for the course; a review's row says its verdict.
 */
function withCourse(
  entry: Numbered,
  visit: CourseVisitData,
  task: TaskData,
  keep: (row: Row) => void,
): Entry | undefined {
  const runtime = byRuntime(visit);
  if (entry.kind === "worked")
    return runtime
      ? { ...entry, text: entry.text.replace(/^Worked/, "Runtime worked") }
      : entry;
  if (entry.kind === "workers") {
    if (!runtime) return entry;
    // What the runtime did stands in its row; the agent's part of it is its conversation.
    return turnsOf(task, visit.n) > 0 ? { ...entry, attempts: [] } : undefined;
  }
  if (runtime) {
    const { end, words, brief, live } = entry;
    keep({
      end,
      words,
      ...(brief !== undefined && { brief }),
      ...(live && { live }),
    });
    return undefined;
  }
  return visit.review === undefined ? entry : withReview(entry, visit.review);
}

/** The visits of the course by their number, and the last row of each, after which its course stands. */
function placesOf(entries: readonly Entry[]) {
  const course = new Map<number, CourseEntry>();
  const last = new Map<number, Entry>();
  for (const entry of entries) {
    if (entry.kind === "course") course.set(entry.visit.n, entry);
    else if (numbered(entry) && entry.n !== undefined) last.set(entry.n, entry);
  }
  return { course, last };
}

/**
 * The rows of what happened, with each visit of the course in its place among them: with the rows
 * of its visit, whatever else has the same time.
 */
export function foldCourse(
  entries: readonly Entry[],
  task: TaskData,
  now: string,
): readonly Entry[] {
  const { course, last } = placesOf(entries);
  if (course.size === 0) return entries;
  const visits = [...course.values()].map(({ visit }) => visit);
  const reviews = visits.filter(({ review }) => review).length;
  const rows = new Map<number, Row>();
  const lined = new Set<number>();
  const out: Entry[] = [];
  /** The line over a review, before the first row of its visit. */
  const line = (visit: CourseVisitData) => {
    if (visit.review === undefined || reviews < 2 || lined.has(visit.n)) return;
    lined.add(visit.n);
    out.push({
      kind: "course",
      id: `round/${visit.n}`,
      visit: { ...visit, part: "round", when: ago(visit.startedAt, now) },
    });
  };
  const body = ({ id, visit }: CourseEntry): Entry => {
    const part: Mutable = { ...visit };
    const row = rows.get(visit.n);
    if (row !== undefined) part.row = row;
    const reopened = reopenedBy(visit, task);
    if (reopened !== undefined) part.reopened = reopened;
    return { kind: "course", id, visit: part };
  };
  for (const entry of entries) {
    if (entry.kind === "course") {
      // One whose visit has no row of its own stays where its time put it.
      if (!last.has(entry.visit.n) && byRuntime(entry.visit))
        out.push(body(entry));
      continue;
    }
    const mine = numbered(entry) ? course.get(entry.n ?? 0) : undefined;
    if (mine === undefined || !numbered(entry)) {
      out.push(entry);
      continue;
    }
    const { visit } = mine;
    line(visit);
    const kept = withCourse(entry, visit, task, (row) =>
      rows.set(visit.n, row),
    );
    const isLast = last.get(visit.n) === entry && byRuntime(visit);
    // The worker's line, which is the last, stands under the row of its stage here too.
    if (isLast) out.push(body(mine));
    if (kept !== undefined) out.push(kept);
  }
  return out;
}
