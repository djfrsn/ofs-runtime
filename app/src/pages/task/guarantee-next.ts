/**
 * What came of a run of the checks that was not all kept, from what the task did after it. The
 * runtime decides nothing by the findings (docs/guarantees.md), so nothing is said of what may
 * come: only what is recorded.
 */
import type { FindingsData } from "./guarantee-reads.ts";
import { attemptsAllowed, type BlueprintData, type TaskData } from "./reads.ts";

/** A sentence, with the name of a stage or a gate in its middle. */
export interface NextWords {
  readonly before: string;
  readonly name?: string;
  /** The name is a gate's, and not a stage's. */
  readonly gate?: true;
  readonly after: string;
}

type NextTask = Pick<
  TaskData,
  "stageVisits" | "openGates" | "status" | "failureReason"
>;

/** A check that did not pass sends what it printed back to the agent, in the same visit. */
function sentBack(
  task: NextTask,
  run: FindingsData,
  blueprint: BlueprintData | null,
): NextWords | undefined {
  const { stage, visit, at, kind } = run;
  if (kind !== "check" || stage === undefined) return undefined;
  const again = task.stageVisits
    .find((one) => one.stage === stage && one.visit === visit)
    ?.attempts?.find(({ startedAt }) => startedAt >= at);
  if (again === undefined) return undefined;
  const limits = blueprint?.stages.find(({ name }) => name === stage);
  const most =
    limits === undefined ? "" : ` of ${attemptsAllowed(limits.maxAttempts)}`;
  const what = run.findings.some(({ status }) => status === "broken")
    ? "these numbers"
    : "what was found";
  return {
    before: "Sent back to ",
    name: stage,
    after: ` with ${what}. Attempt ${again.attempt}${most}.`,
  };
}

/** The stage the task went to when the one that checked was done: one it was at before, or not. */
function wentOn(
  { stageVisits }: NextTask,
  run: FindingsData,
  blueprint: BlueprintData | null,
): NextWords | undefined {
  const at = stageVisits.findIndex(
    ({ stage, visit }) => stage === run.stage && visit === run.visit,
  );
  const next = at < 0 ? undefined : stageVisits[at + 1];
  if (next === undefined) return undefined;
  if (next.visit === 1)
    return { before: "The task went on to ", name: next.stage, after: "." };
  const most = blueprint?.stages.find(({ name }) => name === next.stage);
  const visit = `Visit ${next.visit}${most === undefined ? "" : ` of ${most.maxVisits}`}.`;
  return next.stage === run.stage
    ? { before: "The task ran ", name: next.stage, after: ` again. ${visit}` }
    : { before: "Sent back to ", name: next.stage, after: `. ${visit}` };
}

export function nextOf(
  task: NextTask,
  run: FindingsData,
  blueprint: BlueprintData | null,
): NextWords | undefined {
  const moved = sentBack(task, run, blueprint) ?? wentOn(task, run, blueprint);
  if (moved !== undefined) return moved;
  // The answers of a gate stand on its own card, right under this one.
  const gate = task.openGates.find(({ openedAt }) => openedAt >= run.at);
  if (gate !== undefined)
    return {
      before: "The task waits on a person at the gate ",
      name: gate.gate,
      gate: true,
      after: ", below.",
    };
  if (task.status === "failed")
    return { before: "The task failed.", after: "" };
  if (task.status === "cancelled")
    return { before: "The task was cancelled.", after: "" };
  return undefined;
}
