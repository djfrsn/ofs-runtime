/** How a benchmark task stands on its checks (`task-state.ts`), in words the control room reads too. */
import type { Actor } from "../exec/actor.js";

/** Who wrote the change a task was made from. */
export type TaskAuthor =
  | { kind: "person" }
  | { kind: "model"; adapter: string; model: string };

/**
 * The checks, in the order they are made: the names are given (2), the exam tells the old code from
 * the new (1), it notices faults (4), the request covers it (3), one trial of it ran (5).
 */
export const TASK_CHECKS = [
  "names",
  "exam",
  "faults",
  "request",
  "trial",
] as const;
export type TaskCheckName = (typeof TASK_CHECKS)[number];

export interface TaskCheckState {
  check: TaskCheckName;
  /** `open`: not made for this version. `decide`: a person has to decide on what a model listed. */
  state: "passed" | "failed" | "open" | "decide";
  /** What was found, or what is missing. */
  text: string;
}

export interface TaskState {
  task: string;
  version: string;
  checks: TaskCheckState[];
  /** What the model listed about the request and the exam. */
  gaps?: {
    examAsks: string[];
    requestAsks: string[];
    adapter: string;
    model: string;
  };
  /** What a person decided on it. */
  decision?: { accepted: boolean; reason: string; actor?: Actor };
  /** The configurations that tried it out. */
  triedBy: string[];
}
