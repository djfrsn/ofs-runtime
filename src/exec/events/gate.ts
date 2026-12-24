/** Payloads of the events of gates: evaluated, opened, answered (`docs/events.md`). */
import type { Actor } from "../actor.js";
import type {
  CriterionOp,
  DelegateRulePayload,
  GateMode,
  TaskCriterion,
} from "../event-payloads.js";
import type { Approval, RunToStop } from "../run-to-types.js";
import type {
  PendingLimitEdge,
  VisitLimitEdgePayload,
} from "../visit-limit-types.js";

export interface GatePayloadMap {
  // --- gates -------------------------------------------------------------------
  "gate.evaluated": {
    gate: string;
    open: boolean;
    /** `autonomy`: it opens and has a policy, whose `autonomy.assessed` follows (docs/autonomy.md). */
    how: "unconditional" | "openIf" | "model" | "autonomy";
    command?: string;
    exitCode?: number | null;
    reason?: string;
  };
  "gate.rejected": { gate: string; attempt: number; reason: string };
  "gate.opened": {
    gateId: string;
    gate: string;
    mode: GateMode;
    /** What is asked: the gate's own prompt, or for `requested` the worker's question. */
    prompt: string;
    expectedOutputs: string;
    answers?: string[];
    /** `x-ofs.answeredBy` of the gate: `person` when no delegate may answer it. */
    answeredBy?: "person";
    /**
     * What the worker presented: the stage's outputs; empty for `requested`. An older log has the
     * worker's question here, and the gate's own prompt in `prompt`.
     */
    presented: string;
    /** `requested`: the worker's question. */
    question?: string;
    /** `mode: limit`: the stage that reached its limit, the limit, and the edge that was held. */
    visitLimit?: PendingLimitEdge;
    /** How far an answer here may let the task run (`ofs answer --to`, docs/execution.md). */
    targets?: string[];
    /** The runtime's own gate `run-to`: the target the task ran to, and where it stopped. */
    reached?: RunToStop;
  };
  "gate.answered": {
    gateId: string;
    gate: string;
    choice?: string;
    text?: string;
    /**
     * `human` for a person, `delegate` for a delegate of one (docs/cli.md), `approval` when an
     * earlier approval answered a pre-approvable gate (docs/execution.md).
     */
    by: string;
    channel: string;
    interactive?: boolean;
    /** The delegate that answered, when `by` is `delegate`. */
    delegate?: string;
    /** The rule of the machine config that allowed the delegate's answer, as declared. */
    rule?: DelegateRulePayload;
    /** `ofs answer --criteria`: the task's criteria from this answer on, in place of the earlier ones. */
    criteria?: TaskCriterion[];
    /** How `criteria` came from the list before, item by item; `criteria` wins where they disagree. */
    criteriaOps?: CriterionOp[];
    actor?: Actor;
    /** `ofs answer --to`: how far the task runs from this answer on. */
    to?: string;
    /** The approval that gave this answer, when `by` is `approval`. */
    approval?: Approval;
  };
  /** A human answer that was refused (not one of `x-ofs.answers`, gate already answered, task closed). */
  "gate.answer_rejected": {
    gateId: string;
    gate: string;
    choice?: string;
    text?: string;
    by: string;
    channel: string;
    /** The delegate whose answer was refused, when `by` is `delegate`. */
    delegate?: string;
    /** `invalid-choice`, `empty-answer`, `already-answered` or `task-closed`. */
    reason: string;
    actor?: Actor;
  };
  "gate.resumed": {
    gateId: string;
    gate: string;
    mode: GateMode;
    /** `again` at the gate a delivery's return opened: the entry it allows follows no edge. */
    atVisitLimit?: VisitLimitEdgePayload;
  };
}
