/**
 * Poll triggers as `ofs start` reads them (docs/execution.md, "Poll triggers"): an automation
 * with a schedule trigger and `x-ofs.poll` in its frontmatter. The rules `ofs validate` checks,
 * and the reader of the schedule, are in `rules/automations.ts`. An automation without
 * `x-ofs.poll`, or with `enabled: false`, is never fired.
 */
import type { Json, LoadedMarkdownFile } from "../model/types.js";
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

export { type Cron, nextDue, parseCron } from "./rules/automations.js";

/** How long one poll may run when `timeoutSeconds` is not given. */
const DEFAULT_TIMEOUT_SECONDS = 120;
/** Most tasks one poll starts when `maxItems` is not given. */
const DEFAULT_MAX_ITEMS = 20;

/** A poll trigger as `ofs start` runs it. */
export interface PollTrigger {
  /** The automation's name: its directory under `automations/`. */
  automation: string;
  /** The automation's own text (its Markdown body), the head of every request it starts. */
  text: string;
  /** The command that lists the items. */
  run: string;
  /** The command that claims one item before its task starts; absent: nothing is claimed. */
  claim?: string;
  /** How long a claim stands after it was last made or renewed; set when `claim` is. */
  leaseSeconds?: number;
  timeoutMs: number;
  maxItems: number;
  /** The tasks it starts go first, for a run slot and in the work pool. */
  urgent: boolean;
  /** The schedules: the poll is due when the first of them is. */
  crons: Cron[];
  /** The same schedules as the automation writes them (`schedule.cron`), for a person to read. */
  schedule: string[];
  /** The automation's target stage, where its tasks start (`stage`); absent: the blueprint's start. */
  stage?: string;
}

/** A positive whole number setting, or its default. */
function setting(value: Json | undefined, fallback: number): number {
  return Number.isInteger(value) && Number(value) > 0
    ? Number(value)
    : fallback;
}

/** One automation as a poll trigger, or undefined when it is none (or disabled, or not valid). */
function pollTrigger(
  name: string,
  doc: LoadedMarkdownFile,
): PollTrigger | undefined {
  const poll = pollOf(doc.data);
  if (poll === undefined || doc.data["enabled"] === false) return undefined;
  if (pollProblems(doc.data, doc.file).length > 0) return undefined;
  const crons: Cron[] = [];
  const schedule: string[] = [];
  for (const [cron] of scheduleCrons(doc.data)) {
    const read = parseCron(cron);
    if ("problem" in read) continue;
    crons.push(read);
    schedule.push(cron);
  }
  const trigger: PollTrigger = {
    automation: name,
    text: doc.body.trim(),
    run: String(poll["run"]),
    timeoutMs: setting(poll["timeoutSeconds"], DEFAULT_TIMEOUT_SECONDS) * 1000,
    maxItems: setting(poll["maxItems"], DEFAULT_MAX_ITEMS),
    urgent: poll["urgent"] === true,
    crons,
    schedule,
  };
  const claim = claimOf(poll);
  if (claim !== undefined) {
    trigger.claim = claim.run;
    trigger.leaseSeconds = claim.leaseSeconds;
  }
  const stage = doc.data["stage"];
  if (isString(stage)) trigger.stage = stage;
  return trigger;
}

/** The poll triggers of a factory's automations, by name. */
export function pollTriggers(
  automations: Readonly<Record<string, LoadedMarkdownFile>>,
): PollTrigger[] {
  const out: PollTrigger[] = [];
  for (const [name, doc] of Object.entries(automations)) {
    const trigger = pollTrigger(name, doc);
    if (trigger !== undefined) out.push(trigger);
  }
  return out;
}

/** When the trigger is next due: the first of its schedules after `base`, in clock ms. */
export function dueAfter(
  trigger: PollTrigger,
  base: number,
): number | undefined {
  let due: number | undefined;
  for (const cron of trigger.crons) {
    const at = nextDue(cron, base);
    if (at !== undefined && (due === undefined || at < due)) due = at;
  }
  return due;
}
