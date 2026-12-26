/**
 * The runtime's own kinds of signal, each in words. A leaf module: `ofs validate` reads the names
 * from here to check an automation's `watch` without loading the reader of the log
 * (docs/improve.md, "Signals").
 */
import type { LogSignalKind } from "./signals.js";

export const KIND_WORDS = {
  kickback: "a person or a delegate sent the work back",
  retried: "a person or a delegate retried the task",
  reopened: "a person or a delegate opened a finished task again",
  cancelled: "a person or a delegate cancelled the task",
  "check-failed": "check failed",
  "output-rejected": "output refused",
  "edge-rejected": "edge answer refused",
  "gate-rejected": "gate decision refused",
  rework: "work sent back",
  "visit-limit": "visit limit reached",
  "permission-denied": "permission denied",
  "task-failed": "task failed",
  error: "error",
  "judge-failed": "judge failed the run",
} satisfies Record<LogSignalKind, string>;

/** Whether the kind is one of the runtime's own, and not a plugin's. */
export const isLogKind = (kind: string): kind is LogSignalKind =>
  Object.hasOwn(KIND_WORDS, kind);
