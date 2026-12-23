/**
 * Checkpoints as the pages will read them (NOT SERVED YET: the shapes are
 * `src/ui/server/api/checkpoint-types.ts`), and what each part of `kit/checkpoint.tsx`,
 * `kit/checkpoint-pane.tsx` and `kit/gate-lines.tsx` is given of them. Nothing asks a server for
 * them: the workbench draws the parts from made-up answers (`seed-checkpoint.ts`) read here, so
 * the day the routes exist the pages need a query each and nothing else.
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

const Kind = z.enum(["stage", "gate", "checkpoint"]);

const Step = z.object({
  name: z.string(),
  kind: Kind,
  does: z.enum(["runs", "preapproved", "passes", "stops", "later"]),
  why: z.string().optional(),
});

const Target = z.object({
  to: z.string(),
  kind: z.enum(["next", "checkpoint", "end"]),
  stopsBefore: z.string().optional(),
  recommended: z.boolean().optional(),
  steps: z.array(Step),
});

const RunUntil = z.object({
  gate: z.string(),
  alwaysStops: z.string().optional(),
  targets: z.array(Target),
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

/** What a step's badge says: a checkpoint that stops is the target, a gate that stops asks a person. */
function doesOf({ kind, does }: StepData): StepDoes {
  if (does !== "stops") return does;
  return kind === "checkpoint" ? "stops-here" : "stops-for-you";
}

function subOf(step: StepData): string | undefined {
  if (step.does === "preapproved")
    return "Answered by this approval and linked to it.";
  if (step.does !== "stops") return undefined;
  if (step.kind === "checkpoint")
    return "The task stops here and waits for you to continue it.";
  return step.why === undefined
    ? undefined
    : `Can't be pre-approved: it ${step.why}.`;
}

/** One sentence on a way: what runs, what is answered ahead, and where the task stops first. */
function summaryOf(steps: readonly StepData[]): string {
  const stages = steps.filter(
    ({ kind, does }) => kind === "stage" && does === "runs",
  ).length;
  const ahead = steps
    .filter(({ does }) => does === "preapproved")
    .map(({ name }) => name);
  const stop = steps.find(({ does }) => does === "stops");
  const runs = `${stages} ${stages === 1 ? "stage runs" : "stages run"}`;
  const answered =
    ahead.length === 0
      ? ""
      : ` and ${ahead.join(", ")} ${ahead.length === 1 ? "is" : "are"} pre-approved`;
  const stops =
    stop === undefined
      ? "The task runs to its end."
      : `The task stops at the ${stop.kind} ${stop.name}.`;
  return `${runs}${answered}. ${stops}`;
}

/** How a target is named on its card: the next stage, the pull request, or the checkpoint's name. */
const LABELS = { next: "Next stage", end: "The pull request" };

function targetSub(target: z.infer<typeof Target>, always?: string): string {
  const stages = target.steps
    .filter(({ kind, does }) => kind === "stage" && does === "runs")
    .map(({ name }) => name);
  if (target.kind === "end") {
    const last = stages.at(-1);
    const through = last === undefined ? "to the end" : `through ${last}`;
    return always === undefined ? through : `${through} · ${always} still asks`;
  }
  const way = stages.join(" → ");
  if (target.kind === "checkpoint" || target.stopsBefore === undefined)
    return way;
  return `${way} · stops at ${target.stopsBefore}`;
}

/** The choice under a gate's answers, with the way under the target that is chosen. */
export function runUntilOf(
  data: RunUntilData,
  chosen: string | undefined,
): {
  readonly targets: readonly RunTarget[];
  readonly chosen: string;
  readonly summary: string;
  readonly steps: readonly PlanStep[];
} {
  const picked =
    data.targets.find(({ to }) => to === chosen) ??
    data.targets.find(({ recommended }) => recommended === true) ??
    data.targets[0];
  const steps = picked?.steps ?? [];
  return {
    targets: data.targets.map((target) => ({
      id: target.to,
      label: target.kind === "checkpoint" ? target.to : LABELS[target.kind],
      sub: targetSub(target, data.alwaysStops),
      recommended: target.recommended,
    })),
    chosen: picked?.to ?? "",
    summary: summaryOf(steps),
    steps: steps.map((step) => ({
      name: step.name,
      kind: step.kind,
      hue: step.kind === "stage" ? stageLook(step.name).hue : undefined,
      words: WORDS[step.kind],
      does: doesOf(step),
      sub: subOf(step),
      locked:
        step.kind === "gate" && step.does === "stops" && step.why !== undefined
          ? true
          : undefined,
    })),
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
export function paneOf(data: BlueprintCheckpointsData): {
  readonly checkpoints: readonly CheckpointRow[];
  readonly gates: readonly GateRule[];
  readonly file: string;
  readonly text: string;
} {
  return {
    checkpoints: data.checkpoints.map((checkpoint) => ({
      name: checkpoint.name,
      place: [
        `after ${checkpoint.after}`,
        ...(checkpoint.before === undefined
          ? []
          : [`before ${checkpoint.before}`]),
        ...(checkpoint.when === undefined ? [] : [checkpoint.when]),
      ].join(" · "),
      count: `${checkpoint.tasks} ${checkpoint.tasks === 1 ? "task" : "tasks"}`,
    })),
    gates: data.gates.map(({ gate, preApprovable, why }) => ({
      gate,
      rule: preApprovable,
      why,
    })),
    file: data.source.file,
    text: data.source.text,
  };
}
