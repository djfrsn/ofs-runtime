/**
 * Checkpoints as the pages read them (docs/execution.md, "Running to a checkpoint").
 *
 * `GET /api/gate/<id>/run-until` is served (`run-until.ts`): what each answer of an open gate can
 * do, with and without a target of `ofs answer --to`, read from the blueprint the task runs under.
 *
 * NOT SERVED YET: `GET /api/task/<id>/checkpoints` (what the task passed, what was answered
 * ahead, and where it stopped) and `GET /api/factory/<id>/checkpoints`. No handler answers either
 * path. The page's parts for them are drawn in the workbench only, from made-up answers of these
 * shapes (`app/src/pages/task/seed-checkpoint.ts`).
 */

/** One thing on a way from a gate, in the order the task can come to it. */
export interface RunUntilStepView {
  name: string;
  kind: "stage" | "gate" | "checkpoint";
  /**
   * What the chosen target makes of it. `runs`: a stage the task can come to before it stops.
   * `preapproved`: a gate the answer answers ahead. `passes`: a checkpoint the task goes past.
   * `stops`: where the task stops: a gate that waits for an answer, the checkpoint that is
   * reached, or the stage after which the task stops when the target names no checkpoint.
   * `later`: after that stop.
   */
  does: "runs" | "preapproved" | "passes" | "stops" | "later";
  /**
   * Of a gate: why it stops whatever the answer says ("guards the push"). Nothing sets it: a
   * factory's file does not say it.
   */
  why?: string;
}

/** A way: its steps, and whether it is one. */
export interface RunUntilWayView {
  steps: RunUntilStepView[];
  /** A stage on it has more than one way on: which of the stages run is decided as the task goes. */
  branches?: boolean;
}

/** A place an answer can send its task to. */
export interface RunUntilTargetView extends RunUntilWayView {
  /** What `--to` takes: `next`, the name of a checkpoint, or `pull-request`. */
  to: string;
  /** `end`: the pull request. */
  kind: "next" | "checkpoint" | "end";
  /** The stage or gate the task would stop before, where it stops before one. Nothing sets it. */
  stopsBefore?: string;
  /** The factory's file names it as the one to offer first. Nothing sets it: no file can. */
  recommended?: boolean;
  /**
   * Why this answer cannot name it, in the sentence `ofs answer --to` refuses it with; its
   * `steps` are empty then.
   */
  refused?: string;
}

/** What one answer of the gate can do. */
export interface RunUntilAnswerView {
  /** The answer; absent at a gate that takes any words. */
  choice?: string;
  /** The answer ends the task: it has no way on, and no target. */
  ends?: boolean;
  /**
   * What the answer does without a target. `standing` when a target an earlier answer gave stays
   * (`next`, a checkpoint or `pull-request`): the way is the one to it.
   */
  without?: RunUntilWayView & { standing?: string };
  targets: RunUntilTargetView[];
}

/** `GET /api/gate/<id>/run-until`. */
export interface RunUntilResponse {
  gate: string;
  /** A gate that no answer can run past: stops for a person on every path. Nothing sets it. */
  alwaysStops?: string;
  /** Why no answer at this gate can name a target; `answers` is empty then. */
  none?: string;
  /** One entry for each answer the gate takes, in their order; one alone where it takes any words. */
  answers: RunUntilAnswerView[];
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
