/**
 * How far an answer lets its task run (`ofs answer --to`, docs/execution.md, "Running to a
 * checkpoint"): what the events record of it. Types only, apart from `run-to.ts`, which reads
 * those events.
 */

/** The answer that said how far the task runs: the gate it was given at, and what it said. */
export interface Approval {
  gateId: string;
  gate: string;
  stage: string;
  /** The target as it was given. */
  to: string;
}

/** Where a task stopped because it had run as far as an answer said. */
export interface RunToStop {
  /** What the answer asked for. */
  target: string;
  /** What was reached: the target, or the next checkpoint when the route did not pass it. */
  at: string;
  /** The gate of the answer that asked. */
  approvalGateId: string;
}
