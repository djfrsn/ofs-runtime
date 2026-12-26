/**
 * What kind of stage a visit is of, by what the task recorded in it and never by the stage's name:
 * each kind has data of its own on the page of the visit (`visit.tsx`).
 */
import { stageName } from "../../kit/stage-words.ts";
import type { CourseVisitData, VisitDepthData } from "./depth-reads.ts";
import type { AnsweredGateData, TaskData, VisitData } from "./reads.ts";
import type { VisitWorkerData } from "./visit-worker-read.ts";
import { between, durationText } from "./words.ts";

export type StageKind =
  | "agent"
  | "review"
  | "delivery"
  | "command"
  /** A command that is started again until it says it is done, as one that waits for a check. */
  | "wait"
  /** A person's answer was what the stage was for: no agent worked in it, and it changed nothing. */
  | "answer";

type Command = NonNullable<CourseVisitData["command"]>;

const waits = ({ wait, runs }: Command) =>
  wait !== undefined || runs.some(({ result }) => result === "retry");

/** The visit made a commit, or its work stood at another commit when it ended. */
export const madeChange = (depth: VisitDepthData | null | undefined) =>
  depth != null &&
  (depth.commits.length > 0 ||
    (depth.baseCommit !== undefined &&
      depth.headCommit !== undefined &&
      depth.baseCommit !== depth.headCommit));

export function kindOf(
  visit: VisitData,
  course: CourseVisitData | undefined,
  depth: VisitDepthData | null | undefined,
  answered: readonly AnsweredGateData[],
): StageKind {
  if (course?.delivery !== undefined) return "delivery";
  if (course?.review !== undefined) return "review";
  if (course?.command !== undefined)
    return waits(course.command) ? "wait" : "command";
  // A gate that was answered while an agent worked is a part of that work.
  return answered.length > 0 && !workedIn(visit, depth) && !madeChange(depth)
    ? "answer"
    : "agent";
}

/** The gates that were opened in visit `n` and answered, oldest first. */
export function answersIn(
  task: TaskData,
  n: number,
): readonly AnsweredGateData[] {
  const visit = task.stageVisits[n - 1];
  if (visit === undefined) return [];
  const from = Date.parse(visit.startedAt);
  // A gate may be answered after its visit ended, and is opened before the stage is entered again.
  const next = task.stageVisits
    .slice(n)
    .find(({ stage }) => stage === visit.stage);
  const to = next === undefined ? Infinity : Date.parse(next.startedAt);
  return (task.answeredGates ?? []).filter(({ stage, openedAt }) => {
    const at = Date.parse(openedAt);
    return stage === visit.stage && at >= from && at < to;
  });
}

/** Who answered, in the words of the record. */
export const answererOf = ({ actor, answerer }: AnsweredGateData) =>
  actor?.name ?? answerer;

/** An answer in a line: "Ship by sam · waited 4m". */
export function answerWords(gate: AnsweredGateData): string {
  const { choice, openedAt, answeredAt } = gate;
  const who = answererOf(gate);
  const by = who === undefined ? "" : ` by ${who}`;
  const waited =
    answeredAt === undefined
      ? ""
      : ` · waited ${durationText(between(openedAt, answeredAt))}`;
  return `${stageName(choice ?? "answered")}${by}${waited}`;
}

/** The workers of a visit in which several worked, each at its place; undefined for any other. */
export function severalIn(
  visit: VisitData | undefined,
): readonly VisitWorkerData[] | undefined {
  const workers = visit?.workers ?? [];
  return workers.length > 1 ? workers : undefined;
}

/** Whether the turn that runs is of this one of several workers. */
export const isAtWork = (
  { id, turnInProgress }: TaskData,
  { session }: VisitWorkerData,
) => turnInProgress?.sessionKey === `${id}:${session}`;

/**
 * How many turns the worker of a visit has had, with the one it is in and those that were cut or
 * failed. A visit without any has no conversation. `place` is that of the worker among those of the
 * visit, from 1; the visit has none at any other.
 */
export function turnsOf(task: TaskData, n: number, place = 1): number {
  const several = severalIn(task.stageVisits[n - 1]);
  if (several === undefined) return place === 1 ? turnsOfOnly(task, n) : 0;
  const { turns = 0, turnsBegun = 0 } = several[place - 1] ?? {};
  return Math.max(turnsBegun, turns);
}

/** A server that does not say how many began says how many completed, and which one runs. */
function turnsOfOnly(task: TaskData, n: number): number {
  const visit = task.stageVisits[n - 1];
  if (visit?.worker === undefined) return 0;
  const { turnInProgress: turn } = task;
  const isIn =
    turn !== undefined &&
    (turn.kind ?? "stage") === "stage" &&
    (turn.stage ?? visit.stage) === visit.stage &&
    n === task.stageVisits.length &&
    visit.endedAt === undefined;
  return Math.max(visit.turnsBegun ?? 0, visit.turns + (isIn ? 1 : 0));
}

/** Whether an agent did the stage's own work: a turn that only picks the way on after it is none. */
export const ranAgent = (depth: VisitDepthData | null | undefined) =>
  (depth?.turns ?? []).some(({ kind }) => kind === "stage");

/** The same, by what the task's own answer says for as long as the visit in depth is not there. */
export const workedIn = (
  { turns, model }: VisitData,
  depth: VisitDepthData | null | undefined,
) => (depth == null ? turns > 0 || model !== undefined : ranAgent(depth));
