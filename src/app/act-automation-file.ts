/**
 * What the page and its server say to each other about writing an automation's file: switching an
 * automation on or off (`POST /api/act/automation/switch`), and a new self-improvement loop
 * (`POST /api/act/automation/create`; docs/improve.md, "Making a loop"). A loop is sent as the
 * fields of its form, never as a path or as the text of a file: `loopFile` builds the file, here,
 * so the page shows exactly what the server writes. This module imports zod alone.
 */
import { z } from "zod";

export const AUTOMATION_SWITCH_PATH = "/api/act/automation/switch";
export const AUTOMATION_CREATE_PATH = "/api/act/automation/create";
/** Whether the factory's agents are asked for complaints: `x-ofs.complaints` of factory.yaml. */
export const COMPLAINTS_SWITCH_PATH = "/api/act/complaints/switch";

/** An automation's folder under `automations/`, as this form names one. */
const SLUG_LENGTH = 63;

const line = (max: number, empty: string) =>
  z
    .string()
    .trim()
    .min(1, empty)
    .max(max, `At most ${max} characters.`)
    .regex(/^[^\r\n]*$/, "One line.");

const count = z
  .number({ error: "A whole number, 1 or more." })
  .int("A whole number, 1 or more.")
  .min(1, "A whole number, 1 or more.")
  .max(100_000, "At most 100000.");

/** The folder a loop's name gives it: `Failed checks, daily` is `failed-checks-daily`. */
export const slugOf = (name: string): string =>
  name
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .slice(0, SLUG_LENGTH)
    .replace(/^-+|-+$/g, "");

const enough = {
  /** Only what happened in this stage. */
  at: line(128, "Choose a stage.").optional(),
  min: count,
  tasks: count,
  days: count,
};

const LoopWatch = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("problems"),
    problems: line(64, "Choose a problem."),
    ...enough,
  }),
  z.strictObject({
    kind: z.literal("grades"),
    grades: line(128, "Choose a scorer."),
    ...enough,
  }),
  z.strictObject({
    kind: z.literal("command"),
    run: line(2000, "Give the command that lists the problems."),
  }),
]);
type LoopWatch = z.infer<typeof LoopWatch>;

/** When it runs, as the person chose it: the runner reads a schedule in UTC, so the offset is kept. */
const LoopSchedule = z.strictObject({
  repeat: z.enum(["hour", "day", "monday"]),
  /** `06:00`, in the zone; not read for `hour`. */
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "A time, as 06:00."),
  zone: z.string().regex(/^[A-Za-z0-9_+/-]{1,64}$/, "A time zone's name."),
  /** Minutes the zone is east of UTC now; 0 for UTC. */
  offsetMinutes: z.number().int().min(-900).max(900),
});
export type LoopSchedule = z.infer<typeof LoopSchedule>;

/** A new self-improvement loop, as its form has it. */
export const LoopDraft = z.strictObject({
  name: line(120, "A loop needs a name.").refine(
    (name) => slugOf(name) !== "",
    "Use at least one letter from a to z, or a digit: the name gives the file's folder.",
  ),
  watch: LoopWatch,
  schedule: LoopSchedule,
  /** The stage its fix tasks start at; the blueprint's start without it. */
  stage: line(128, "Choose a stage.").optional(),
  /** What its tasks are told: the body of the file. */
  tell: z.string().trim().max(20_000, "At most 20000 characters."),
  maxOpen: count,
  on: z.boolean(),
});
export type LoopDraft = z.infer<typeof LoopDraft>;

const DAY_MINUTES = 24 * 60;

/** The minutes after midnight UTC, and how many days before (-1) or after (1) the zone's day. */
function inUtc({ time, offsetMinutes }: LoopSchedule) {
  const [hours = 0, minutes = 0] = time.split(":").map(Number);
  const at = hours * 60 + minutes - offsetMinutes;
  const day = Math.floor(at / DAY_MINUTES);
  return { minutes: at - day * DAY_MINUTES, day };
}

/** The schedule as the runner reads it: a cron in UTC. */
export function cronOf(schedule: LoopSchedule): string {
  if (schedule.repeat === "hour") return "0 * * * *";
  const { minutes, day } = inUtc(schedule);
  const weekday = schedule.repeat === "day" ? "*" : String((1 + day + 7) % 7);
  return `${minutes % 60} ${Math.floor(minutes / 60)} * * ${weekday}`;
}

/** The next `many` times of the schedule after `now`, in clock ms. */
export function nextTimes(
  schedule: LoopSchedule,
  now: number,
  many: number,
): number[] {
  const hour = 60 * 60_000;
  const step = { hour, day: 24 * hour, monday: 7 * 24 * hour }[schedule.repeat];
  const { minutes, day } = inUtc(schedule);
  // The first Monday after the epoch, a Thursday, was its fifth day.
  const from =
    schedule.repeat === "hour"
      ? 0
      : minutes * 60_000 +
        (schedule.repeat === "monday" ? (4 + day) * 24 * hour : 0);
  const first = from + (Math.floor((now - from) / step) + 1) * step;
  return Array.from({ length: many }, (_, at) => first + at * step);
}

/** A scalar as YAML takes it in double quotes, which is how JSON writes a string. */
const quoted = (text: string) => JSON.stringify(text);

const two = (part: number) => String(part).padStart(2, "0");

/** What the cron means where the person is; nothing where the file says it already. */
function zoneNote({ repeat, time, zone, offsetMinutes }: LoopSchedule) {
  if (repeat === "hour" || zone === "UTC") return [];
  const sign = offsetMinutes < 0 ? "-" : "+";
  const off = Math.abs(offsetMinutes);
  return [
    `      # In UTC: ${time} in ${zone} while it is UTC${sign}${two(Math.floor(off / 60))}:${two(off % 60)}`,
  ];
}

function pollLines(watch: LoopWatch): string[] {
  if (watch.kind === "command") return [`    run: ${quoted(watch.run.trim())}`];
  return [
    "    watch:",
    watch.kind === "problems"
      ? `      problems: ${quoted(watch.problems)}`
      : `      grades: ${quoted(watch.grades)}`,
    ...(watch.at === undefined ? [] : [`      at: ${quoted(watch.at)}`]),
    `      min: ${watch.min}`,
    `      tasks: ${watch.tasks}`,
    `      days: ${watch.days}`,
  ];
}

/** The file of a loop: the automation's name, its path in the factory, and its text. */
export function loopFile(draft: LoopDraft) {
  const automation = slugOf(draft.name);
  const tell = draft.tell.replace(/\r\n?/g, "\n").trim();
  const lines = [
    "---",
    `displayName: ${quoted(draft.name.trim())}`,
    `enabled: ${draft.on}`,
    "triggers:",
    "  - provider: schedule",
    "    event: cron_fired",
    "    schedule:",
    ...zoneNote(draft.schedule),
    `      cron: ${quoted(cronOf(draft.schedule))}`,
    ...(draft.stage === undefined ? [] : [`stage: ${quoted(draft.stage)}`]),
    "x-ofs:",
    "  loop: self-improvement",
    "  poll:",
    ...pollLines(draft.watch),
    `    maxOpen: ${draft.maxOpen}`,
    "---",
    ...(tell === "" ? [] : [tell]),
    "",
  ];
  return {
    automation,
    path: `automations/${automation}/automation.md`,
    text: lines.join("\n"),
  };
}

/** The fields of the form a refusal can be about. */
const LOOP_FIELDS = [
  "name",
  "problems",
  "grades",
  "run",
  "at",
  "min",
  "tasks",
  "days",
  "time",
  "stage",
  "tell",
  "maxOpen",
] as const;
export type LoopField = (typeof LOOP_FIELDS)[number];

/** What is wrong with the fields before a server is asked, each in a sentence. */
export function loopErrors(draft: LoopDraft) {
  const errors: Partial<Record<LoopField, string>> = {};
  const { error } = LoopDraft.safeParse(draft);
  for (const { path, message } of error?.issues ?? []) {
    const field = LOOP_FIELDS.find((one) => one === path.at(-1));
    if (field !== undefined) errors[field] ??= message;
  }
  return errors;
}

export const AutomationSwitchBody = z.strictObject({
  /** The factory's id. */
  factory: z.string().min(1).max(200),
  /** The automation's name: its folder under `automations/`. */
  automation: z.string().min(1).max(200),
  /** How it shall be, never "the other way": a request that is sent twice leaves it so. */
  on: z.boolean(),
});
export type AutomationSwitchBody = z.infer<typeof AutomationSwitchBody>;

/** False when its file said so already. */
export const AutomationSwitched = z.object({ changed: z.boolean() });
export type AutomationSwitched = z.infer<typeof AutomationSwitched>;

export const ComplaintsSwitchBody = AutomationSwitchBody.omit({
  automation: true,
});
export type ComplaintsSwitchBody = z.infer<typeof ComplaintsSwitchBody>;

export const AutomationCreateBody = z.strictObject({
  factory: z.string().min(1).max(200),
  loop: LoopDraft,
});
export type AutomationCreateBody = z.infer<typeof AutomationCreateBody>;

const LoopProblem = z.object({
  /** The field it is about; none for one that is about the factory as a whole. */
  field: z.enum(LOOP_FIELDS).optional(),
  message: z.string(),
});
export type LoopProblem = z.infer<typeof LoopProblem>;

/** The file that was written, or everything that kept it from being written. */
export const AutomationCreated = z.discriminatedUnion("written", [
  z.object({
    written: z.literal(true),
    automation: z.string(),
    path: z.string(),
  }),
  z.object({ written: z.literal(false), problems: z.array(LoopProblem) }),
]);
export type AutomationCreated = z.infer<typeof AutomationCreated>;
