/**
 * Opening an ended task again (`ofs reopen`, docs/execution.md, "Rounds"): one event begins the
 * next round, in which everything from one stage on runs again. That event holds all the round
 * needs, so a crash leaves the task in one round or the other.
 */
import { noteActor } from "./actor.js";
import { newEvent, type PayloadMap } from "./events.js";
import type { BlueprintIndex } from "./graph.js";
import { rootRunId } from "./ids.js";
import { InterventionError, type Who } from "./interventions.js";
import type { Frame, Phase, Position } from "./position.js";
import { planReopen, type Reopening, type ReopenPlan } from "./reopen-plan.js";
import { withoutOutputs } from "./rounds.js";
import type { Store } from "./store.js";

/** What the stages directly in `scope` gave, without those named in `dropped`. */
const givenIn = (
  graph: BlueprintIndex,
  outputs: Frame["results"],
  dropped: readonly string[],
  scope: string,
): Frame["results"] =>
  Object.fromEntries(
    Object.entries(outputs).filter(
      ([name]) =>
        !dropped.includes(name) &&
        graph.hasStage(name) &&
        graph.pathTo(name).at(-2) === scope,
    ),
  );

/** The position a round begins with: at `from`, with what the stages before it gave. */
function beginAt(
  graph: BlueprintIndex,
  root: Frame,
  outputs: Frame["results"],
  plan: ReopenPlan,
): Position {
  const { from, again } = plan;
  const dropped = withoutOutputs(plan);
  const [stage = from, ...path] = graph.pathTo(from);
  const frame: Frame = {
    ...root,
    results: Object.fromEntries(
      Object.entries(root.results).filter(([name]) => !dropped.includes(name)),
    ),
    gateAnswers: Object.fromEntries(
      Object.entries(root.gateAnswers).filter(
        ([, answer]) => !again.includes(answer.stage),
      ),
    ),
  };
  const phase: Phase = { kind: "enter", stage, path };
  if (path.length > 0)
    phase.given = Object.fromEntries(
      [stage, ...path.slice(0, -1)].map((scope) => [
        scope,
        givenIn(graph, outputs, dropped, scope),
      ]),
    );
  return { stack: [frame], phase };
}

/**
 * Opens a completed or failed task again: its next round begins at one stage, and everything from
 * there on runs again. Refused with an `InterventionError` that says why; nothing is then written.
 */
export function reopenTask(
  store: Store,
  graph: BlueprintIndex,
  taskId: string,
  { reason, check, ...where }: Reopening,
  who: Who,
): ReopenPlan {
  if (reason.trim() === "")
    throw new InterventionError(
      "say why the task is opened again: its worker is given the reason",
    );
  return store.transaction(() => {
    const plan = planReopen(store, graph, taskId, where);
    if ("refused" in plan) throw new InterventionError(plan.refused);
    const task = store.getTask(taskId);
    const [root] = store.getPosition(taskId).stack;
    if (root === undefined || task === undefined)
      throw new Error(`task ${taskId} has no position`);
    const failed = task.status === "failed";
    const payload: PayloadMap["task.reopened"] = {
      ...plan,
      reason,
      ended: failed ? "failed" : "completed",
      by: who.by,
      channel: who.channel ?? "api",
      position: beginAt(graph, root, store.outputs(taskId), plan),
    };
    if (failed && task.failureReason !== undefined)
      payload.previousFailure = task.failureReason;
    if (check !== undefined) payload.check = check;
    if (who.interactive !== undefined) payload.interactive = who.interactive;
    noteActor(payload, who.actor);
    Object.assign(payload, who.delegated);
    store.append(taskId, [newEvent("task.reopened", payload)], {
      runId: rootRunId(taskId),
    });
    return plan;
  });
}
