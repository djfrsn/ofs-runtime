/**
 * The steps of a task that are no row of their own: a command that succeeded at its first run, in
 * under a second, and made nothing. Each folds into the step before it, whose card names it. One that failed, or whose result the page does not know, has its own row.
 */
import { stageName } from "../../kit/stage-words.ts";
import type { ClosedGateData } from "./closed-gates.tsx";
import { followedFacts } from "./course-fold.ts";
import type { CourseData, CourseVisitData } from "./depth-reads.ts";
import type { Entry } from "./entry.ts";
import type { TaskData, VisitData } from "./reads.ts";

const SECOND = 1000;

/** Each small step's visit, and the visit it folds into; both by their number, from 1. */
export type SmallSteps = ReadonlyMap<number, number>;

/** Whether the command of a visit succeeded at once and left the work as it was. */
function succeededAtOnce({ command }: CourseVisitData): boolean {
  const [run, ...more] = command?.runs ?? [];
  return (
    run !== undefined &&
    more.length === 0 &&
    run.result === "success" &&
    run.durationMs !== undefined &&
    run.durationMs < SECOND &&
    command?.committed === false
  );
}

/** Whether something on the page is of that visit: a document, what its checks found, a gate. */
function leftSomething(
  task: TaskData,
  closed: readonly ClosedGateData[],
  { stage, visit }: VisitData,
): boolean {
  const { findings, documents = [], documentsLeftOut = [] } = task;
  return (
    documents.some(({ by }) => by?.stage === stage && by.visit === visit) ||
    documentsLeftOut.some((one) => one.stage === stage) ||
    findings?.stage === stage ||
    [...task.openGates, ...(task.answeredGates ?? []), ...closed].some(
      (gate) => gate.stage === stage,
    )
  );
}

export function smallStepsOf(
  task: TaskData,
  course: CourseData,
  closed: readonly ClosedGateData[],
  /** The stages that hold others: a step folds into one that did something itself. */
  scopes: ReadonlySet<string>,
): SmallSteps {
  const visits = new Map(course.visits.map((visit) => [visit.n, visit]));
  const small = new Map<number, number>();
  let before: number | undefined;
  for (const [at, visit] of task.stageVisits.entries()) {
    const n = at + 1;
    if (scopes.has(visit.stage)) continue;
    const did = visits.get(n);
    // The step the task is at has its row until the task has gone on.
    const isHere =
      n === task.stageVisits.length &&
      task.status !== "completed" &&
      task.position.stage === visit.stage;
    if (
      before !== undefined &&
      !isHere &&
      visit.endedAt !== undefined &&
      did !== undefined &&
      succeededAtOnce(did) &&
      !leftSomething(task, closed, visit)
    )
      small.set(n, before);
    else before = n;
  }
  return small;
}

/** The number of the visit a row is of; none for a row of something else. */
export function visitOf(entry: Entry): number | undefined {
  switch (entry.kind) {
    case "worked":
    case "stage":
    case "workers":
      return entry.n;
    case "course":
      return entry.visit.n;
    default:
      return undefined;
  }
}

/** The rows without those of small steps; the card of the row before each names it. */
export function foldSmall(
  entries: readonly Entry[],
  task: TaskData,
  small: SmallSteps,
): readonly Entry[] {
  if (small.size === 0) return entries;
  const after = new Map<number, string[]>();
  for (const [n, into] of small) {
    const name = stageName(task.stageVisits[n - 1]?.stage ?? "");
    after.set(into, [...(after.get(into) ?? []), name]);
  }
  return entries
    .filter((entry) => !small.has(visitOf(entry) ?? 0))
    .map((entry) => {
      const names = after.get(visitOf(entry) ?? 0);
      if (names === undefined) return entry;
      const followedBy = names.join(", ");
      if (entry.kind === "stage")
        return {
          ...entry,
          facts: [...(entry.facts ?? []), ...followedFacts(followedBy)],
        };
      return entry.kind === "course" && entry.visit.part !== "round"
        ? { ...entry, visit: { ...entry.visit, followedBy } }
        : entry;
    });
}
