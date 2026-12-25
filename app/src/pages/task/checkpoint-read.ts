/**
 * Checkpoints as the pages read them (the shapes are `src/ui/server/api/checkpoint-types.ts`), and
 * what each part of `kit/checkpoint.tsx`, `kit/checkpoint-pane.tsx` and `kit/gate-lines.tsx` is
 * given of them. How far an answer can send its task is served (`run-until.tsx` asks for it); the
 * reads of a task's and a blueprint's checkpoints are not, and the workbench draws their parts
 * from made-up answers (`seed-checkpoint.ts`) read here, so the day those routes exist the pages
 * need a query each and nothing else.
 */
import { z } from "zod";
import type {
  AheadStep,
  PlanStep,
  RunTarget,
  StepDoes,
} from "../../kit/checkpoint.tsx";
import type { CheckpointRow, GateRule } from "../../kit/checkpoint-pane.tsx";
import { moneyText } from "../../kit/format.ts";
import { stageLook } from "./stage-look.ts";
import { ago } from "./words.ts";
import { stageName } from "../../kit/stage-words.ts";

const Kind = z.enum(["stage", "gate", "checkpoint"]);

const Step = z.object({
  name: z.string(),
  kind: Kind,
  does: z.enum(["runs", "preapproved", "passes", "stops", "later"]),
  why: z.string().optional(),
});

const Way = {
  steps: z.array(Step).catch([]),
  branches: z.boolean().optional(),
};

const Target = z.object({
  ...Way,
  to: z.string(),
  kind: z.enum(["next", "checkpoint", "end"]),
  stopsBefore: z.string().optional(),
  recommended: z.boolean().optional(),
  refused: z.string().optional(),
});

const Answer = z.object({
  choice: z.string().optional(),
  ends: z.boolean().optional(),
  without: z.object({ ...Way, standing: z.string().optional() }).optional(),
  targets: z.array(Target).catch([]),
});

const RunUntil = z.object({
  gate: z.string(),
  alwaysStops: z.string().optional(),
  none: z.string().optional(),
  answers: z.array(Answer),
});

const TaskCheckpoints = z.object({
  runTo: z.string().optional(),
  preApproved: z
    .array(
      z.object({
        gate: z.string(),
        stage: z.string().optional(),
        byGate: z.string(),
        byGateId: z.string(),
        to: z.string(),
        at: z.string(),
      }),
    )
    .catch([]),
  reached: z
    .array(
      z.object({
        checkpoint: z.string(),
        stopped: z.boolean(),
        to: z.string(),
        sinceGate: z.string(),
        at: z.string(),
      }),
    )
    .catch([]),
  stop: z
    .object({
      checkpoint: z.string(),
      sinceGate: z.string(),
      stoppedAt: z.string(),
      stagesRun: z.number(),
      filesChanged: z.number(),
      checks: z.object({ passed: z.number(), total: z.number() }),
      cost: z.object({
        usd: z.number().nullable(),
        atLeast: z.boolean().optional(),
      }),
      iterate: z.object({ stage: z.string(), worker: z.string() }).optional(),
      ahead: z.array(
        z.object({
          name: z.string(),
          kind: Kind,
          alwaysStops: z.boolean().optional(),
          why: z.string().optional(),
        }),
      ),
    })
    .optional(),
});

const BlueprintCheckpoints = z.object({
  checkpoints: z.array(
    z.object({
      name: z.string(),
      after: z.string(),
      before: z.string().optional(),
      when: z.string().optional(),
      tasks: z.number(),
    }),
  ),
  gates: z.array(
    z.object({
      gate: z.string(),
      preApprovable: z.enum(["no", "yes", "never"]),
      why: z.string(),
    }),
  ),
  source: z.object({ file: z.string(), text: z.string() }),
});

export type RunUntilData = z.infer<typeof RunUntil>;
export type TaskCheckpointsData = z.infer<typeof TaskCheckpoints>;
export type BlueprintCheckpointsData = z.infer<typeof BlueprintCheckpoints>;

/** Each answer as read, or nothing where it is not one this version can read. */
export const readRunUntil = (answer: unknown) =>
  RunUntil.safeParse(answer).data;
export const readTaskCheckpoints = (answer: unknown) =>
  TaskCheckpoints.safeParse(answer).data;
export const readBlueprintCheckpoints = (answer: unknown) =>
  BlueprintCheckpoints.safeParse(answer).data;

const WORDS = { stage: "stage", gate: "gate", checkpoint: "checkpoint" };

type StepData = z.infer<typeof Step>;
type TargetData = z.infer<typeof Target>;
type WayData = Pick<TargetData, "steps" | "branches">;

/** What a step's badge says: a gate that stops asks a person, anything else that stops is the target. */
function doesOf({ kind, does }: StepData): StepDoes {
  if (does !== "stops") return does;
  return kind === "gate" ? "stops-for-you" : "stops-here";
}

/** Under a gate that asks a person: why no approval answers it. */
function gateSub(step: StepData, ahead: boolean): string {
  if (step.why !== undefined) return `Can't be pre-approved: it ${step.why}.`;
  return ahead
    ? "The factory's file lets no approval answer it, so the task asks you here."
    : "This answer names no target, so the task asks you here.";
}

function subOf(step: StepData, ahead: boolean): string | undefined {
  if (step.does === "preapproved")
    return "Answered by this approval and linked to it.";
  if (step.does !== "stops") return undefined;
  if (step.kind === "gate") return gateSub(step, ahead);
  return step.kind === "stage"
    ? "The task stops when this stage has ended and waits for you to continue it."
    : "The task stops here and waits for you to continue it.";
}

/** How a stage is named in a line: `stageName` for what is read, `asKnown` for the title of it. */
type Naming = (id: string) => string;
const asKnown: Naming = (id) => id;

/** The stages a way runs before it stops, the one it stops after among them. */
const stagesOf = (steps: readonly StepData[], naming: Naming) =>
  steps
    .filter(({ kind, does }) => kind === "stage" && does !== "later")
    .map(({ name }) => naming(name));

function stopText(stop: StepData | undefined, naming: Naming): string {
  if (stop === undefined) return "The task runs to its end.";
  return stop.kind === "stage"
    ? `The task stops when the stage ${naming(stop.name)} has ended.`
    : `The task stops at the ${stop.kind} ${stop.name}.`;
}

/** One sentence on a way: what runs, what is answered ahead, and where the task stops first. */
function summaryOf({ steps, branches }: WayData, naming: Naming): string {
  const stages = stagesOf(steps, naming).length;
  const ahead = steps
    .filter(({ does }) => does === "preapproved")
    .map(({ name }) => name);
  const stop = steps.find(({ does }) => does === "stops");
  // Where the way forks, the task takes one of its ways: the count is of all of them.
  const runs =
    branches === true
      ? `Up to ${stages} ${stages === 1 ? "stage runs" : "stages run"}, as the task decides its way`
      : `${stages} ${stages === 1 ? "stage runs" : "stages run"}`;
  const answered =
    ahead.length === 0
      ? ""
      : ` and ${ahead.join(", ")} ${ahead.length === 1 ? "is" : "are"} pre-approved`;
  // A way with nothing on it: the answer's own stage was the last.
  if (stages === 0 && ahead.length === 0) return stopText(stop, naming);
  return `${runs}${answered}. ${stopText(stop, naming)}`;
}

/** How a target is named on its card: the next stage, the pull request, or the checkpoint's name. */
function labelOf(to: string): string {
  if (to === "next") return "Next stage";
  return to === "pull-request" ? "The pull request" : to;
}

/** The card of an answer that names no target: the next gate, or the target that still stands. */
function withoutLabel(standing: string | undefined): string {
  if (standing === undefined) return "Next gate";
  if (standing === "next") return "Keep the next stage";
  return standing === "pull-request"
    ? "Keep the pull request"
    : `Keep ${standing}`;
}

/** The way in a line: its stages, and the gate that stops the task before the target. */
function waySub(
  way: WayData,
  kind: TargetData["kind"] | "none",
  naming: Naming,
): string {
  const stages = stagesOf(way.steps, naming);
  const stop = way.steps.find(({ does }) => does === "stops");
  const asks = stop?.kind === "gate" ? stop.name : undefined;
  if (kind === "end") {
    const last = stages.at(-1);
    const through = last === undefined ? "to the end" : `through ${last}`;
    return asks === undefined ? through : `${through} · ${asks} still asks`;
  }
  const line = stages.join(way.branches === true ? ", " : " → ");
  const stops =
    asks !== undefined
      ? `stops at ${asks}`
      : stop === undefined
        ? "to the end"
        : undefined;
  return [
    ...(line === "" ? [] : [line]),
    ...(stops === undefined ? [] : [stops]),
  ].join(" · ");
}

/** The id of the choice that names no target: what `ofs answer` does without `--to`. */
export const NO_TARGET = "";

/** The answer of a gate among those the read has: the one alone where the gate takes any words. */
function answerOf(data: RunUntilData, choice: string) {
  return (
    data.answers.find((answer) => answer.choice === choice) ??
    data.answers.find((answer) => answer.choice === undefined)
  );
}

/**
 * The choice under a gate's answers for the answer `choice`, with the way under the target that
 * is chosen; without one, and for a target this answer cannot name, the way the answer goes with
 * no target, which is what the command does without `--to`. Nothing for an answer that ends the
 * task, and for one the read does not have.
 */
export function runUntilOf(
  data: RunUntilData,
  choice: string,
  chosen: string | undefined,
) {
  const answer = answerOf(data, choice);
  const without = answer?.without;
  if (answer === undefined || without === undefined) return undefined;
  const picked = answer.targets.find(
    ({ to, refused }) => to === chosen && refused === undefined,
  );
  const way = picked ?? without;
  const ahead = picked !== undefined || without.standing !== undefined;
  const first: RunTarget = {
    id: NO_TARGET,
    label: withoutLabel(without.standing),
    sub: waySub(without, "none", stageName),
    subKnown: waySub(without, "none", asKnown),
  };
  return {
    targets: [
      first,
      ...answer.targets.map(
        (target): RunTarget => ({
          id: target.to,
          label: labelOf(target.to),
          sub:
            target.refused === undefined
              ? waySub(target, target.kind, stageName)
              : "Not with this answer",
          subKnown:
            target.refused === undefined
              ? waySub(target, target.kind, asKnown)
              : undefined,
          recommended: target.recommended,
          off: target.refused,
        }),
      ),
    ],
    chosen: picked?.to ?? NO_TARGET,
    summary: summaryOf(way, stageName),
    summaryKnown: summaryOf(way, asKnown),
    steps: way.steps.map(
      (step): PlanStep => ({
        name: step.name,
        kind: step.kind,
        hue: step.kind === "stage" ? stageLook(step.name).hue : undefined,
        words: WORDS[step.kind],
        does: doesOf(step),
        sub: subOf(step, ahead),
        locked:
          step.kind === "gate" &&
          step.does === "stops" &&
          step.why !== undefined
            ? true
            : undefined,
      }),
    ),
  };
}

/** The gates of a task that an earlier approval answered ahead, for `PreApprovedLine`. */
export const preApprovedOf = (data: TaskCheckpointsData) =>
  data.preApproved.map(({ gate, byGate, to, at }) => ({
    name: gate,
    at: byGate,
    to,
    when: at,
  }));

/** The checkpoints a task went past, for `CheckpointLine`. */
export const passedOf = (data: TaskCheckpointsData) =>
  data.reached
    .filter(({ stopped }) => !stopped)
    .map(({ checkpoint, to, at }) => ({
      name: checkpoint,
      words: `kept going: your answer runs to ${to}`,
      when: at,
    }));

function aheadWords(
  step: NonNullable<TaskCheckpointsData["stop"]>["ahead"][number],
): string {
  if (step.kind === "stage") return "runs when you continue";
  if (step.kind === "gate")
    return [
      step.alwaysStops === true ? "always stops for you" : "stops for you",
      ...(step.why === undefined ? [] : [step.why]),
    ].join(" · ");
  return step.why ?? "a checkpoint further on";
}

/** The card of a task that waits at a checkpoint; nothing while it does not. */
export function stopOf(data: TaskCheckpointsData, now: string) {
  const { stop } = data;
  if (stop === undefined) return undefined;
  const { cost, checks } = stop;
  const gate = stop.ahead.find(({ alwaysStops }) => alwaysStops === true);
  const stats: { label: string; value: string }[] = [
    { label: "Stages run", value: String(stop.stagesRun) },
    { label: "Files changed", value: String(stop.filesChanged) },
    {
      label: "Checks",
      value:
        checks.total === 0
          ? "None ran"
          : `${checks.passed} of ${checks.total} passed`,
    },
    {
      label: `Cost since ${stop.sinceGate}`,
      value:
        cost.usd === null
          ? "Not reported"
          : `${cost.atLeast === true ? "≥ " : ""}${moneyText(cost.usd)}`,
    },
  ];
  return {
    name: stop.checkpoint,
    stopped: `Stopped ${ago(stop.stoppedAt, now)}`,
    sinceGate: stop.sinceGate,
    stats,
    ahead: stop.ahead.map(
      (step): AheadStep => ({
        name: step.name,
        kind: step.kind,
        hue: step.kind === "stage" ? stageLook(step.name).hue : undefined,
        words: aheadWords(step),
        locked: step.alwaysStops === true ? true : undefined,
      }),
    ),
    stillStops: gate?.name,
    iterate: stop.iterate?.stage,
  };
}

/** The path's notes for a task with checkpoints: a gate answered ahead, and where it stopped. */
export function pathNotesOf(data: TaskCheckpointsData) {
  return {
    preApproved: new Set(data.preApproved.map(({ gate }) => gate)),
    stoppedAt: data.stop?.checkpoint,
  };
}

/** A blueprint's checkpoints, for the panel beside its drawing. */
export function paneOf(data: BlueprintCheckpointsData) {
  return {
    checkpoints: data.checkpoints.map(
      (checkpoint): CheckpointRow => ({
        name: checkpoint.name,
        place: [
          `after ${checkpoint.after}`,
          ...(checkpoint.before === undefined
            ? []
            : [`before ${checkpoint.before}`]),
          ...(checkpoint.when === undefined ? [] : [checkpoint.when]),
        ].join(" · "),
        count: `${checkpoint.tasks} ${checkpoint.tasks === 1 ? "task" : "tasks"}`,
      }),
    ),
    gates: data.gates.map(
      ({ gate, preApprovable, why }): GateRule => ({
        gate,
        rule: preApprovable,
        why,
      }),
    ),
    file: data.source.file,
    text: data.source.text,
  };
}
