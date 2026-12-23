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

export const nameOf = ({ title, name }: AutomationData) => title ?? name;

const count = (n: number, one: string, more = `${one}s`) =>
  `${n} ${n === 1 ? one : more}`;

/** What a poll came to, in a few words: `1 new · started 1`, `failed: exit 3`. */
export function pollWords(poll: PollData): string {
  if (poll.result === "failed")
    return `failed${poll.reason === undefined ? "" : `: ${poll.reason}`}`;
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

export interface Said {
  readonly value: string;
  readonly tone?: "warn" | "fail";
  readonly detail?: string;
}

/**
 * The last thing an automation did. Where a poll of it that is kept started a task, the design's
 * word stands, "Last task", with when that poll ran and the key it was started for:
 * `3m ago · 1 new · started #88`. Where none did it is "Last poll"; and a last poll that failed is
 * said before any task, since it is what needs a reader.
 */
export function lastWords(
  automation: AutomationData,
  now: string,
): Said & { readonly label: "Last poll" | "Last task" } {
  const { lastPoll, lastTask, kind } = automation;
  const label = "Last poll";
  if (kind !== "poll") return { label, value: "Never: nothing fires it yet" };
  if (lastPoll === undefined) return { label, value: "Never" };
  if (lastPoll.result === "failed")
    return {
      label,
      value: `${agoWords(lastPoll.at, now)} · ${pollWords(lastPoll)}`,
      tone: "fail",
      detail: lastPoll.reason ?? "The poll failed",
    };
  const [first] = lastTask?.started ?? [];
  if (lastTask === undefined || first === undefined)
    return {
      label,
      value: `${agoWords(lastPoll.at, now)} · ${pollWords(lastPoll)}`,
    };
  const more = lastTask.started.length - 1;
  return {
    label: "Last task",
    value: `${agoWords(lastTask.at, now)} · ${lastTask.new} new · started ${first.key}${more > 0 ? ` and ${more} more` : ""}`,
  };
}

/** When it is polled next, or why it is not. */
export function nextWords(
  automation: AutomationData,
  polling: boolean,
  now: string,
): Said {
  const { kind, enabled, polled, nextDue } = automation;
  if (kind !== "poll") return { value: "Not built yet", tone: "warn" };
  if (!enabled) return { value: "Switched off in its file", tone: "warn" };
  if (!polled)
    return {
      value: "Not polled: its poll does not validate",
      tone: "warn",
    };
  if (!polling) return { value: "Not polled: no runner", tone: "warn" };
  if (nextDue === undefined) return { value: "No time its schedule names" };
  return { value: dueWords(nextDue, now) };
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

export const tasksWords = (n: number) => count(n, "task");
export const pollsWords = (n: number) => count(n, "poll");
