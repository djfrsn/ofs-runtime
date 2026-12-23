/**
 * Where the course of a task's visits meets the rows of what happened. A visit the runtime worked
 * itself (a delivery, a command) gives up its stage's row and its worker's line to the body the
 * course draws, a review says its verdict in its stage's row, and a task with more than one
 * review has a line over each. Without a course no row changes.
 */
import type { StageEnd } from "../../kit/stage-list.tsx";
import type { CourseVisitData, ReviewData } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";
import type { Entry } from "./rows.ts";
import { ago } from "./words.ts";

/** A visit of the course as a row of what happened, with what the rows around it said. */
export type CoursePart = CourseVisitData & {
  /** `round`: the line over a review, and not the visit's body. */
  readonly part?: "round";
  /** What the visit's own row said, which the body draws in its place. */
  readonly row?: { readonly end: StageEnd; readonly words: string };
  /** When the visit began, in words, for the line over a review. */
  readonly when?: string;
  /** The gate that is open again after this command ended. */
  readonly reopened?: string;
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

/** The rows of what happened, with each visit of the course in its place among them. */
export function foldCourse(
  entries: readonly Entry[],
  task: TaskData,
  now: string,
): readonly Entry[] {
  const course = new Map(
    entries
      .filter((entry): entry is CourseEntry => entry.kind === "course")
      .map(({ visit }) => [visit.n, visit]),
  );
  if (course.size === 0) return entries;
  const reviews = [...course.values()].filter(({ review }) => review).length;
  const rows = new Map<number, CoursePart["row"]>();
  const lined = new Set<number>();
  const out: Entry[] = [];
  /** The line over a review, before the first row of its visit. */
  const line = (n: number | undefined) => {
    const visit = n === undefined ? undefined : course.get(n);
    if (visit?.review === undefined || reviews < 2 || lined.has(visit.n))
      return;
    lined.add(visit.n);
    out.push({
      kind: "course",
      id: `round/${visit.n}`,
      visit: { ...visit, part: "round", when: ago(visit.startedAt, now) },
    });
  };
  for (const entry of entries) {
    const visit =
      entry.kind === "worked" ||
      entry.kind === "stage" ||
      entry.kind === "workers"
        ? course.get(entry.n ?? 0)
        : undefined;
    if (entry.kind === "course") {
      const row = rows.get(entry.visit.n);
      const reopened = reopenedBy(entry.visit, task);
      out.push({
        ...entry,
        visit: {
          ...entry.visit,
          ...(row && { row }),
          ...(reopened !== undefined && { reopened }),
        },
      });
    } else if (visit === undefined) out.push(entry);
    else if (entry.kind === "worked") {
      line(entry.n);
      out.push(
        byRuntime(visit)
          ? { ...entry, text: entry.text.replace(/^Worked for /, "Runtime · ") }
          : entry,
      );
    } else if (entry.kind === "stage") {
      line(entry.n);
      if (byRuntime(visit))
        rows.set(visit.n, { end: entry.end, words: entry.words });
      else {
        const said =
          entry.end === "done" && visit.review !== undefined
            ? reviewWords(visit.review)
            : undefined;
        const again = /^Visit \d+ · /.exec(entry.words)?.[0] ?? "";
        out.push(
          said === undefined ? entry : { ...entry, words: again + said },
        );
      }
    } else if (!byRuntime(visit)) out.push(entry);
  }
  return out;
}
