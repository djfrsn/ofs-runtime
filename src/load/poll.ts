/**
 * A factory's automations as `ofs start` reads them (docs/execution.md, "Poll triggers" and
 * "Schedules that start a task"): a poll trigger has `x-ofs.poll` in its frontmatter; any other
 * automation starts one task with its text as the request, at the times of its schedule or when
 * somebody asks. The rules `ofs validate` checks, and the reader of the schedule, are in
 * `rules/automations.ts`. One with `enabled: false` never starts by itself.
 */
import type { Json, JsonObject, LoadedMarkdownFile } from "../model/types.js";
import { isString } from "./json.js";
import {
  type Cron,
  claimOf,
  nextDue,
  parseCron,
  pollOf,
  pollProblems,
  scheduleCrons,
} from "./rules/automations.js";
import {
  type Landed,
  landedSetting,
  type Loop,
  loopOf,
  type Watch,
  watchOf,
} from "./rules/watch.js";

export { type Cron, nextDue, parseCron } from "./rules/automations.js";

/** How long one poll may run when `timeoutSeconds` is not given. */
const DEFAULT_TIMEOUT_SECONDS = 120;
/** Most tasks one poll starts when `maxItems` is not given. */
const DEFAULT_MAX_ITEMS = 20;

/** What `ofs start` reads of every automation. */
interface Read {
  /** The automation's name: its directory under `automations/`. */
  automation: string;
  /** The automation's own text (its Markdown body): its request, or the head of each one a poll starts. */
  text: string;
  /**
   * False for `enabled: false`, and for a loop whose file does not say `enabled: true`: it runs
   * only when a person asks.
   */
  enabled: boolean;
  /** The loop its file says it is (`x-ofs.loop`); every task it starts records it. */
  loop?: Loop;
  /** Its schedules: it is due when the first of them is. */
  crons: Cron[];
  /** The same schedules as the automation writes them (`schedule.cron`), for a person to read. */
  schedule: string[];
  /** The automation's target stage, where its tasks start (`stage`); absent: the blueprint's start. */
  stage?: string;
}

/**
 * An automation without a poll: it starts one task with its text as the request. `crons` is empty
 * where nothing fires it by itself: it has no schedule, or one this runtime cannot read.
 */
export type TaskAutomation = Read;

/** A poll trigger as `ofs start` runs it. */
export interface PollTrigger extends Read {
  /** The command that lists the items; absent for one that reads the log. */
  run?: string;
  /** What it looks for in the factory's own log; absent for one with a command. */
  watch?: Watch;
  /** Which merged changes it has checked (`ofs qa check`); absent for any other. */
  landed?: Landed;
  /** Most tasks of this automation open at once; absent: no such limit. */
  maxOpen?: number;
  /** The command that claims one item before its task starts; absent: nothing is claimed. */
  claim?: string;
  /** How long a claim stands after it was last made or renewed; set when `claim` is. */
  leaseSeconds?: number;
  timeoutMs: number;
  maxItems: number;
  /** The tasks it starts go first, for a run slot and in the work pool. */
  urgent: boolean;
}

/** A positive whole number setting, or its default. */
function setting(value: Json | undefined, fallback: number): number {
  return Number.isInteger(value) && Number(value) > 0
    ? Number(value)
    : fallback;
}

/** Whether the file switches the automation on. A loop is on only where its file says so. */
export const isEnabled = (data: JsonObject): boolean =>
  loopOf(data) === undefined
    ? data["enabled"] !== false
    : data["enabled"] === true;

/** Whether what was read is a poll: it lists items, by a command or from the log. */
export const isPoll = (
  read: PollTrigger | TaskAutomation,
): read is PollTrigger => "maxItems" in read;

/** What is read of every automation; `crons` holds none when one of them cannot be read. */
function readOf(name: string, doc: LoadedMarkdownFile): Read {
  const written = scheduleCrons(doc.data).map(([cron]) => cron);
  const crons = written.flatMap((cron) => {
    const read = parseCron(cron);
    return "problem" in read ? [] : [read];
  });
  const read: Read = {
    automation: name,
    text: doc.body.trim(),
    enabled: isEnabled(doc.data),
    crons: crons.length === written.length ? crons : [],
    schedule: written,
  };
  const stage = doc.data["stage"];
  if (isString(stage)) read.stage = stage;
  const loop = loopOf(doc.data);
  if (loop !== undefined) read.loop = loop;
  return read;
}

/** One automation as a poll trigger, or undefined when it is none (or not valid). */
function pollTrigger(
  name: string,
  doc: LoadedMarkdownFile,
): PollTrigger | undefined {
  const poll = pollOf(doc.data);
  if (poll === undefined) return undefined;
  if (pollProblems(doc.data, doc.file).length > 0) return undefined;
  const trigger: PollTrigger = {
    ...readOf(name, doc),
    timeoutMs: setting(poll["timeoutSeconds"], DEFAULT_TIMEOUT_SECONDS) * 1000,
    maxItems: setting(poll["maxItems"], DEFAULT_MAX_ITEMS),
    urgent: poll["urgent"] === true,
  };
  const watch = watchOf(poll);
  const landed = landedSetting(poll);
  if (watch !== undefined) trigger.watch = watch;
  else if (landed !== undefined) trigger.landed = landed;
  else trigger.run = String(poll["run"]);
  if (poll["maxOpen"] !== undefined)
    trigger.maxOpen = setting(poll["maxOpen"], 1);
  const claim = claimOf(poll);
  if (claim !== undefined) {
    trigger.claim = claim.run;
    trigger.leaseSeconds = claim.leaseSeconds;
  }
  return trigger;
}

/** The automations of a factory, those switched off in their files too: what a person may run. */
export interface Automations {
  polls: PollTrigger[];
  /** Every automation without `x-ofs.poll`. */
  tasks: TaskAutomation[];
}

export function readAutomations(
  automations: Readonly<Record<string, LoadedMarkdownFile>>,
): Automations {
  const out: Automations = { polls: [], tasks: [] };
  for (const [name, doc] of Object.entries(automations)) {
    if (pollOf(doc.data) === undefined) {
      out.tasks.push(readOf(name, doc));
      continue;
    }
    const trigger = pollTrigger(name, doc);
    if (trigger !== undefined) out.polls.push(trigger);
  }
  return out;
}

/** Whether `ofs start` fires it by itself: it is on, and has a schedule this runtime reads. */
export const firesItself = ({ enabled, crons }: Read): boolean =>
  enabled && crons.length > 0;

/** When the trigger is next due: the first of its schedules after `base`, in clock ms. */
export function dueAfter(
  trigger: Pick<Read, "crons">,
  base: number,
): number | undefined {
  let due: number | undefined;
  for (const cron of trigger.crons) {
    const at = nextDue(cron, base);
    if (at !== undefined && (due === undefined || at < due)) due = at;
  }
  return due;
}
