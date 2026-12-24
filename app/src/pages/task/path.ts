/** The path of a task through its factory's blueprint: each stage and gate, and where the task is. */
import type { PathState, PathStep } from "../../kit/record.tsx";
import type { BlueprintData, TaskData } from "./reads.ts";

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
): PathStep[] {
  const stages = new Map(blueprint.stages.map((stage) => [stage.name, stage]));
  const scopes = new Map(blueprint.scopes.map((scope) => [scope.name, scope]));
  const visited = new Set(task.stageVisits.map(({ stage }) => stage));
  const open = new Set(task.openGates.map((g) => `${g.stage}/${g.gate}`));
  const answered = new Set(
    (task.answeredGates ?? []).map((g) => `${g.stage}/${g.gate}`),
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

  function walk(scope: string, depth: number): void {
    for (const name of scopes.get(scope)?.stages ?? []) {
      if (seen.has(name)) continue;
      seen.add(name);
      const stage = stages.get(name);
      steps.push({ id: `stage/${name}`, name, depth, state: stageState(name) });
      if (stage?.kind === "scope") walk(name, depth + 1);
      for (const gate of stage?.gates ?? []) {
        if (gate.name === name) continue;
        const key = `${name}/${gate.name}`;
        const state = open.has(key)
          ? "wait"
          : answered.has(key)
            ? "done"
            : closed.has(key)
              ? "closed"
              : "ahead";
        steps.push({
          id: `gate/${key}`,
          name: gate.name,
          depth,
          state,
          note: state === "closed" ? "not opened" : undefined,
        });
      }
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

/** The stages of the blueprint the task has not started, in their order; scopes are no rows. */
export function notStarted(task: TaskData, blueprint: BlueprintData): string[] {
  if (task.status === "completed") return [];
  const visited = new Set(task.stageVisits.map(({ stage }) => stage));
  return blueprint.stages
    .filter(({ kind, name }) => kind === "leaf" && !visited.has(name))
    .map(({ name }) => name);
}
