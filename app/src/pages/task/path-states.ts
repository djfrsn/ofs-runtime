/**
 * The path of a task under the states of its factory: which stage stands under which state, and
 * which state is open. Pure, so each rule is tested alone.
 */
import {
  type PartData,
  shownStates,
  type StateData,
  type StatesData,
} from "../../data/task-states.ts";
import { firstWords } from "../../kit/first-words.ts";
import type { PathGroup } from "../../kit/path-groups.tsx";
import { ELSEWHERE, type PathState } from "../../kit/path-list.tsx";
import { stageName } from "../../kit/stage-words.ts";
import type { StateStand } from "../../kit/states.tsx";
import { ENDED, type TaskStep } from "./path.ts";
import { holdersOf } from "./path-places.ts";
import type { BlueprintData, TaskData } from "./reads.ts";
import type { SmallSteps } from "./small-steps.ts";

/** A stage of the path with the gates and checkpoints after it. */
interface Unit {
  readonly stage: string;
  readonly steps: readonly TaskStep[];
  /** The state it is a part of, by its place among them, and the part. */
  readonly of?: { readonly state: number; readonly part: PartData } | undefined;
}

export interface TaskPathGroup extends Omit<PathGroup, "steps" | "after"> {
  readonly steps: readonly TaskStep[];
  readonly after: readonly TaskStep[];
}

interface Reads {
  readonly blueprint: BlueprintData | null;
  readonly small: SmallSteps;
  /** The whole path (`pathOf`). */
  readonly steps: readonly TaskStep[];
  readonly states: StatesData;
}

const STEP_OF = {
  passed: "done",
  running: "run",
  waiting: "wait",
  failed: "fail",
  open: "ahead",
  "not-needed": "ahead",
} satisfies Record<PartData["is"], PathState>;

/** The part a stage is, or else the part that is the nearest stage around it. */
function partOf(
  stage: string,
  states: readonly StateData[],
  holders: ReturnType<typeof holdersOf>,
): Unit["of"] {
  const seen = new Set<string>();
  for (
    let name: string | undefined = stage;
    name !== undefined && !seen.has(name);
    name = holders.get(name)
  ) {
    seen.add(name);
    for (const [state, { parts }] of states.entries()) {
      const part = parts.find(
        (one) => one.kind === "stage" && one.name === name,
      );
      if (part !== undefined) return { state, part };
    }
  }
  return undefined;
}

/**
 * A stage as its state counts it. A part that failed says nothing of the stages inside it. What the
 * task did at it before it was sent back does not count any more: the stage is ahead again, without
 * the gates of that time.
 */
function counted(unit: Unit, isOver: boolean): Unit {
  const { steps, of } = unit;
  const [stage, ...after] = steps;
  if (stage?.state !== "done" || of === undefined) return unit;
  if (of.part.is === "failed" && of.part.name === unit.stage)
    return { ...unit, steps: [{ ...stage, state: "fail" }, ...after] };
  if (of.part.is !== "open" || isOver || isHere(after)) return unit;
  return { ...unit, steps: [{ ...stage, state: "ahead" }] };
}

const isAhead = ({ steps: [step] }: Unit) => step?.state === "ahead";

function unitsOf(task: TaskData, reads: Reads): readonly Unit[] {
  const holders = holdersOf(reads.blueprint);
  const units: { stage: string; steps: TaskStep[] }[] = [];
  for (const step of reads.steps) {
    const last = units.at(-1);
    if (step.after === true && last !== undefined) last.steps.push(step);
    else units.push({ stage: step.known ?? step.name, steps: [step] });
  }
  const all = units.map((unit) =>
    counted(
      { ...unit, of: partOf(unit.stage, reads.states.states, holders) },
      ENDED.has(task.status),
    ),
  );
  return [...all.filter((unit) => !isAhead(unit)), ...all.filter(isAhead)];
}

/** A part that has no step on the path: a mark, a stage not come to, or one folded into another. */
function missingStep(
  task: TaskData,
  part: PartData,
  small: SmallSteps,
): TaskStep {
  const { name, kind, is, reason } = part;
  const into = [...small]
    .filter(
      ([n]) => kind === "stage" && task.stageVisits[n - 1]?.stage === name,
    )
    .map(([, n]) => n);
  return {
    id: `path/${kind === "mark" ? "mark/" : ""}${name}`,
    name: stageName(name),
    known: name,
    state: STEP_OF[is],
    note: is === "failed" && reason ? firstWords(reason) : undefined,
    visits: [...new Set(into)],
    ...(into.length > 0 && { folded: true }),
  };
}

const stepsOf = (units: readonly Unit[]) => units.flatMap(({ steps }) => steps);
const isHere = (steps: readonly TaskStep[]) =>
  steps.some(({ state }) => !ELSEWHERE.has(state));

/** The row of a part that failed and is ahead again, while the task mends it, says so in a note. */
const failedBefore = (step: TaskStep, part: PartData): TaskStep =>
  part.is === "failed" && step.state === "ahead" && step.known === part.name
    ? { ...step, note: step.note ?? "failed" }
    : step;

/**
 * The rows of a part: its own, or those of the stages inside it. When it failed and none of them
 * did, its own row comes after them and says so. One that has its own row, ahead again since it
 * failed, gets no second.
 */
function partSteps(
  task: TaskData,
  part: PartData,
  reads: { readonly units: readonly Unit[]; readonly small: SmallSteps },
): readonly TaskStep[] {
  const units = reads.units.filter(({ of }) => of?.part === part);
  const steps = stepsOf(units).map((step) => failedBefore(step, part));
  const isSaid =
    part.is === "failed"
      ? units.some(({ stage }) => stage === part.name) ||
        steps.some(({ state }) => state === "fail")
      : steps.length > 0 || part.is === "not-needed";
  return isSaid ? steps : [...steps, missingStep(task, part, reads.small)];
}

/** The mark of the row that folds the stages before the first state. */
function earlyStand(steps: readonly TaskStep[]): StateStand {
  const here = steps.find(({ state }) => !ELSEWHERE.has(state))?.state;
  if (here === "fail" || here === "run") return here;
  if (here !== undefined) return here === "cancelled" ? "open" : "wait";
  const ahead = steps.filter(({ state }) => state === "ahead").length;
  if (ahead === 0) return "done";
  return ahead === steps.length ? "open" : "run";
}

/**
 * The stages of no state that come before the first one of a state, in one row. It names that state:
 * the timeline counts its own "earlier stages", the visits that are not shown.
 */
function earlyGroup(units: readonly Unit[], state: string): TaskPathGroup {
  const steps = stepsOf(units);
  return {
    id: "early",
    name: `${units.length} ${units.length === 1 ? "stage" : "stages"} before ${state}`,
    stand: earlyStand(steps),
    early: true,
    open: isHere(steps),
    steps,
    after: [],
  };
}

/**
 * The stages before the first one of a state in one row, then a row for each state with what it
 * needs. A stage of no state that comes later stands after the state before it. Open is the row the
 * task is in; where it is in none, the state that is under way.
 */
export function pathGroups(task: TaskData, reads: Reads): TaskPathGroup[] {
  const { states, small } = reads;
  const units = unitsOf(task, reads);
  const first = units.findIndex(({ of }) => of !== undefined);
  const early = first === -1 ? units : units.slice(0, first);
  const after = new Map<number, Unit[]>();
  let last = 0;
  for (const unit of units.slice(early.length)) {
    if (unit.of !== undefined) last = unit.of.state;
    else after.set(last, [...(after.get(last) ?? []), unit]);
  }
  const groups = shownStates(states, task).map(
    ({ name, stand, count }, at) => ({
      id: `state/${name}`,
      name,
      stand,
      count:
        stand === "done" && states.states[at]?.of !== 0 ? undefined : count,
      steps: (states.states[at]?.parts ?? []).flatMap((part) =>
        partSteps(task, part, { units, small }),
      ),
      after: stepsOf(after.get(at) ?? []),
    }),
  );
  const isElsewhere =
    isHere(stepsOf(early)) || groups.some((group) => isHere(group.after));
  const open =
    groups.find(({ steps }) => isHere(steps)) ??
    groups.find(
      ({ stand }) => !isElsewhere && stand !== "done" && stand !== "open",
    );
  return [
    ...(early.length === 0
      ? []
      : [earlyGroup(early, states.states[0]?.name ?? "")]),
    ...groups.map((group) => ({ ...group, open: group === open })),
  ];
}
