/**
 * Payloads of the events of the process that runs a task: its start and stop, its errors, and the
 * checkpoint that closes each step (`docs/events.md`).
 */
import type { Actor } from "../actor.js";
import type { TurnCutPayload } from "../event-payloads.js";
import type { TaskStatusValue } from "../events.js";
import type { Position } from "../position.js";

export interface RunnerPayloadMap {
  // --- runners (one `run` call that did work) -------------------------------
  /** `actor`: who started or resumed this run of the task. */
  "runner.started": {
    runner: string;
    takeover?: { previousRunner: string };
    actor?: Actor;
  };
  /**
   * How long the task waited for a run slot before this run, counted by the process that runs it
   * from its first ask. Written with `runner.started`, and only when the task waited.
   */
  "slot.waited": { waitedMs: number };
  /**
   * Another runner took over (`ofs start --take-over`) while this task was at work: the build that
   * finishes the steps it had, `steps` of them on the machine, and the one that takes every later
   * step. `version` is the package's. `died`: `from` had taken over from `to` itself and died, so `to`
   * starts steps again; `steps` are then those that `from` ran.
   */
  "runner.handover": {
    from: { pid: number; version: string };
    to: { pid: number; version: string };
    steps: number;
    died?: true;
  };
  /**
   * `actor`: who asked for the stop (`ofs stop`, `ofs start --take-over`), when one ended this run before its task did.
   * `branchTip`: the commit the task's branch was at when this run let go of it; absent for a task
   * without one git worktree and in a log written before it was recorded.
   */
  "runner.stopped": {
    runner: string;
    status: TaskStatusValue;
    branchTip?: string;
    actor?: Actor;
  };
  error: { during: string; message: string; cut?: TurnCutPayload };
  // --- checkpoint ----------------------------------------------------------------
  /** Closes every executor step: the task's status and position after the step. */
  "step.committed": {
    step: string;
    status: TaskStatusValue;
    position: Position;
  };
}
