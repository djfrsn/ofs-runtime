/** The rounds of a task that was opened again, as its page says them (`rounds.ts`). */
import type { TaskStates } from "../../../exec/states-types.js";

interface TaskRoundView {
  /** From 1. */
  round: number;
  startedAt: string;
  /** Why it began; absent for the first. */
  reason?: string;
  /** The check that failed and is the reason, by its name, with where to read of it. */
  check?: { name: string; url?: string };
  /** How it ended; absent for the one the task is in. */
  end?: "completed" | "failed" | "cancelled";
  /**
   * How far the task was in the states of its factory when the next round began. Absent for the
   * round it is in, whose states are the task's own, and for a task without states.
   */
  states?: TaskStates;
}

export interface TaskRounds {
  /** The first one first; absent for a task that was never opened again. */
  rounds?: TaskRoundView[];
}
