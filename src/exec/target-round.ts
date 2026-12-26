/**
 * A round the target caused (docs/execution.md, "What counts toward the limit"): the task goes
 * back only because the branch it delivers to moved and conflicts with the work. `x-ofs.maxVisits`
 * does not count such a round; `x-ofs.maxTargetRounds` bounds how many a stage may start. All of
 * it is read from the task's log, so a restart sees the same rounds.
 */
import { z } from "zod";
import type { Edge, Stage } from "../model/types.js";
import { ConfigError, xofs } from "./config.js";
import { isBehind } from "./edge-gate.js";
import type { EventType, OfsEvent } from "./events.js";
import { roundEvents } from "./rounds.js";

/**
 * `x-ofs.maxTargetRounds` when a stage does not say. One conflict is ordinary where several tasks
 * land beside each other, and two happen; at a fourth the task keeps losing the same race, which
 * another round of the same kind does not change.
 */
const DEFAULT_MAX_TARGET_ROUNDS = 3;

/** How many rounds the target caused may start at this stage. */
export function maxTargetRounds(stage: Stage): number {
  const where = `stage ${stage.name}`;
  const value = xofs(stage.ext, where)["maxTargetRounds"];
  if (value === undefined || value === null) return DEFAULT_MAX_TARGET_ROUNDS;
  const parsed = z.int().min(1).safeParse(value);
  if (!parsed.success)
    throw new ConfigError(
      `${where}: x-ofs.maxTargetRounds must be an integer >= 1`,
    );
  return parsed.data;
}

/** Whether the factory says that this edge is taken only because the target moved. */
export function edgeTargetMoved(edge: Edge): boolean {
  return xofs(edge.ext, `edge to ${edge.to}`)["targetMoved"] === true;
}

/** The event types this module reads; `store.eventsOf` is given this list. */
export const TARGET_ROUND_EVENTS = [
  "edge.chosen",
  "output.rejected",
  "stage.started",
  "task.reopened",
  "visit.counted",
] as const satisfies readonly EventType[];

/**
 * How many of a stage's `visits` entries the limit counts, from its newest `visit.counted`: none
 * from before the task was opened again.
 */
export function countedEntries(
  events: readonly OfsEvent[],
  stage: string,
  visits: number,
): number {
  const last = events.findLast(
    (e) =>
      e.type === "task.reopened" ||
      (e.type === "visit.counted" && e.stage === stage),
  );
  if (last?.type === "task.reopened") return 0;
  return last?.type === "visit.counted"
    ? (last.payload.towardLimit ?? visits)
    : visits;
}

/** The stage a round the target caused starts at, when this event starts one. */
function startsAt(event: OfsEvent): string | undefined {
  if (event.type === "edge.chosen")
    return event.payload.targetMoved ? event.payload.to : undefined;
  if (event.type !== "output.rejected") return undefined;
  const { rework } = event.payload;
  return rework?.targetMoved ? rework.to : undefined;
}

/** How many rounds the target caused have started at `stage` since the task began or was reopened. */
export function targetRounds(
  events: readonly OfsEvent[],
  stage: string,
): number {
  return roundEvents(events).filter((event) => startsAt(event) === stage)
    .length;
}

/** A round that is not over: the stage that sent the task back, and the stages entered since. */
interface TargetRound {
  until: string;
  entered: Set<string>;
}

/** Whether an edge sends the work back. A scope's `start` is no stage, so nothing is behind it. */
function sendsBack(
  started: readonly { stage?: string }[],
  from: string,
  to: string,
): boolean {
  return from !== "start" && isBehind(started, from, to);
}

/**
 * Whether the next entry of `stage` belongs to a round the target caused. The round lets each
 * stage be entered once, up to and with the stage that sent the task back (the delivery, the
 * landing). It ends early when something else sends the work back, since what follows is a round of
 * the loop again: an edge to a stage behind it, or a delivery that failed. `edge` is an edge about
 * to be taken, which the log does not hold yet.
 */
export function inTargetRound(
  events: readonly OfsEvent[],
  stage: string,
  edge?: { from: string },
): boolean {
  let rounds: TargetRound[] = [];
  const started: { stage?: string }[] = [];
  for (const event of events) {
    if (event.type === "task.reopened") rounds = [];
    else if (event.type === "stage.started") {
      started.push(event);
      for (const round of rounds) round.entered.add(event.stage ?? "");
      rounds = rounds.filter((round) => round.until !== event.stage);
    } else if (startsAt(event) !== undefined) {
      const until =
        event.type === "edge.chosen" ? event.payload.from : event.stage;
      rounds.push({ until: until ?? "", entered: new Set() });
    } else if (event.type === "output.rejected") {
      if (event.payload.rework !== undefined) rounds = [];
    } else if (event.type === "edge.chosen") {
      const { from, to } = event.payload;
      if (sendsBack(started, from, to)) rounds = [];
    }
  }
  if (edge !== undefined && sendsBack(started, edge.from, stage)) return false;
  return rounds.some((round) => !round.entered.has(stage));
}
