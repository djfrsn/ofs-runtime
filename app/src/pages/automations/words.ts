/** How the Automations page says what the server gives: spans of time, a schedule, a poll. */
import type { AutomationData, PollData } from "./reads.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A span as the boards write it: `40s`, `3m`, `1m 40s` (`exact`, under ten minutes), `2h 5m`, `3d`. */
export function spanWords(ms: number, exact = false): string {
  const span = Math.max(0, ms);
  if (span < MINUTE) return `${Math.floor(span / SECOND)}s`;
  if (span < HOUR) {
    const minutes = Math.floor(span / MINUTE);
    const seconds = Math.floor((span % MINUTE) / SECOND);
    return exact && minutes < 10 && seconds > 0
      ? `${minutes}m ${seconds}s`
      : `${minutes}m`;
  }
  if (span < DAY) {
    const minutes = Math.floor((span % HOUR) / MINUTE);
    return `${Math.floor(span / HOUR)}h${minutes > 0 ? ` ${minutes}m` : ""}`;
  }
  return `${Math.floor(span / DAY)}d`;
}

export const agoWords = (at: string, now: string, exact = false) =>
  `${spanWords(Date.parse(now) - Date.parse(at), exact)} ago`;

/** `In 2m`, or `Due now` for a time that has come. */
export function dueWords(at: string, now: string, exact = false): string {
  const span = Date.parse(at) - Date.parse(now);
  return span <= 0 ? "Due now" : `In ${spanWords(span, exact)}`;
}

/** Seconds as a setting is read: `60s`, `10m`, `24h`. */
export function secondsWords(seconds: number): string {
  if (seconds % 3600 === 0) return `${seconds / 3600}h`;
  if (seconds % 60 === 0) return `${seconds / 60}m`;
  return `${seconds}s`;
}

/** A cron that is simply "every so often" in those words; any other as it is written, in UTC. */
export function everyWords(cron: string): string {
  const text = cron.trim();
  if (text === "@hourly" || text === "0 * * * *") return "every hour";
  if (text === "@daily" || text === "0 0 * * *") return "every day";
  if (text === "@weekly") return "every week";
  if (text === "* * * * *") return "every minute";
  const minutes = /^\*\/(\d+) \* \* \* \*$/.exec(text)?.[1];
  if (minutes !== undefined) return `every ${minutes}m`;
  const hours = /^0 \*\/(\d+) \* \* \*$/.exec(text)?.[1];
  if (hours !== undefined) return `every ${hours}h`;
  return `${text} UTC`;
}

const KIND = {
  poll: "Poll",
  schedule: "Schedule",
  hook: "Hook",
  none: "No trigger",
} as const;

/** What fires it and when: `Poll · every 5m`. */
export function firesWords(automation: AutomationData): string {
  const { kind, schedule, hooks } = automation;
  const [first] = kind === "hook" ? hooks : schedule.map(everyWords);
  const more = (kind === "hook" ? hooks : schedule).length - 1;
  if (first === undefined) return KIND[kind];
  return `${KIND[kind]} · ${first}${more > 0 ? ` and ${more} more` : ""}`;
}

export const nameOf = ({
  title,
  name,
}: Pick<AutomationData, "title" | "name">) => title ?? name;

const count = (n: number, one: string, more = `${one}s`) =>
  `${n} ${n === 1 ? one : more}`;

/** What a poll, or a start, came to, in a few words: `1 new · started 1`, `failed: exit 3`. */
export function pollWords(poll: PollData): string {
  if (poll.result === "failed")
    return `failed${poll.reason === undefined ? "" : `: ${poll.reason}`}`;
  if (poll.ran === "task") return `started ${poll.started.length}`;
  const said = [
    count(poll.items, "item"),
    `${poll.new} new`,
    `started ${poll.started.length}`,
    poll.refused.length > 0 ? `refused ${poll.refused.length}` : "",
    poll.held.length > 0 ? `held ${poll.held.length}` : "",
    poll.skipped.length > 0 ? `claimed elsewhere ${poll.skipped.length}` : "",
  ];
  return said.filter((word) => word !== "").join(" · ");
}

const two = (part: number) => String(part).padStart(2, "0");

/** `14:45`, where the reader is; on another day than `now`, with the day before it. */
export function clockWords(at: string, now: string): string {
  const time = new Date(at);
  if (Number.isNaN(time.getTime())) return at;
  const clock = `${two(time.getHours())}:${two(time.getMinutes())}`;
  const today = new Date(now).toDateString() === time.toDateString();
  return today
    ? clock
    : `${time.toLocaleDateString("en-US", { month: "short", day: "numeric" })} ${clock}`;
}

export interface Said {
  readonly value: string;
  readonly tone?: "warn" | "fail";
  readonly detail?: string;
}

type Fact = Said & { readonly label: string };

/** Who asked for a run: `sam`, or `an agent` where only that is known. */
export const askerWords = (by: { readonly name: string } | undefined) =>
  by === undefined || by.name === "agent" ? "an agent" : by.name;

const askedWords = ({ asked }: PollData) =>
  asked === undefined ? "" : ` · asked for by ${askerWords(asked)}`;

/**
 * When it last started a task, how long ago and by the reader's clock, with what for:
 * `3m ago · 10:39 · 1 new · started #88`. Undefined where no run that is kept started one.
 */
function lastTaskFact(
  { lastTask }: AutomationData,
  now: string,
): Fact | undefined {
  const [first] = lastTask?.started ?? [];
  if (lastTask === undefined || first === undefined) return undefined;
  const more = lastTask.started.length - 1;
  const what =
    lastTask.ran === "task"
      ? ""
      : ` · ${lastTask.new} new · started ${first.key}${more > 0 ? ` and ${more} more` : ""}`;
  return {
    label: "Last task",
    value: `${agoWords(lastTask.at, now)} · ${clockWords(lastTask.at, now)}${what}${askedWords(lastTask)}`,
  };
}

/**
 * The last thing an automation did: the task it last started, in the design's words "Last task",
 * and before it the last poll, or the last start, where that failed or no task is known, since a
 * failure is what needs a reader.
 */
export function lastFacts(automation: AutomationData, now: string): Fact[] {
  const { lastPoll, kind } = automation;
  const label = kind === "poll" ? "Last poll" : "Last start";
  const task = lastTaskFact(automation, now);
  if (lastPoll === undefined) return [task ?? { label, value: "Never" }];
  const last: Fact = {
    label,
    value: `${agoWords(lastPoll.at, now)} · ${pollWords(lastPoll)}`,
  };
  if (lastPoll.result === "ok") return [task ?? last];
  const failed: Fact = {
    ...last,
    tone: "fail",
    detail: lastPoll.reason ?? "It failed",
  };
  return task === undefined ? [failed] : [failed, task];
}

/** When the runner runs it next by itself, or why it does not. */
export function nextWords(
  automation: AutomationData,
  polling: boolean,
  now: string,
): Said {
  const { kind, enabled, fires, nextDue } = automation;
  if (!enabled) return { value: "Switched off in its file", tone: "warn" };
  if (kind === "hook")
    return { value: "Not built yet: only when asked", tone: "warn" };
  if (kind === "none") return { value: "Only when asked" };
  const poll = kind === "poll";
  if (!fires)
    return {
      value: poll
        ? "Not polled: its poll does not validate"
        : "Never: its schedule cannot be read",
      tone: "warn",
    };
  if (!polling)
    return {
      value: `Not ${poll ? "polled" : "started"}: no runner`,
      tone: "warn",
    };
  if (nextDue === undefined) return { value: "No time its schedule names" };
  return { value: `${dueWords(nextDue, now)} · ${clockWords(nextDue, now)}` };
}

/** A request to run it that no runner has taken yet, and what it waits for. */
export function waitingWords(
  { asked }: AutomationData,
  polling: boolean,
  now: string,
): Said | undefined {
  if (asked === undefined) return undefined;
  const who = `${clockWords(asked.at, now)} by ${askerWords(asked.by)}`;
  return polling
    ? { value: `${who} · runs at the runner's next look` }
    : { value: `${who} · nothing starts until a runner is on`, tone: "warn" };
}

/** What its file says of it, for the pill. */
export const switchWords = ({ enabled }: AutomationData) =>
  enabled ? "On in its file" : "Off in its file";

export const tasksWords = (n: number) => count(n, "task");
export const pollsWords = (n: number) => count(n, "poll");
export const startsWords = (n: number) => count(n, "start");
