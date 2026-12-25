/**
 * The path of a task: the stages it went through, the one it is at, and those ahead of it when
 * nothing goes wrong. A stage of the blueprint that is none of these is not on it.
 */
import type { PathState, PathStep } from "../../kit/path-list.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { type StepsAheadData, NO_STEPS } from "./ahead-read.ts";
import { isLastStop, type PathMarks } from "./checkpoint-read.ts";
import { holdersOf, lastInside, placeCheckpoints } from "./path-places.ts";
import type { ClosedGateData } from "./closed-gates.tsx";
import type { BlueprintData, TaskData } from "./reads.ts";
import type { SmallSteps } from "./small-steps.ts";

const NO_MARKS: PathMarks = { preApproved: new Set(), checkpoints: [] };

/** What stands after a gate that stopped nobody. */
const GATE_NOTES = new Map<PathState, string>([
  ["closed", "not opened"],
  ["preapproved", "pre-approved"],
]);

const ENDED = new Set(["completed", "failed", "cancelled"]);

/** A task a runner has taken, of which no stage has begun. */
export const isStarting = (task: TaskData) =>
  task.status === "running" && task.stageVisits.length === 0;

/** The stage a task begins at: the one the blueprint's first edge leads to, or else its first. */
export function firstStage(blueprint: BlueprintData | null) {
  if (blueprint === null) return undefined;
  const root = blueprint.scopes.find(({ name }) => name === "root");
  const name = root?.start?.[0]?.to ?? root?.stages[0];
  return blueprint.stages.find((stage) => stage.name === name);
}

/** The stages that hold other stages, as far as the blueprint and the task's place say. */
export const scopesOf = (
  task: TaskData,
  blueprint: BlueprintData | null,
): ReadonlySet<string> =>
  new Set([
    ...(blueprint?.stages ?? [])
      .filter(({ kind }) => kind === "scope")
      .map(({ name }) => name),
    ...task.position.scopes,
  ]);

/** How the stage the task is at is drawn, by the task's status. */
function hereState(task: TaskData): PathState {
  if (
    task.holds !== undefined &&
    task.holds.length > 0 &&
    !ENDED.has(task.status)
  )
    return "wait";
  switch (task.status) {
    case "failed":
      return "fail";
    case "waiting_gate":
      return "wait";
    case "cancelled":
      return "cancelled";
    default:
      return "run";
  }
}

/** A step of the path, with the visits of it that can be opened, by their number from 1. */
export interface TaskStep extends PathStep {
  readonly visits: readonly number[];
}

/** What the path is made of, beyond the task itself. */
export interface PathReads {
  readonly blueprint: BlueprintData | null;
  readonly ahead?: StepsAheadData;
  /** The gates that were evaluated and did not open. */
  readonly closed?: readonly ClosedGateData[];
  /** The gates approved ahead, and the factory's checkpoints with what the task did at each. */
  readonly marks?: PathMarks;
  readonly small?: SmallSteps;
}

/** The visits of each stage that has a row, in the order the task was last at them. */
function visitsOf(
  task: TaskData,
  scopes: ReadonlySet<string>,
  small: SmallSteps,
): ReadonlyMap<string, readonly number[]> {
  const visits = new Map<string, readonly number[]>();
  for (const [at, { stage }] of task.stageVisits.entries()) {
    if (scopes.has(stage) || small.has(at + 1)) continue;
    const before = visits.get(stage) ?? [];
    visits.delete(stage);
    visits.set(stage, [...before, at + 1]);
  }
  return visits;
}

/** The stage the task is at, or was when it stopped. One that has ended well is at none. */
function placeOf(
  task: TaskData,
  scopes: ReadonlySet<string>,
  visited: readonly string[],
): string | undefined {
  if (task.status === "completed" || task.status === "queued") return undefined;
  const { stage } = task.position;
  // Between the stages of a scope and what comes after it, the last of them.
  return stage === undefined || scopes.has(stage) ? visited.at(-1) : stage;
}

interface GateMark {
  readonly stage: string;
  readonly gate: string;
  readonly state: PathState;
}

/** What the last word on each gate of the task was, in the order it was said. */
function gateMarks(
  task: TaskData,
  closed: readonly ClosedGateData[],
  { preApproved }: PathMarks,
): readonly GateMark[] {
  const said = [
    ...closed.map(({ stage = "", gate, at }) => ({
      at,
      stage,
      gate,
      state: "closed" as const,
    })),
    ...(task.answeredGates ?? []).map(({ id, stage, gate, openedAt }) => ({
      at: openedAt,
      stage,
      gate,
      state: preApproved.has(id) ? ("preapproved" as const) : ("done" as const),
    })),
    ...task.openGates.map(({ stage, gate, openedAt }) => ({
      at: openedAt,
      stage,
      gate,
      state: "wait" as const,
    })),
  ]
    .toSorted((a, b) => (Date.parse(a.at) || 0) - (Date.parse(b.at) || 0))
    // The same word twice says nothing: a gate of its stage's name is no row, and that stage waits.
    // Nor is the gate the runtime opens where an answer sent the task: its checkpoint says it.
    .filter(({ stage, gate }) => gate !== stage && !isLastStop(gate));
  const last = new Map<string, GateMark>();
  for (const one of said) {
    const key = `${one.stage}/${one.gate}`;
    last.delete(key);
    last.set(key, one);
  }
  return [...last.values()];
}

/** The stages ahead of a task that has not ended. */
const nextOf = (
  { status }: TaskData,
  { steps }: StepsAheadData = NO_STEPS,
): readonly string[] =>
  ENDED.has(status) ? [] : steps.map(({ stage }) => stage);

/**
 * The steps in their order: what the task went through (a stage it came back to stands where it was
 * last), the stage it is at, and the stages ahead. After each stage it went through come its gates
 * that were asked or stayed closed, and after any stage the factory's checkpoints there. A stage
 * that ran and is ahead again is ahead, without the gates of the last time.
 */
export function pathOf(task: TaskData, reads: PathReads): TaskStep[] {
  const { blueprint, closed = [], marks = NO_MARKS } = reads;
  const { small = new Map<number, number>() } = reads;
  const scopes = scopesOf(task, blueprint);
  const visits = visitsOf(task, scopes, small);
  const visited = [...visits.keys()];
  const at = placeOf(task, scopes, visited);
  const isOver = ENDED.has(task.status);
  const next = nextOf(task, reads.ahead).filter((stage) => stage !== at);
  const ran = visited.filter((stage) => stage !== at && !next.includes(stage));
  if (at !== undefined) ran.push(at);

  const holders = holdersOf(blueprint);
  const gates = new Map<string | undefined, GateMark[]>();
  for (const one of gateMarks(task, closed, marks)) {
    const { stage } = one;
    // A gate of a scope stands after the last stage in it.
    const after =
      visits.has(stage) || stage === at
        ? stage
        : (lastInside(stage, ran, holders) ?? ran.at(-1));
    gates.set(after, [...(gates.get(after) ?? []), one]);
  }
  const checkpoints = placeCheckpoints(marks.checkpoints, {
    ran,
    next,
    holders,
    foldedInto: new Map(
      [...small].map(([n, into]) => [
        task.stageVisits[n - 1]?.stage ?? "",
        task.stageVisits[into - 1]?.stage ?? "",
      ]),
    ),
  });
  const here = hereState(task);
  // The stage is done while what waits has a row of its own.
  const waitsApart =
    gates.get(at)?.some(({ state }) => state === "wait") === true ||
    checkpoints.get(at ?? "")?.some(({ did }) => did === "stopped") === true;

  const stageStep = (name: string, state: PathState): TaskStep => {
    const those = visits.get(name) ?? [];
    return {
      id: `path/${name}`,
      name: stageName(name),
      known: name,
      state,
      times: those.length,
      visits: those,
    };
  };
  const gateStep = ({ stage, gate, state }: GateMark): TaskStep => ({
    id: `path/${stage}/${gate}`,
    name: gate,
    after: true,
    state,
    note: GATE_NOTES.get(state),
    visits: [],
  });
  /** Where nothing said how far the task runs, a checkpoint is behind it once its stage is. */
  const checkpointSteps = (name: string, isBehind: boolean): TaskStep[] =>
    (checkpoints.get(name) ?? [])
      .map((mark): TaskStep => {
        const stopped = mark.did === "stopped";
        const passed = mark.did === "passed" || isBehind;
        return {
          id: `path/checkpoint/${mark.name}`,
          name: mark.name,
          after: true,
          state: stopped ? "stopped" : passed ? "done" : "ahead",
          note: stopped ? "stopped here" : "checkpoint",
          visits: [],
        };
      })
      .filter(({ state }) => !isOver || state !== "ahead");

  return [
    ...ran.flatMap((name) => {
      const state =
        name !== at ? "done" : here === "wait" && waitsApart ? "done" : here;
      return [
        stageStep(name, state),
        ...(gates.get(name) ?? []).map(gateStep),
        ...checkpointSteps(name, name !== at),
      ];
    }),
    ...next.flatMap((name) => [
      stageStep(name, "ahead"),
      ...checkpointSteps(name, false),
    ]),
  ];
}

const HERE_WORDS = new Map<PathState, string>([
  ["run", "at"],
  ["wait", "at"],
  ["stopped", "at"],
  ["fail", "failed at"],
  ["cancelled", "cancelled at"],
]);

/** Where the task is, for the line that folds its path: `at Scoping`. */
export function whereOf(
  task: TaskData,
  steps: readonly TaskStep[],
): string | undefined {
  if (task.status === "completed" || task.status === "queued")
    return task.status;
  const here = steps.findLast(({ state }) => HERE_WORDS.has(state));
  return here && `${HERE_WORDS.get(here.state)} ${here.name}`;
}
