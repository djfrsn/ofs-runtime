/**
 * §5.4 automation rules that JSON Schema cannot express (stage existence is post-expansion), and
 * the rules of a poll trigger (`x-ofs.poll`, docs/execution.md "Poll triggers") with the reader
 * of its schedule.
 *
 * The schedule is the `cron` of each schedule trigger, read in UTC: five fields (minute, hour,
 * day of the month, month, day of the week) with numbers, `*`, lists, ranges and steps, or one of
 * `@hourly`, `@daily` and `@weekly`. Anything else is a cron this runtime cannot read. The reader
 * is in this module and not one of its own: `ofs validate` and `ofs doctor` load this file, and
 * the count of modules they load is held to a ceiling (docs/quality.md). What `ofs start` reads
 * of a trigger is in `../poll.ts`.
 */
import type { Diagnostic, JsonObject } from "../../model/types.js";
import { diag } from "../codes.js";
import { indexedObjects, isObject, isString, pointer } from "../json.js";
import type { RuleContext } from "./context.js";

export function checkAutomation(
  automation: JsonObject,
  file: string,
  ctx: RuleContext,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  if (
    isString(automation["worker"]) &&
    !ctx.tree.present.workers.has(automation["worker"])
  ) {
    out.push(
      diag(
        "automations/unknown-worker",
        `no worker directory workers/${automation["worker"]}/`,
        { file, pointer: "/worker" },
      ),
    );
  }
  if (isString(automation["stage"]) && !ctx.hasBlueprint) {
    out.push(
      diag(
        "automations/stage-without-blueprint",
        "targeting a stage requires a blueprint in factory.yaml",
        { file, pointer: "/stage" },
      ),
    );
  }
  // "At most one inline schedule per automation may omit schedule.name." Null or blank counts as omitted.
  let unnamed: number | undefined;
  const names = new Map<string, number>();
  for (const [trigger, i] of indexedObjects(automation["triggers"])) {
    const schedule = trigger["schedule"];
    if (!isObject(schedule)) continue;
    const at = pointer("/triggers", i, "schedule");
    const name =
      isString(schedule["name"]) && schedule["name"].trim() !== ""
        ? schedule["name"]
        : undefined;
    if (name === undefined) {
      if (unnamed !== undefined) {
        out.push(
          diag(
            "automations/multiple-unnamed-schedules",
            `only one inline schedule may omit name; /triggers/${unnamed}/schedule omits it too`,
            { file, pointer: at },
          ),
        );
      } else {
        unnamed = i;
      }
    } else if (names.has(name)) {
      out.push(
        diag(
          "automations/duplicate-schedule-name",
          `schedule name ${JSON.stringify(name)} is already used by /triggers/${names.get(name)}/schedule`,
          { file, pointer: pointer(at, "name") },
        ),
      );
    } else {
      names.set(name, i);
    }
  }
  if (pollOf(automation) === undefined)
    out.push(...cronProblems(automation, file, "schedule-cron-unreadable"));
  return out;
}

// --- a poll trigger ---------------------------------------------------------

/** The `x-ofs.poll` object of an automation, when it has one. */
export function pollOf(data: JsonObject): JsonObject | undefined {
  const x = data["x-ofs"];
  const poll = isObject(x) ? x["poll"] : undefined;
  return isObject(poll) ? poll : undefined;
}

/** The cron of each schedule trigger, with its index among the triggers. */
export function scheduleCrons(data: JsonObject): Array<[string, number]> {
  const out: Array<[string, number]> = [];
  for (const [trigger, i] of indexedObjects(data["triggers"])) {
    if (trigger["provider"] !== "schedule") continue;
    const schedule = trigger["schedule"];
    if (isObject(schedule) && isString(schedule["cron"]))
      out.push([schedule["cron"], i]);
  }
  return out;
}

/** How long a claim stands when `leaseSeconds` is not given: a day. */
const DEFAULT_LEASE_SECONDS = 86_400;
/** The shortest lease: a claim is renewed only at a poll, and a cron counts minutes. */
const MIN_LEASE_SECONDS = 60;

/** The claim of a poll: its command and how long a claim stands. Undefined for none, or one not valid. */
export function claimOf(
  poll: JsonObject,
): { run: string; leaseSeconds: number } | undefined {
  const claim = poll["claim"];
  const run = isObject(claim) ? claim["run"] : claim;
  const given = isObject(claim) ? claim["leaseSeconds"] : undefined;
  const leaseSeconds = given ?? DEFAULT_LEASE_SECONDS;
  if (!isString(run) || run.trim() === "") return undefined;
  if (
    !Number.isInteger(leaseSeconds) ||
    Number(leaseSeconds) < MIN_LEASE_SECONDS
  )
    return undefined;
  return { run, leaseSeconds: Number(leaseSeconds) };
}

/** What keeps an automation's `x-ofs.poll` from being run; empty when it has none. */
export function pollProblems(data: JsonObject, file: string): Diagnostic[] {
  const poll = pollOf(data);
  if (poll === undefined) return [];
  const out: Diagnostic[] = [];
  const run = poll["run"];
  if (!isString(run) || run.trim() === "")
    out.push(
      diag(
        "automations/poll-without-command",
        "x-ofs.poll needs `run`: the command that lists the items",
        { file, pointer: "/x-ofs/poll" },
      ),
    );
  if (poll["claim"] !== undefined && claimOf(poll) === undefined)
    out.push(
      diag(
        "automations/poll-claim-not-command",
        `x-ofs.poll.claim must be a command, or { run, leaseSeconds } with a command and a whole number of at least ${MIN_LEASE_SECONDS} seconds`,
        { file, pointer: "/x-ofs/poll/claim" },
      ),
    );
  const crons = scheduleCrons(data);
  if (crons.length === 0)
    out.push(
      diag(
        "automations/poll-without-schedule",
        "x-ofs.poll needs a trigger with `provider: schedule` and a `schedule.cron`; without one it is never polled",
        { file, pointer: "/triggers" },
      ),
    );
  out.push(...cronProblems(data, file, "poll-cron-unreadable"));
  return out;
}

/** Each cron of the automation this runtime cannot read. */
function cronProblems(
  data: JsonObject,
  file: string,
  code: "poll-cron-unreadable" | "schedule-cron-unreadable",
): Diagnostic[] {
  return scheduleCrons(data).flatMap(([cron, i]) => {
    const read = parseCron(cron);
    return "problem" in read
      ? [
          diag(
            `automations/${code}`,
            `this runtime cannot read the cron ${JSON.stringify(cron)}: ${read.problem}`,
            { file, pointer: pointer("/triggers", i, "schedule", "cron") },
          ),
        ]
      : [];
  });
}

// --- the cron ---------------------------------------------------------------

/** A cron, read: the values each field allows. */
export interface Cron {
  minutes: readonly number[];
  hours: readonly number[];
  days: ReadonlySet<number>;
  months: ReadonlySet<number>;
  weekdays: ReadonlySet<number>;
  /** The day of the month or of the week is `*`: only the other one decides the day. */
  anyDay: boolean;
  anyWeekday: boolean;
}

const DESCRIPTORS = new Map([
  ["@hourly", "0 * * * *"],
  ["@daily", "0 0 * * *"],
  ["@weekly", "0 0 * * 0"],
]);

const FIELDS = [
  { name: "minute", min: 0, max: 59 },
  { name: "hour", min: 0, max: 23 },
  { name: "day of the month", min: 1, max: 31 },
  { name: "month", min: 1, max: 12 },
  { name: "day of the week", min: 0, max: 7 },
] as const;

type Field = (typeof FIELDS)[number];

const NUMBER = /^\d+$/;
const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;
/** How far ahead a due time is looked for: two leap days, so `0 0 29 2 *` is found. */
const SEARCH_DAYS = 366 * 8;

/** The first and last value of `*`, a number or a range, or why it is none of them. */
function bounds(
  base: string,
  field: Field,
  stepped: boolean,
): [number, number] | string {
  if (base === "*") return [field.min, field.max];
  const [low = "", high, more] = base.split("-");
  const numbers = [low, ...(high === undefined ? [] : [high])];
  if (more !== undefined || !numbers.every((n) => NUMBER.test(n)))
    return `${JSON.stringify(base)} is not a number, a range or *`;
  if (high === undefined && stepped)
    return `a step needs * or a range before it, not ${JSON.stringify(base)}`;
  return [Number(low), Number(high ?? low)];
}

/** One part of a list (`5`, `1-5`, `*`, `*\/15`, `10-40/10`), as the values it allows. */
function partValues(part: string, field: Field): number[] | string {
  const [base = "", step = "1", extra] = part.split("/");
  if (extra !== undefined) return `${JSON.stringify(part)} has two steps`;
  if (!NUMBER.test(step) || Number(step) < 1)
    return `the step of ${JSON.stringify(part)} is not a whole number of at least 1`;
  const range = bounds(base, field, part.includes("/"));
  if (!Array.isArray(range)) return range;
  const [from, to] = range;
  if (from < field.min || to > field.max || from > to)
    return `${JSON.stringify(part)} is outside ${field.min}-${field.max}`;
  const out: number[] = [];
  for (let v = from; v <= to; v += Number(step)) out.push(v);
  return out;
}

/** The values one field allows, sorted, or why it cannot be read. */
function fieldValues(text: string, field: Field): number[] | string {
  const values = new Set<number>();
  for (const part of text.split(",")) {
    const found = partValues(part, field);
    if (!Array.isArray(found)) return `${field.name}: ${found}`;
    // Sunday is 0 and 7.
    for (const v of found) values.add(field.max === 7 && v === 7 ? 0 : v);
  }
  return [...values].toSorted((a, b) => a - b);
}

/** The cron read from its text, or the problem that keeps this runtime from reading it. */
export function parseCron(text: string): Cron | { problem: string } {
  const trimmed = text.trim();
  const expanded = DESCRIPTORS.get(trimmed) ?? trimmed;
  if (expanded.startsWith("@"))
    return {
      problem: `${JSON.stringify(trimmed)} is not one of @hourly, @daily and @weekly`,
    };
  const parts = expanded.split(/\s+/);
  if (parts.length !== 5)
    return { problem: `it has ${parts.length} fields, not 5` };
  const read: number[][] = [];
  for (const [i, field] of FIELDS.entries()) {
    const values = fieldValues(parts[i] ?? "", field);
    if (!Array.isArray(values)) return { problem: values };
    read.push(values);
  }
  const [minutes = [], hours = [], days = [], months = [], weekdays = []] =
    read;
  const cron: Cron = {
    minutes,
    hours,
    days: new Set(days),
    months: new Set(months),
    weekdays: new Set(weekdays),
    anyDay: parts[2] === "*",
    anyWeekday: parts[4] === "*",
  };
  if (nextDue(cron, 0) === undefined)
    return { problem: "no date matches it, so it never comes due" };
  return cron;
}

/** Whether the cron allows this day: both day fields restricted means either one may match. */
function dayAllowed(cron: Cron, date: Date): boolean {
  if (!cron.months.has(date.getUTCMonth() + 1)) return false;
  const day = cron.days.has(date.getUTCDate());
  const weekday = cron.weekdays.has(date.getUTCDay());
  if (cron.anyDay) return weekday;
  if (cron.anyWeekday) return day;
  return day || weekday;
}

/**
 * The first time after `after` (ms) the cron comes due, on a whole minute in UTC. Undefined
 * when no day of the next eight years matches.
 */
export function nextDue(cron: Cron, after: number): number | undefined {
  const start = Math.floor(after / MINUTE_MS) * MINUTE_MS + MINUTE_MS;
  const firstDay = Math.floor(start / DAY_MS) * DAY_MS;
  for (let d = 0; d < SEARCH_DAYS; d += 1) {
    const day = firstDay + d * DAY_MS;
    if (!dayAllowed(cron, new Date(day))) continue;
    for (const hour of cron.hours)
      for (const minute of cron.minutes) {
        const at = day + hour * 3_600_000 + minute * MINUTE_MS;
        if (at >= start) return at;
      }
  }
  return undefined;
}
