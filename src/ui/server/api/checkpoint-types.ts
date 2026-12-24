/**
 * NOT SERVED YET. The shapes two reads will have once the runtime keeps checkpoints (roadmap
 * 0.3-a: `x-ofs.checkpoints` in the factory's file, `--to` on an answer, pre-approved gates):
 * `GET /api/gate/<id>/run-until` (how far an answer at an open gate can send its task, and what
 * each choice does on the way) and `GET /api/task/<id>/checkpoints` (what the task passed, what
 * was answered ahead, and where it stopped). No handler answers either path. The page's parts for
 * them are drawn in the workbench only, from made-up answers of these shapes
 * (`app/src/pages/task/seed-checkpoint.ts`).
 *
 * What the runtime must record for them is in `docs/decisions/gates-and-autonomy.md`.
 */

/** One thing on the way from a gate to the end of its task's path, in the order of the path. */
export interface RunUntilStepView {
  name: string;
  kind: "stage" | "gate" | "checkpoint";
  /**
   * What the chosen target makes of it. `runs`: a stage that runs. `preapproved`: a gate the
   * answer answers ahead. `passes`: a checkpoint the task goes past. `stops`: where the task
   * stops (the target, or a gate that cannot be answered ahead). `later`: after that stop.
   */
  does: "runs" | "preapproved" | "passes" | "stops" | "later";
  /** Of a gate: why it stops whatever the answer says ("guards the push"). */
  why?: string;
}

/** A place an answer can send its task to. */
export interface RunUntilTargetView {
  /** What `--to` takes: `next`, the name of a checkpoint, or `end`. */
  to: string;
  kind: "next" | "checkpoint" | "end";
  /** The stage or gate the task would stop before, where it stops before one. */
  stopsBefore?: string;
  /** The factory's file names it as the one to offer first. */
  recommended?: boolean;
  /** The whole way under this choice, from the gate that is open. */
  steps: RunUntilStepView[];
}

/** `GET /api/gate/<id>/run-until`. */
export interface RunUntilResponse {
  gate: string;
  /** A gate that no answer can run past: stops for a person on every path. */
  alwaysStops?: string;
  targets: RunUntilTargetView[];
}

/** A gate the task went past on a person's earlier approval (`gate.preapproved`). */
export interface PreApprovedGateView {
  gate: string;
  stage?: string;
  /** The gate whose answer ran past it, and the id of that answer's gate. */
  byGate: string;
  byGateId: string;
  /** How far that answer sent the task. */
  to: string;
  at: string;
}

/** A checkpoint the task reached (`checkpoint.reached`). */
export interface CheckpointReachedView {
  checkpoint: string;
  /** The task went on (`false`), or stopped here and waits for a person (`true`). */
  stopped: boolean;
  /** Where the answer that carried the task here sent it. */
  to: string;
  /** The gate that answer was given at. */
  sinceGate: string;
  at: string;
}

/** What the task did between the answer and the checkpoint it stopped at. */
export interface CheckpointStopView {
  checkpoint: string;
  sinceGate: string;
  stoppedAt: string;
  stagesRun: number;
  filesChanged: number;
  checks: { passed: number; total: number };
  /** As a task's cost is served: an amount, or a lower bound where a turn did not report one. */
  cost: { usd: number | null; atLeast?: boolean };
  /** The stage a person can send back with a note, and its worker. */
  iterate?: { stage: string; worker: string };
  /** What is still ahead, in the order of the path. */
  ahead: Array<{
    name: string;
    kind: "stage" | "gate" | "checkpoint";
    /** Of a gate: it stops for a person whatever is chosen. */
    alwaysStops?: boolean;
    why?: string;
  }>;
}

/** `GET /api/task/<id>/checkpoints`. */
export interface TaskCheckpointsResponse {
  /** Where the last answer sent the task, while that still holds. */
  runTo?: string;
  preApproved: PreApprovedGateView[];
  reached: CheckpointReachedView[];
  /** Set while the task waits at a checkpoint. */
  stop?: CheckpointStopView;
}

/** A checkpoint of a blueprint, as its file declares it. */
export interface BlueprintCheckpointView {
  name: string;
  after: string;
  /** The stage it stands before, where one follows it. */
  before?: string;
  /** What the file says of when it is reached, where no stage follows ("once the PR is open"). */
  when?: string;
  /** How many tasks of the window stopped at it. */
  tasks: number;
}

/** Whether an approval that runs past a gate answers it. */
export interface BlueprintGateRuleView {
  gate: string;
  preApprovable: "no" | "yes" | "never";
  why: string;
}

/** `GET /api/factory/<id>/checkpoints`. */
export interface BlueprintCheckpointsResponse {
  checkpoints: BlueprintCheckpointView[];
  gates: BlueprintGateRuleView[];
  /** The lines of the factory's file that declare them, as written. */
  source: { file: string; text: string };
}
