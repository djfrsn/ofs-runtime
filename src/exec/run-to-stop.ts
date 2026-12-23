/**
 * What the executor does with the target an answer gave its task (docs/execution.md, "Running to
 * a checkpoint"): the settings of the factory, whether the task stops where it is, the gate it
 * stops at, and the answer an approval gives at a gate on the way.
 */
import { z } from "zod";
import type { EffectiveFactory, Gate, Stage } from "../model/types.js";
import type { Actor } from "./actor.js";
import { APPROVAL_BY, approvalText } from "./answerer.js";
import { ConfigError, xofs } from "./config.js";
import {
  declaredRework,
  GATE_CHOICE_EVENTS,
  lastGateChoices,
} from "./edge-gate.js";
import { chooseByCondition } from "./edge-output.js";
import type { PayloadMap } from "./events.js";
import {
  ITERATE,
  NEXT_STAGE,
  PULL_REQUEST,
  RUN_TO_GATE,
  targetText,
  type StandingRunTo,
} from "./run-to.js";
import type { Store } from "./store.js";

/** The answers of the gate where a task stops, in the order a person sees them. */
const RUN_TO_ANSWERS = ["continue", ITERATE] as const;

const Checkpoints = z.array(
  z.object({ name: z.string().min(1), stage: z.string().min(1) }),
);

/** One entry of `x-ofs.checkpoints`: a name, and the stage after which the task stops there. */
export type Checkpoint = z.output<typeof Checkpoints>[number];

/** `x-ofs.checkpoints` of the blueprint, in the order the factory lists them. */
export function checkpointsOf(
  factory: Pick<EffectiveFactory, "blueprint">,
): Checkpoint[] {
  const value = xofs(factory.blueprint?.ext ?? {}, "blueprint")["checkpoints"];
  const list = Checkpoints.safeParse(value ?? []);
  if (!list.success)
    throw new ConfigError(
      "blueprint: x-ofs.checkpoints must be a list of { name, stage }",
    );
  return list.data;
}

/** Whether the stage delivers the pull request (`x-ofs.deliver`). */
export const delivers = (stage: Stage): boolean =>
  (xofs(stage.ext, `stage ${stage.name}`)["deliver"] ?? null) !== null;

/** What `ofs answer --to` may name in this factory; `pull-request` only where a stage delivers. */
export function runTargets(
  checkpoints: readonly Checkpoint[],
  stages: readonly Stage[],
): string[] {
  const targets = [NEXT_STAGE, ...checkpoints.map((c) => c.name)];
  return stages.some(delivers) ? [...targets, PULL_REQUEST] : targets;
}

/**
 * Whether an answer at one of the stage's own gates sends the work back: the gate declares it as
 * a rework, or the edge whose condition reads it leads to a stage the task has been in. The task
 * then has not reached what it was to run to: the work is done again first.
 */
export function answerSendsBack(
  store: Store,
  taskId: string,
  stage: Stage,
  answers: readonly { gate: string; choice?: string }[],
): boolean {
  if (answers.length === 0) return false;
  if (answers.some((a) => declaredRework(stage, a.gate, a.choice))) return true;
  const picked = chooseByCondition(
    stage.to,
    stage.name,
    store.outputs(taskId),
    lastGateChoices(store.eventsOf(taskId, GATE_CHOICE_EVENTS)),
  );
  if ("failed" in picked || picked.condition?.gate === undefined) return false;
  const to = stage.to[picked.choice - 1]?.to;
  return (
    picked.condition.of === stage.name &&
    to !== undefined &&
    to !== "end" &&
    store.visitCount(taskId, to) > 0
  );
}

/**
 * What the task has reached at the end of `stage`, when it stops there; undefined when it goes
 * on. A checkpoint listed after the target counts as reached too: the route did not pass the
 * target. A target the factory no longer lists stops the task at any checkpoint.
 */
export function reachedAt(
  runTo: StandingRunTo | undefined,
  stage: Stage,
  checkpoints: readonly Checkpoint[],
): string | undefined {
  if (runTo === undefined || runTo.stopped !== undefined) return undefined;
  // A stage that ended before the answer was given is where the task left from.
  if (!runTo.ended.includes(stage.name)) return undefined;
  const { to } = runTo;
  if (to === NEXT_STAGE) return stage.kind === "leaf" ? to : undefined;
  if (to === PULL_REQUEST) return delivers(stage) ? to : undefined;
  const target = checkpoints.findIndex((c) => c.name === to);
  return checkpoints
    .slice(Math.max(0, target))
    .find((c) => c.stage === stage.name)?.name;
}

/** The `gate.opened` payload of the gate the runtime opens where the task stops. */
export function runToGate(
  gateId: string,
  stage: Stage,
  runTo: StandingRunTo,
  reached: { at: string; presented: string },
): PayloadMap["gate.opened"] {
  const { at, presented } = reached;
  const skipped =
    at === runTo.to
      ? ""
      : ` The task was to run to ${targetText(runTo.to)}; its route did not pass it, and this is the next checkpoint.`;
  const answered = runTo.answered.map(
    (a) =>
      `- gate ${a.gate} of stage ${a.stage} (${a.gateId}): ${a.choice ?? "answered"}`,
  );
  const onTheWay =
    answered.length === 0
      ? []
      : ["", "Gates that approval answered on the way:", ...answered];
  const prompt = [
    `The task ran to ${targetText(at)} and stopped after stage ${stage.name}, because of ${approvalText(runTo.approval)}.${skipped} This gate was opened by the runtime.`,
    ...onTheWay,
    "",
    "What each answer does:",
    "- continue: the task goes on, as far as --to says; without --to it goes on to the next gate that opens.",
    `- ${ITERATE}: stage ${stage.name} runs again with your note (--text), and the task stops here again.`,
  ].join("\n");
  return {
    gateId,
    gate: RUN_TO_GATE,
    mode: "completion",
    prompt,
    expectedOutputs: `One of ${RUN_TO_ANSWERS.join(", ")}.`,
    answers: [...RUN_TO_ANSWERS],
    presented,
    reached: { target: runTo.to, at, approvalGateId: runTo.approval.gateId },
  };
}

/** The answer the gate names for an approval on the way (`x-ofs.preApprovable`), if it does. */
function preApprovable(stage: Stage, gate: Gate): string | undefined {
  const where = `stage ${stage.name} gate ${gate.name}`;
  const value = xofs(gate.ext, where)["preApprovable"];
  if (value === undefined || value === null) return undefined;
  const answer = z.string().min(1).safeParse(value);
  if (!answer.success)
    throw new ConfigError(`${where}: x-ofs.preApprovable must be an answer`);
  return answer.data;
}

/**
 * The `gate.answered` payload an approval gives at a gate on the way to its target; undefined
 * when the gate waits for an answer of its own: no target stands, the task has reached it, or
 * the gate does not say that it may be answered so.
 */
export function approvalAnswer(
  runTo: StandingRunTo | undefined,
  stage: Stage,
  gate: Gate,
  opened: { gateId: string },
): PayloadMap["gate.answered"] | undefined {
  if (runTo === undefined || runTo.stopped !== undefined) return undefined;
  const choice = preApprovable(stage, gate);
  if (choice === undefined) return undefined;
  const { approval } = runTo;
  const actor: Actor = {
    kind: "runtime",
    name: `approval at gate ${approval.gate}`,
    via: "runtime",
  };
  return {
    gateId: opened.gateId,
    gate: gate.name,
    choice,
    by: APPROVAL_BY,
    channel: "runtime",
    interactive: false,
    approval,
    actor,
  };
}

/** The note of an `iterate`, after the prompt of a review stage, which holds no gate answers. */
export function withNote(prompt: string, note: string): string {
  return `${prompt}\n\n## Note from the person who sent this stage back\n${note}`;
}
