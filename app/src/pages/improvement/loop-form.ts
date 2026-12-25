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

/** Every kind of problem a loop can watch today, those of the design first. */
export const PROBLEMS = {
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
  cancelled: "Cancelled tasks",
  error: "Errors",
  "judge-failed": "Failed judges",
} satisfies Record<LogSignalKind, string>;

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
  /** Where its tasks start; empty for the blueprint's start. */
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

/** The draft the form comes to, whether or not it can be sent yet. */
export const draftOf = (
  form: LoopForm,
  machine: LoopChoices["zone"],
): LoopDraft => ({
  name: form.name,
  watch: watchOf(form),
  schedule: scheduleOf(form, machine),
  ...(form.stage !== "" && { stage: form.stage }),
  tell: form.tell,
  maxOpen: numberOf(form.maxOpen),
  on: form.on,
});

const or = (text: string, instead: string) =>
  text.trim() === "" ? instead : text;

/** The file as far as the form is filled in: what is missing stands in it as `<what it is>`. */
export function previewOf(form: LoopForm, machine: LoopChoices["zone"]) {
  const filled = draftOf(
    {
      ...form,
      name: or(form.name, "<name>"),
      grades: or(form.grades, "<scorer>"),
      run: or(form.run, "<command>"),
      time: or(form.time, "00:00"),
    },
    machine,
  );
  const { path, text } = loopFile(filled);
  return {
    path: slugOf(form.name) === "" ? "automations/<name>/automation.md" : path,
    text: text.replaceAll(": NaN", ": <number>"),
  };
}
