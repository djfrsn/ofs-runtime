/**
 * The one time beside a task's state: "for" while the state goes on, counted from when it began, and
 * "ago" once the task is over, counted from its end.
 */
import { isPaused, waitOf, waitsForMachine } from "../../data/under-way.ts";
import type { TaskData } from "./reads.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const daysText = (ms: number) => {
  const days = Math.floor(ms / DAY);
  return days === 1 ? "1 day" : `${days} days`;
};

/** `for 45s`, `for 7m`, `for 1h 32m`, `for 3 days`. */
export function forWords(ms: number): string {
  if (ms < MINUTE) return `for ${Math.max(0, Math.floor(ms / SECOND))}s`;
  if (ms < HOUR) return `for ${Math.floor(ms / MINUTE)}m`;
  if (ms >= DAY) return `for ${daysText(ms)}`;
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  const hours = `for ${Math.floor(ms / HOUR)}h`;
  return minutes === 0 ? hours : `${hours} ${minutes}m`;
}

/** `just now`, `12m ago`, `2h ago`, `3 days ago`. */
export function agoWords(ms: number): string {
  if (ms < MINUTE) return "just now";
  if (ms < HOUR) return `${Math.floor(ms / MINUTE)}m ago`;
  return ms < DAY ? `${Math.floor(ms / HOUR)}h ago` : `${daysText(ms)} ago`;
}

/** The times that are known, the earliest first. */
const known = (times: readonly (string | undefined)[]) =>
  times.filter((at) => at !== undefined).toSorted();

const ENDED = new Set<TaskData["status"]>(["completed", "failed", "cancelled"]);

/** When the task ended; undefined while it goes on. */
function endOf(task: TaskData): string | undefined {
  const { status, finishedByHand, finishedAt, statusSince } = task;
  if (finishedByHand !== undefined) return finishedByHand.at;
  return ENDED.has(status) ? (finishedAt ?? statusSince) : undefined;
}

/**
 * Since when the state that is shown holds; undefined where nothing recorded it. A state of the log
 * can hold longer than what is shown: of the gates of a task that waits, only the open ones count,
 * and one that was opened before a retry counts from the retry.
 */
function sinceOf(task: TaskData): string | undefined {
  const { status, holds = [], doing, statusSince, runSince, createdAt } = task;
  if (holds.length > 0) return known(holds.map(({ since }) => since))[0];
  if (isPaused(task))
    return doing?.kind === "offline" ? doing.since : undefined;
  // Each look at what it waits for sets the status again; the wait itself goes on.
  if (waitOf(task) !== undefined || waitsForMachine(task))
    return doing !== undefined && "since" in doing
      ? (doing.since ?? statusSince)
      : statusSince;
  switch (status) {
    case "running":
      return runSince ?? createdAt;
    case "waiting_gate": {
      const [opened] = known(task.openGates.map(({ openedAt }) => openedAt));
      return known([opened, statusSince]).at(-1);
    }
    default:
      return statusSince ?? createdAt;
  }
}

/** The words after the state at `now`; undefined where no time is recorded for it. */
export function timeWords(task: TaskData, now: number): string | undefined {
  const end = endOf(task);
  const at = Date.parse(end ?? sinceOf(task) ?? "");
  if (Number.isNaN(at)) return undefined;
  return (end === undefined ? forWords : agoWords)(now - at);
}
