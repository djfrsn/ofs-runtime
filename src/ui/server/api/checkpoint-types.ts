/**
 * Checkpoints as the pages read them (docs/execution.md, "Running to a checkpoint").
 *
 * `GET /api/gate/<id>/run-until` is served (`run-until.ts`): what each answer of an open gate can
 * do, with and without a target of `ofs answer --to`, read from the blueprint the task runs under.
 *
 * `GET /api/task/<id>/checkpoints` (`task-checkpoints.ts`): what the task went past, what an answer
 * approved ahead, how far it runs, and where it stopped, derived from its log: the log has no event
 * of its own for any of them. `GET /api/factory/<id>/checkpoints` (`factory-checkpoints.ts`): what
 * the factory's file declares.
 */

import type { CostView } from "../api-types.js";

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

/** A gate an earlier answer approved ahead: it opened and did not stop the task. */
export interface PreApprovedGateView {
  gateId: string;
  gate: string;
  stage?: string;
  /** The gate whose answer ran past it, and the id of that gate. */
  byGate: string;
  byGateId: string;
  /** The event of that answer in the task's log; absent when the log does not name it. */
  answerEvent?: string;
  /** How far that answer sent the task: `next`, a checkpoint or `pull-request`. */
  to: string;
  at: string;
}

/** A checkpoint the task came to while an answer said how far it runs. */
export interface CheckpointReachedView {
  checkpoint: string;
  /** The stage it stands after. */
  stage: string;
  /** The task went on (`false`), or stopped here (`true`). */
  stopped: boolean;
  /** Where the answer that carried the task here sent it. */
  to: string;
  /** The gate that answer was given at. */
  sinceGate: string;
  at: string;
}

/** What is ahead of a task that stopped, in the order it can come to it. */
export interface CheckpointAheadView {
  name: string;
  kind: "stage" | "gate" | "checkpoint";
  /** Of a gate: the factory's file lets an answer with a target approve it ahead. */
  preApprovable?: true;
}

/** What the task did between the answer and the checkpoint it stopped at. */
export interface CheckpointStopView {
  /** The runtime's gate that is open there. */
  gateId: string;
  checkpoint: string;
  /** The stage that ended there: `iterate` runs it again. */
  stage: string;
  sinceGate: string;
  stoppedAt: string;
  /** The stages that ended since the answer, each once, in the order they first did. */
  stagesRun: string[];
  /** The files the task's commits changed since the answer, each once. */
  filesChanged: number;
  /** The checks that ran since the answer, by their last result. */
  checks: { passed: number; total: number };
  /** The cost of the turns since the answer, as a task's cost is served. */
  cost: CostView;
  /** What `continue` can name with `--to`. */
  targets: string[];
  /** Empty where nothing is, and where the runtime cannot tell. */
  ahead: CheckpointAheadView[];
}

/** `GET /api/task/<id>/checkpoints`. */
export interface TaskCheckpointsResponse {
  /** The checkpoints of the blueprint the task runs under; empty without any. */
  checkpoints: Array<{ name: string; stage: string }>;
  /** Where the last answer sent the task, while that still holds, and the gate it was given at. */
  runTo?: { to: string; gate: string };
  preApproved: PreApprovedGateView[];
  reached: CheckpointReachedView[];
  /** Set while the task waits at a checkpoint. */
  stop?: CheckpointStopView;
}

/** A checkpoint of a blueprint, as its file declares it. */
export interface BlueprintCheckpointView {
  name: string;
  /** The stage it stands after. */
  after: string;
  /** The last gate of that stage, which is answered before the checkpoint is reached. */
  gate?: string;
  /** The stage it stands before, where exactly one follows. */
  before?: string;
  /** How many tasks of this factory stopped at it, each counted once. */
  tasks: number;
}

/** Whether an approval that runs past a gate answers it. */
export interface BlueprintGateRuleView {
  gate: string;
  stage: string;
  /** The answer an approval gives there (`x-ofs.preApprovable`); absent where it gives none. */
  answer?: string;
}

/** `GET /api/factory/<id>/checkpoints`. */
export interface BlueprintCheckpointsResponse {
  checkpoints: BlueprintCheckpointView[];
  gates: BlueprintGateRuleView[];
  /**
   * The lines of the factory's file that declare the checkpoints, as written; absent when they are
   * written in another place, as in a factory this one extends.
   */
  source?: { file: string; text: string };
}
