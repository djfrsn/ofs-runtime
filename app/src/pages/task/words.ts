/** How the page of a task says a duration, a time ago, a cost and who did something. */
import { agoText, moneyText } from "../../kit/format.ts";
import type { CostData, DocumentData, TaskData } from "./reads.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;

/** `45s`, `4m 2s`, `12m`, `1h 12m`: the two largest parts, and no part that is nothing. */
export function durationText(ms: number): string {
  const whole = Math.max(0, Math.floor(ms / SECOND)) * SECOND;
  const hours = Math.floor(whole / HOUR);
  const minutes = Math.floor((whole % HOUR) / MINUTE);
  const seconds = Math.floor((whole % MINUTE) / SECOND);
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  if (minutes > 0)
    return seconds > 0 ? `${minutes}m ${seconds}s` : `${minutes}m`;
  return `${seconds}s`;
}

/** From one time to another; 0 where either is no time. */
export const between = (from: string, to: string) =>
  Math.max(0, Date.parse(to) - Date.parse(from)) || 0;

/** `18m ago`, `yesterday`, `now`. */
export function ago(at: string, now: string): string {
  const text = agoText(at, now);
  return text === "now" || text === "yesterday" || text === at
    ? text
    : `${text} ago`;
}

/**
 * What the agents reported, as money. "≥" says that some turns reported none: the cost is at least
 * this. Nothing where no turn reported any.
 */
export function costText(cost: CostData): string | undefined {
  if (cost.usd === null) return undefined;
  return cost.notReported > 0 || cost.estimated > 0
    ? `≥ ${moneyText(cost.usd)}`
    : moneyText(cost.usd);
}

/** What is said in passing after a cost that is a least. */
export function costNote({ notReported, estimated }: CostData): string {
  const silent = notReported + estimated;
  if (silent === 0) return "";
  return silent === 1
    ? "one turn did not report cost"
    : `${silent} turns did not report cost`;
}

const VIA = new Map([
  ["cli", "in a terminal"],
  ["mcp", "through an agent's session"],
  ["control-room", "in the control room"],
  ["poll", "by a poll trigger"],
  ["runtime", "by the runtime"],
]);

const viaWords = (via: string) => VIA.get(via) ?? `through ${via}`;

/** Who started the task, in words; nothing where its log does not say. */
export function startedByWords({
  createdBy,
  startedBy,
}: TaskData): string | undefined {
  if (startedBy?.kind === "trigger")
    return `the automation ${startedBy.automation}`;
  if (createdBy === undefined) return undefined;
  return `${createdBy.name} ${viaWords(createdBy.via)}`;
}

/**
 * The task by the name people know it by: its name, or the key people report it by, or the first
 * line of its request, or its id. The request itself is the first thing of the timeline.
 */
export const nameOf = ({ name, ticket, title, id }: TaskData) =>
  [name, ticket, title, id].find((word) => word !== undefined && word !== "") ??
  id;

/** All it is known by, for a title. */
export const knownAs = (task: TaskData) =>
  [...new Set([nameOf(task), task.ticket, task.id])]
    .filter((word) => word !== undefined && word !== "")
    .join(" · ");

/** A reason as the log has it, as a sentence: with a capital, and a full stop where it has no end. */
export function sentence(text: string): string {
  const words = text.trim();
  const start = words.slice(0, 1).toUpperCase() + words.slice(1);
  return /[.!?]$/.test(start) ? start : `${start}.`;
}

const KINDS = new Map([
  ["html", "HTML"],
  ["markdown", "Markdown"],
  ["text", "Text"],
]);

/** `Markdown · attached by sam at start`, `HTML · from plan · v2`: what a document is, and whose. */
export function documentWords(one: DocumentData): string {
  const from =
    one.by?.stage !== undefined
      ? `from ${one.by.stage}`
      : one.actor === undefined
        ? "attached at start"
        : `attached by ${one.actor.name} at start`;
  return [
    KINDS.get(one.kind) ?? one.kind,
    from,
    ...(one.version > 1 ? [`v${one.version}`] : []),
  ].join(" · ");
}
