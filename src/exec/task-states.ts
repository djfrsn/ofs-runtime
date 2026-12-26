/**
 * The states a factory sums its stages up in (`x-ofs.states`, docs/execution.md, "States of a
 * task"), and how far a task is in them. The states a task has are recorded when it is created and
 * when it is moved to the factory's present files, so an old task reads as it was. Everything here
 * comes from the task's log and its status; the control room folds the same events by itself.
 */
import type { OfsEvent, TaskStatusValue } from "./events.js";
import type {
  PartStanding,
  StatePart,
  StateView,
  TaskMark,
  TaskStates,
} from "./states-types.js";

/** A stage of a state. */
export interface StageEntry {
  stage: string;
  /** The ways out that say its work is good, for a stage that has several; left out, its only one. */
  to?: string[];
}

/** One state as the factory file names it: the parts that must be green. */
export interface StateDefinition {
  name: string;
  /** Stages of the blueprint, at any depth. */
  stages?: StageEntry[];
  /** What is said of the landed commit from outside the task (`ofs mark`). */
  marks?: string[];
  /** The marks only a person, or a delegate with the right, may give. */
  personMarks?: string[];
}

/** What a task's log says of the stages it has been in and of its marks. */
export interface StageTrace {
  /** The stages it has been in, in the order it last came to them, each with where the task
   * went from it, `false` while it has not left it. */
  stages: Map<string, string | false>;
  /** The stage it goes to now, until that one starts. */
  next?: string | undefined;
  marks: Map<string, TaskMark>;
}

/** The event types a trace is read from. */
export const TRACE_LOG_TYPES = [
  "stage.started",
  "edge.chosen",
  "mark.given",
  "task.reopened",
] as const;

export const newTrace = (): StageTrace => ({
  stages: new Map(),
  marks: new Map(),
});

/**
 * The work goes back to `stage`: it, and all that came after it, is to be done again. The marks
 * were given to what came of that work, so they go with it when any of it was done.
 */
function goBack(trace: StageTrace, stage: string): void {
  if (!trace.stages.has(stage)) return;
  let after = false;
  let undone = false;
  for (const [name, done] of trace.stages) {
    after ||= name === stage;
    if (!after) continue;
    undone ||= done !== false;
    trace.stages.delete(name);
  }
  if (undone) trace.marks.clear();
}

/** `stage.started`: also of a stage that is entered again without an edge to it. */
export function stageStarted(trace: StageTrace, stage: string): void {
  goBack(trace, stage);
  trace.stages.set(stage, false);
  trace.next = undefined;
}

/** `edge.chosen`: a stage is left with its checks passed and its gates answered. */
export function edgeChosen(trace: StageTrace, from: string, to: string): void {
  if (trace.stages.has(from)) trace.stages.set(from, to);
  if (to === "end") {
    trace.next = undefined;
    return;
  }
  goBack(trace, to);
  trace.next = to;
}

/** `task.reopened`: `stage` and all that came after it is to be done again. */
export function reopenedAt(trace: StageTrace, stage: string): void {
  goBack(trace, stage);
  trace.next = stage;
}

/** `mark.given`. */
export function markGiven(trace: StageTrace, given: TaskMark): void {
  const { mark, result, commit, link, reason } = given;
  trace.marks.set(mark, {
    mark,
    result,
    commit,
    ...(link !== undefined && { link }),
    ...(reason !== undefined && { reason }),
  });
}

/** The trace of a task's events, in log order; events of other types are passed over. */
export function traceOf(events: readonly OfsEvent[]): StageTrace {
  const trace = newTrace();
  for (const event of events)
    if (event.type === "stage.started") {
      if (event.stage !== undefined) stageStarted(trace, event.stage);
    } else if (event.type === "edge.chosen")
      edgeChosen(trace, event.payload.from, event.payload.to);
    else if (event.type === "mark.given") markGiven(trace, event.payload);
    else if (event.type === "task.reopened")
      reopenedAt(trace, event.payload.from);
  return trace;
}

/** How the stage a task is at stands, by the task's status. */
const AT_STAGE = {
  queued: "waiting",
  running: "running",
  waiting_gate: "waiting",
  waiting_retry: "waiting",
  failed: "failed",
  cancelled: "open",
  // A task run for one stage ends without leaving it (`ofs run --stage`).
  completed: "green",
} as const satisfies Record<TaskStatusValue, PartStanding>;

/** What the parts of a task's states are read from. */
export interface StatesInput {
  definitions: readonly StateDefinition[];
  trace: StageTrace;
  status: TaskStatusValue;
  /** Whether the task can no longer come to a stage it has not been in, on the route it took. */
  leftOut: (stage: string) => boolean;
}

function stageStanding(
  input: StatesInput,
  { stage, to: good }: StageEntry,
): PartStanding {
  const { trace, status, leftOut } = input;
  const went = trace.stages.get(stage);
  if (went !== undefined && went !== false)
    return good === undefined || good.includes(went) ? "green" : "failed";
  if (went === undefined) {
    if (trace.next === stage) return AT_STAGE[status];
    return status === "completed" || leftOut(stage) ? "not-needed" : "open";
  }
  const last = [...trace.stages.keys()].findLast(
    (name) => trace.stages.get(name) === false,
  );
  // Of a task that ended inside a stage that holds others, only the innermost is done.
  // Nor does one that ended at a stage whose good ways out are named say that it took one.
  return status === "completed" && (stage !== last || good !== undefined)
    ? "open"
    : AT_STAGE[status];
}

function markPart(name: string, given: TaskMark | undefined): StatePart {
  if (given === undefined) return { name, kind: "mark", is: "open" };
  const { mark: _name, result, ...said } = given;
  const is = result === "green" ? "green" : "failed";
  return { name, kind: "mark", is, ...said };
}

/**
 * How far the task is; undefined when its factory named no states and nobody gave it a mark. A
 * state whose parts are all left out is not reached by them and holds none after it back.
 */
export function statesView(input: StatesInput): TaskStates | undefined {
  const { definitions, trace } = input;
  const out: TaskStates = { states: [] };
  const named = new Set<string>();
  let before = true;
  for (const state of definitions) {
    const marks = [...(state.marks ?? []), ...(state.personMarks ?? [])];
    for (const mark of marks) named.add(mark);
    const parts = [
      ...(state.stages ?? []).map((entry) => ({
        name: entry.stage,
        kind: "stage" as const,
        is: stageStanding(input, entry),
      })),
      ...marks.map((name) => markPart(name, trace.marks.get(name))),
    ];
    const needed = parts.filter(({ is }) => is !== "not-needed");
    const green = needed.filter(({ is }) => is === "green").length;
    before &&= green === needed.length;
    const reached = before && green > 0;
    if (reached) out.reached = state.name;
    out.states.push({
      name: state.name,
      reached,
      green,
      of: needed.length,
      parts,
    });
  }
  const others = [...trace.marks.values()].filter(
    ({ mark }) => !named.has(mark),
  );
  if (others.length > 0) out.marks = others;
  return out.states.length > 0 || others.length > 0 ? out : undefined;
}

/** The first state that is not reached and still needs something; undefined when none does. */
export const nextState = ({ states }: TaskStates): StateView | undefined =>
  states.find(({ reached, of }) => !reached && of > 0);
