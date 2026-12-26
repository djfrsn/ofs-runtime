/**
 * Where the course of a task's visits meets the rows of what happened. A visit the runtime worked
 * itself (a delivery, a command) gives up its stage's row and its worker's line to the body the
 * course draws, a review says its verdict in its stage's row, and a task with more than one
 * review has a line over each. Without a course no row changes.
 */
import type { StageEnd } from "../../kit/stage-list.tsx";
import type { CourseVisitData, ReviewData } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";
import { riskOf } from "./risk-words.ts";
import type { Entry } from "./rows.ts";
import { ago } from "./words.ts";

/** A visit of the course as a row of what happened, with what the rows around it said. */
export type CoursePart = CourseVisitData & {
  /** `round`: the line over a review, and not the visit's body. */
  readonly part?: "round";
  /** What the visit's own row said, which the body draws in its place. */
  readonly row?: {
    readonly end: StageEnd;
    readonly words: string;
    readonly live?: { readonly before: string };
  };
  /** The small steps after it that have no row of their own: `then Label` (`small-steps.ts`). */
  readonly followedBy?: string;
  /** When the visit began, in words, for the line over a review. */
  readonly when?: string;
  /** The gate that is open again after this command ended. */
  readonly reopened?: string;
  /** The review is of a merge that was resolved by hand. */
  readonly resolution?: boolean;
};

type CourseEntry = Extract<Entry, { kind: "course" }>;

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** What a review came to, for the row of its stage; nothing while it has no verdict. */
export function reviewWords(review: ReviewData): string | undefined {
  if (review.skipped !== undefined) return "Review skipped";
  if (review.verdict === undefined) return undefined;
  const verdict =
    review.verdict === "approved" ? "Approved" : "Changes requested";
  return `${verdict} · ${plural(review.findings.length, "finding")}`;
}

/** The runtime worked the visit itself: no agent's row stands for it. */
const byRuntime = (visit: CourseVisitData) =>
  visit.delivery !== undefined || visit.command !== undefined;

/**
 * The gate a command's end opened again: the visit after it is of a stage whose gate waits now and
 * was answered before the command began.
 */
function reopenedBy(visit: CourseVisitData, task: TaskData) {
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

/** A delivery met a conflict before this review, and no review was made since: it is of the resolution. */
function ofResolution(visit: CourseVisitData, all: readonly CourseVisitData[]) {
  if (visit.review === undefined) return false;
  const before = all.filter((one) => one.n < visit.n);
  const conflict = before.findLast((one) =>
    one.delivery?.syncs.some(({ outcome }) => outcome === "conflict"),
  );
  return (
    conflict !== undefined &&
    !before.some((one) => one.n > conflict.n && one.review !== undefined)
  );
}

/** A part of the course while it is put together. */
type Mutable = { -readonly [Key in keyof CoursePart]: CoursePart[Key] };

type Numbered = Extract<Entry, { kind: "worked" | "stage" | "workers" }>;

const numbered = (entry: Entry): entry is Numbered =>
  entry.kind === "worked" || entry.kind === "stage" || entry.kind === "workers";

type Row = NonNullable<CoursePart["row"]>;

/**
 * A row of a visit that has a course, as it stands with it: the runtime's own visit keeps only the
 * line over it, reworded, and its stage's row is kept for the course; a review's row says its verdict.
 */
function withCourse(
  entry: Numbered,
  visit: CourseVisitData,
  keep: (row: Row) => void,
): Entry | undefined {
  const runtime = byRuntime(visit);
  if (entry.kind === "worked")
    return runtime
      ? { ...entry, text: entry.text.replace(/^Worked for /, "Runtime · ") }
      : entry;
  if (entry.kind === "workers") return runtime ? undefined : entry;
  if (runtime) {
    const { end, words, live } = entry;
    keep({ end, words, ...(live && { live }) });
    return undefined;
  }
  const said =
    entry.end === "done" && visit.review !== undefined
      ? reviewWords(visit.review)
      : undefined;
  const again = /^Visit \d+ · /.exec(entry.words)?.[0] ?? "";
  if (said === undefined) return entry;
  const risk =
    visit.review?.skipped === undefined ? undefined : riskOf(visit.review);
  return { ...entry, words: again + said, ...(risk && { risk }) };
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
 * The rows of what happened, with each visit of the course in its place among them: right after
 * the rows of its visit, whatever else has the same time.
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
    if (ofResolution(visit, visits)) part.resolution = true;
    return { kind: "course", id, visit: part };
  };
  for (const entry of entries) {
    if (entry.kind === "course") {
      // One whose visit has no row of its own stays where its time put it.
      if (!last.has(entry.visit.n)) out.push(body(entry));
      continue;
    }
    const mine = numbered(entry) ? course.get(entry.n ?? 0) : undefined;
    if (mine === undefined || !numbered(entry)) {
      out.push(entry);
      continue;
    }
    const { visit } = mine;
    line(visit);
    const kept = withCourse(entry, visit, (row) => rows.set(visit.n, row));
    if (kept !== undefined) out.push(kept);
    if (last.get(visit.n) === entry) out.push(body(mine));
  }
  return out;
}
