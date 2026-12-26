import type {
  EventType,
  FinallyOutcome,
  OfsEvent,
  TaskStatusValue,
} from "./events.js";

/** The ends a task can reach; `x-ofs.finally` runs after each of them. */
export type TaskEnd = Extract<
  TaskStatusValue,
  "completed" | "failed" | "cancelled"
>;

/** The end a task's log last reached, and the event that recorded it. */
export interface EndRecord {
  end: TaskEnd;
  /** Sequence number of the event of that end: which end a step's run belongs to. */
  seq: number;
  reason: string;
}

/**
 * The end the task is at now, or undefined when it is not at one: the last end event of the log,
 * unless a `task.retried` or a `task.reopened` came after it (the task left that end and may reach another).
 */
export function lastEnd(events: readonly OfsEvent[]): EndRecord | undefined {
  let record: EndRecord | undefined;
  for (const event of events) {
    if (event.type === "task.retried" || event.type === "task.reopened")
      record = undefined;
    else if (event.type === "task.completed")
      record = { end: "completed", seq: event.seq, reason: "" };
    else if (event.type === "task.failed")
      record = { end: "failed", seq: event.seq, reason: event.payload.reason };
    else if (event.type === "task.cancelled")
      record = {
        end: "cancelled",
        seq: event.seq,
        reason: event.payload.reason,
      };
  }
  return record;
}

/**
 * The event types `lastEnd`, `stepStates` and `unrunSteps` read. A caller that only asks whether steps are
 * owed takes these from the log by type (`Store.eventsOf`) instead of the whole log: every
 * process that looks at the factory asks it for every finished task.
 */
export const FINALLY_LOG_TYPES: readonly EventType[] = [
  "task.completed",
  "task.failed",
  "task.cancelled",
  "task.reopened",
  "task.retried",
  "finally.started",
  "finally.ended",
  "finally.owed",
  "finally.not_run",
];

// --- the lines `ofs log` writes for the steps of `x-ofs.finally` and `x-ofs.setup` ------------
// (docs/execution.md): each setup step with whether it passed and, outside a deterministic
// trace, how long it took, so that what the setup adds to a task's time can be read.

/**
 * A text on one line of `ofs log`: its whitespace one space, cut to `max` characters, quoted.
 * Here rather than in `log.ts`, which uses it too, so this module does not import that one.
 */
export function quote(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return JSON.stringify(
    flat.length > max ? `${flat.slice(0, max - 1)}…` : flat,
  );
}

/** A step's line; undefined for every other event. */
export function describeStepEvent(e: OfsEvent): string | undefined {
  switch (e.type) {
    case "finally.started":
      return `finally ${e.payload.step} started (${e.payload.shell}, after ${e.payload.end}): ${quote(e.payload.command)}`;
    case "finally.ended":
      return `finally ${e.payload.step} ended: ${e.payload.result}${e.payload.result === "success" ? "" : ` (exit ${e.payload.exitCode ?? "none"})`}`;
    case "finally.owed":
      return `finally steps to run after ${e.payload.end}: ${e.payload.steps.join(", ")}`;
    case "finally.not_run":
      return `finally steps not run after ${e.payload.end}: ${e.payload.steps.join(", ")} (${e.payload.reason})`;
    case "setup.ran":
      return `setup ${e.payload.step}: ${setupResult(e.payload.result, e.payload.exitCode)}`;
    default:
      return undefined;
  }
}

/** Whether a setup step passed, in the words of a check's line. */
function setupResult(result: FinallyOutcome, exitCode: number | null): string {
  if (result === "success") return "passed";
  if (result === "timeout") return "timed out";
  if (result === "not-started") return "could not be started";
  return `failed (exit ${exitCode ?? "none"})`;
}

/** How long a setup step took, after its line; empty for every other event. */
export function stepDurationSuffix(event: OfsEvent): string {
  if (event.type !== "setup.ran") return "";
  return ` in ${(event.payload.durationMs / 1000).toFixed(1)}s`;
}
