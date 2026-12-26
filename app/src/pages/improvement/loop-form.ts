/**
 * A new self-improvement loop as its form has it: what the person typed, the draft that is sent,
 * and the file as it would be written. The file is built by the function the server writes it with
 * (`src/app/act-automation-file.ts`).
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import {
  type LoopDraft,
  type LoopField,
  loopFile,
  type LoopSchedule,
  slugOf,
} from "../../../../src/app/act-automation-file.ts";
import type { LogSignalKind } from "../../../../src/improve/signals.ts";
import type { Ask } from "../../data/reads.ts";

const Choices = z.object({
  now: z.string(),
  zone: z.object({ name: z.string(), offsetMinutes: z.number() }),
  stages: z.array(z.object({ name: z.string(), starts: z.boolean() })),
  /** The stage that proposes an improvement; without one no loop starts a proposal. */
  proposing: z.string().optional(),
  scorers: z.array(z.object({ name: z.string(), stages: z.array(z.string()) })),
  problem: z.string().optional(),
});
export type LoopChoices = z.infer<typeof Choices>;

export const loopFormPath = (factory: string) =>
  `/api/factory/${encodeURIComponent(factory)}/loop-form`;

/** What can be chosen in the form: the machine's zone, the stages and the scorers. */
export const loopFormQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["loop-form", factory],
    queryFn: async (): Promise<LoopChoices> => {
      const path = loopFormPath(factory);
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return Choices.parse(await reply.json());
    },
  });

/** Every kind of problem a loop can watch, all of them at once first, and then those of the design. */
export const PROBLEMS = {
  any: "Any problem",
  "check-failed": "Failed checks",
  rework: "Work sent back",
  "permission-denied": "Commands not allowed",
  "output-rejected": "Rejected output",
  kickback: "Sent back by a person",
  "edge-rejected": "Refused edge answers",
  "gate-rejected": "Refused gate decisions",
  "visit-limit": "Visit limits reached",
  "task-failed": "Failed tasks",
  retried: "Retried tasks",
  reopened: "Tasks opened again",
  cancelled: "Cancelled tasks",
  error: "Errors",
  "judge-failed": "Failed judges",
} satisfies Record<LogSignalKind | "any", string>;

/** What is wrong, by the field that says it. */
export type LoopErrors = Partial<Record<LoopField, string>>;

/** The fields, as typed: a number that is half typed is still text, and nothing chosen is empty. */
export interface LoopForm {
  readonly name: string;
  readonly kind: LoopDraft["watch"]["kind"];
  readonly problems: string;
  readonly grades: string;
  readonly run: string;
  /** Empty for any stage. */
  readonly at: string;
  readonly min: string;
  readonly tasks: string;
  readonly days: string;
  readonly repeat: LoopSchedule["repeat"];
  readonly time: string;
  readonly zone: "machine" | "utc";
  /** Whether it has a change proposed for a person to approve, or work started at once. */
  readonly starts: "proposal" | "fix";
  /** Where its fix tasks start; empty for the blueprint's start. */
  readonly stage: string;
  readonly tell: string;
  readonly maxOpen: string;
  readonly on: boolean;
}

/** The form as it opens: what `watch` counts without a number, once a day, and off. */
export const BLANK: LoopForm = {
  name: "",
  kind: "problems",
  problems: "check-failed",
  grades: "",
  run: "",
  at: "",
  min: "3",
  tasks: "2",
  days: "14",
  repeat: "day",
  time: "06:00",
  zone: "machine",
  starts: "fix",
  stage: "",
  tell: "",
  maxOpen: "1",
  on: false,
};

const numberOf = (text: string) =>
  text.trim() === "" ? Number.NaN : Number(text);

export const scheduleOf = (
  { repeat, time, zone }: LoopForm,
  machine: LoopChoices["zone"],
): LoopSchedule => ({
  repeat,
  // The field is not there for every hour, so nothing in it can be wrong.
  time: repeat === "hour" ? "00:00" : time,
  ...(zone === "utc"
    ? { zone: "UTC", offsetMinutes: 0 }
    : { zone: machine.name, offsetMinutes: machine.offsetMinutes }),
});

function watchOf(form: LoopForm): LoopDraft["watch"] {
  if (form.kind === "command") return { kind: "command", run: form.run };
  const enough = {
    ...(form.at !== "" && { at: form.at }),
    min: numberOf(form.min),
    tasks: numberOf(form.tasks),
    days: numberOf(form.days),
  };
  return form.kind === "problems"
    ? { kind: "problems", problems: form.problems, ...enough }
    : { kind: "grades", grades: form.grades, ...enough };
}

/** What the form needs to know of the factory to come to a file. */
type Given = Pick<LoopChoices, "zone" | "proposing" | "stages">;

/** Why no proposal can be started for what is watched; undefined when one can. */
export function proposalOff(
  { kind }: Pick<LoopForm, "kind">,
  { proposing, stages }: Pick<LoopChoices, "proposing" | "stages">,
): string | undefined {
  // Every factory has stages: none here means that they are not read yet, or cannot be.
  if (stages.length === 0) return "The factory's stages are not known";
  if (proposing === undefined)
    return "This factory has no stage that proposes a change (docs/improve.md)";
  return kind === "command"
    ? "Only for problems in this factory's log, not for a command's"
    : undefined;
}

/** The proposing stage where a proposal is chosen and can be started; else the one chosen, if any. */
function stageOf(form: LoopForm, given: Given): string | undefined {
  if (form.starts === "proposal" && proposalOff(form, given) === undefined)
    return given.proposing;
  return form.stage === "" ? undefined : form.stage;
}

/** The draft the form comes to, whether or not it can be sent yet. */
export function draftOf(form: LoopForm, given: Given): LoopDraft {
  const stage = stageOf(form, given);
  return {
    name: form.name,
    watch: watchOf(form),
    schedule: scheduleOf(form, given.zone),
    ...(stage !== undefined && { stage }),
    tell: form.tell,
    maxOpen: numberOf(form.maxOpen),
    on: form.on,
  };
}

const or = (text: string, instead: string) =>
  text.trim() === "" ? instead : text;

/** The file as far as the form is filled in: what is missing stands in it as `<what it is>`. */
export function previewOf(form: LoopForm, given: Given) {
  const filled = draftOf(
    {
      ...form,
      name: or(form.name, "<name>"),
      grades: or(form.grades, "<scorer>"),
      run: or(form.run, "<command>"),
      time: or(form.time, "00:00"),
    },
    given,
  );
  const { path, text } = loopFile(filled);
  return {
    path: slugOf(form.name) === "" ? "automations/<name>/automation.md" : path,
    text: text.replaceAll(": NaN", ": <number>"),
  };
}
