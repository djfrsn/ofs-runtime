/**
 * Checkpoints as the page of a task reads them (the shapes are
 * `src/ui/server/api/checkpoint-types.ts`), and what each part of `kit/checkpoint.tsx` and
 * `kit/gate-lines.tsx` is given of them: how far an answer can send its task (`run-until.tsx` asks
 * for it), and what the task went past and where it stopped (`checkpoints.tsx` does).
 */
import { z } from "zod";
import type {
  AheadStep,
  PlanStep,
  RunTarget,
  StepDoes,
} from "../../kit/checkpoint.tsx";
import { Cost } from "./reads.ts";
import { stageLook } from "./stage-look.ts";
import { ago, costText } from "./words.ts";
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

const PreApproved = z.object({
  gateId: z.string(),
  gate: z.string(),
  byGate: z.string(),
  answerEvent: z.string().optional(),
  to: z.string(),
  at: z.string(),
});

const Reached = z.object({
  checkpoint: z.string(),
  stopped: z.boolean(),
  to: z.string(),
  sinceGate: z.string(),
  at: z.string(),
});

const Stop = z.object({
  gateId: z.string(),
  checkpoint: z.string(),
  stage: z.string(),
  sinceGate: z.string(),
  stoppedAt: z.string(),
  stagesRun: z.array(z.string()),
  filesChanged: z.number(),
  checks: z.object({ passed: z.number(), total: z.number() }),
  cost: Cost,
  targets: z.array(z.string()),
  ahead: z.array(
    z.object({
      name: z.string(),
      kind: Kind,
      preApprovable: z.boolean().optional(),
    }),
  ),
});

const TaskCheckpoints = z.object({
  checkpoints: z
    .array(z.object({ name: z.string(), stage: z.string() }))
    .catch([]),
  runTo: z
    .object({ to: z.string(), gate: z.string() })
    .optional()
    .catch(undefined),
  preApproved: z.array(PreApproved).catch([]),
  reached: z.array(Reached).catch([]),
  // One that cannot be read leaves the gate its plain card, which answers it too.
  stop: Stop.optional().catch(undefined),
});

export type RunUntilData = z.infer<typeof RunUntil>;
export type TaskCheckpointsData = z.infer<typeof TaskCheckpoints>;
export type StopData = z.infer<typeof Stop>;

/** Each answer as read, or nothing where it is not one this version can read. */
export const readRunUntil = (answer: unknown) =>
  RunUntil.safeParse(answer).data;
export const readTaskCheckpoints = (answer: unknown) =>
  TaskCheckpoints.safeParse(answer).data;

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

/** Whether a target is one of the two that are no checkpoint. */
export const isPlainTarget = (to: string) =>
  to === "next" || to === "pull-request";

/** A target in the middle of a sentence. */
export function targetWords(to: string): string {
  if (to === "next") return "the next stage";
  return to === "pull-request" ? "the pull request" : to;
}

/** Whether an answer was given where the task last stopped, at the gate the runtime opens there. */
export const isLastStop = (gate: string) => gate === "run-to";

/** The gate an answer was given at, in the middle of a sentence. */
export const gateWords = (gate: string) =>
  isLastStop(gate) ? "the last stop" : gate;

/** The checkpoints a task went past, for `CheckpointLine`. */
export const passedOf = (data: TaskCheckpointsData) =>
  data.reached
    .filter(({ stopped }) => !stopped)
    .map(({ checkpoint, to, sinceGate, at }) => ({
      name: checkpoint,
      words: `kept going: the answer at ${gateWords(sinceGate)} sent it to ${targetWords(to)}`,
      at,
    }));

function aheadWords({
  kind,
  preApprovable,
}: StopData["ahead"][number]): string {
  if (kind === "stage") return "can run after you continue";
  if (kind === "checkpoint") return "a checkpoint further on";
  return preApprovable === true
    ? "stops for you, unless your answer runs past it"
    : "stops for you";
}

/** "Spec, Implement and Security check ran." */
function ranWords(stages: readonly string[], naming: Naming): string {
  const names = stages.map(naming);
  const last = names.at(-1);
  if (last === undefined) return "No stage has ended since.";
  return names.length === 1
    ? `${last} ran.`
    : `${names.slice(0, -1).join(", ")} and ${last} ran.`;
}

/** What the card of a task that waits at a checkpoint is given. */
export function stopOf(stop: StopData, now: string) {
  const { checks } = stop;
  return {
    name: stop.checkpoint,
    stopped: `Stopped ${ago(stop.stoppedAt, now)}`,
    ran: ranWords(stop.stagesRun, stageName),
    ranKnown: ranWords(stop.stagesRun, asKnown),
    stats: [
      { label: "Stages run", value: String(stop.stagesRun.length) },
      { label: "Files changed", value: String(stop.filesChanged) },
      {
        label: "Checks",
        value:
          checks.total === 0
            ? "None ran"
            : `${checks.passed} of ${checks.total} passed`,
      },
      {
        label: `Cost since ${gateWords(stop.sinceGate)}`,
        value: costText(stop.cost) ?? "Not reported",
      },
    ],
    ahead: stop.ahead.map(
      (step): AheadStep => ({
        name: step.name,
        kind: step.kind,
        hue: step.kind === "stage" ? stageLook(step.name).hue : undefined,
        words: aheadWords(step),
      }),
    ),
  };
}

/** What the path marks for a task with checkpoints. */
export interface PathMarks {
  /** The ids of the gates an answer approved ahead. */
  readonly preApproved: ReadonlySet<string>;
  /** Each checkpoint, the stage it stands after, and what the task did there. */
  readonly checkpoints: readonly {
    readonly name: string;
    readonly stage: string;
    /** Absent where nothing said how far the task runs when it came there. */
    readonly did?: "stopped" | "passed" | undefined;
  }[];
}

/** `stopped` is where the task waits now: one it stopped at and went on from is passed. */
export function pathMarksOf(data: TaskCheckpointsData): PathMarks {
  const reached = new Set(data.reached.map(({ checkpoint }) => checkpoint));
  return {
    preApproved: new Set(data.preApproved.map(({ gateId }) => gateId)),
    checkpoints: data.checkpoints.map(({ name, stage }) => ({
      name,
      stage,
      did:
        data.stop?.checkpoint === name
          ? "stopped"
          : reached.has(name)
            ? "passed"
            : undefined,
    })),
  };
}
