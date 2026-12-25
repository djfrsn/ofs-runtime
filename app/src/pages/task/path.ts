/** The path of a task through its factory's blueprint: each stage and gate, and where the task is. */
import type { PathState, PathStep } from "../../kit/record.tsx";
import { stageName } from "../../kit/stage-words.ts";
import type { PathMarks } from "./checkpoint-read.ts";
import type { BlueprintData, TaskData } from "./reads.ts";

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
      return "ahead";
    case "completed":
      return "done";
    default:
      return "run";
  }
}

/**
 * Every step of the blueprint in its order, nested scopes under their stage, each gate after the
 * stage it belongs to, between a start and an end. A gate that has its stage's name is no row of
 * its own: the same word twice says nothing, and the stage's row waits when that gate is open. A stage the task visited is passed; the one it
 * is at has the task's state; a scope it is inside of has it too when the task failed there.
 */
export function pathOf(
  task: TaskData,
  blueprint: BlueprintData,
  /** The gates that were evaluated and did not open, as `stage/gate`. */
  closed: ReadonlySet<string> = new Set(),
  /** The gates approved ahead, and the factory's checkpoints with what the task did at each. */
  marks: PathMarks = NO_MARKS,
): PathStep[] {
  const stages = new Map(blueprint.stages.map((stage) => [stage.name, stage]));
  const scopes = new Map(blueprint.scopes.map((scope) => [scope.name, scope]));
  const visited = new Set(task.stageVisits.map(({ stage }) => stage));
  const open = new Set(task.openGates.map((g) => `${g.stage}/${g.gate}`));
  // A gate that was asked again is what its last answer made of it.
  const answered = new Map(
    (task.answeredGates ?? []).map((g): [string, PathState] => [
      `${g.stage}/${g.gate}`,
      marks.preApproved.has(g.id) ? "preapproved" : "done",
    ]),
  );
  // A task that has ended well is at no stage, and neither is one of which none has begun.
  const before =
    task.status === "completed" || task.status === "queued" || isStarting(task);
  const at = before ? undefined : task.position.stage;
  const here = hereState(task);
  const inside = new Set(
    task.status === "completed" ? [] : task.position.scopes,
  );
  const steps: PathStep[] = [];
  const seen = new Set<string>();

  /** Whether the task visited a stage of that scope, or of a scope inside it. */
  const entered = (scope: string): boolean =>
    (scopes.get(scope)?.stages ?? []).some(
      (name) => visited.has(name) || entered(name),
    );

  function stageState(name: string): PathState {
    const gateOpen = [...open].some((key) => key.startsWith(`${name}/`));
    // The stage is done while its gate waits in a row of its own; a gate of its name has none.
    const ownRow = !open.has(`${name}/${name}`);
    if (name === at)
      return gateOpen && here === "wait" && ownRow ? "done" : here;
    if (inside.has(name))
      return here === "fail" || here === "ahead" ? here : "done";
    return visited.has(name) || entered(name) ? "done" : "ahead";
  }

  const gateState = (key: string): PathState =>
    open.has(key)
      ? "wait"
      : (answered.get(key) ?? (closed.has(key) ? "closed" : "ahead"));

  /** Where nothing said how far the task runs, a checkpoint is behind it once its stage is. */
  function checkpointState({
    stage,
    did,
  }: PathMarks["checkpoints"][number]): Pick<PathStep, "state" | "note"> {
    if (did === "stopped") return { state: "stopped", note: "stopped here" };
    const behind =
      did === "passed" || (stage !== at && stageState(stage) === "done");
    return { state: behind ? "done" : "ahead", note: "checkpoint" };
  }

  function walk(scope: string, depth: number): void {
    for (const name of scopes.get(scope)?.stages ?? []) {
      if (seen.has(name)) continue;
      seen.add(name);
      const stage = stages.get(name);
      steps.push({
        id: `stage/${name}`,
        name: stageName(name),
        known: name,
        depth,
        state: stageState(name),
      });
      if (stage?.kind === "scope") walk(name, depth + 1);
      for (const gate of stage?.gates ?? []) {
        if (gate.name === name) continue;
        const key = `${name}/${gate.name}`;
        const state = gateState(key);
        steps.push({
          id: `gate/${key}`,
          name: gate.name,
          depth,
          state,
          note: GATE_NOTES.get(state),
        });
      }
      for (const mark of marks.checkpoints)
        if (mark.stage === name)
          steps.push({
            id: `checkpoint/${mark.name}`,
            name: mark.name,
            depth,
            ...checkpointState(mark),
          });
    }
  }
  walk("root", 0);
  const start = isStarting(task)
    ? "run"
    : task.status === "queued"
      ? "ahead"
      : "done";
  return [
    { id: "start", name: "Start", depth: 0, state: start },
    ...steps,
    {
      id: "end",
      name: "End",
      depth: 0,
      state:
        task.status === "completed"
          ? "done"
          : task.finishedByHand === undefined
            ? "ahead"
            : "hand",
    },
  ];
}
