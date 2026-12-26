import type { Json } from "../model/types.js";
import type { GateMode, TextRef } from "./events.js";
import type { PendingLimitEdge } from "./visit-limit-types.js";

/**
 * The executor's durable position inside a task. Serialized as JSON in the state store and
 * replaced, together with the events of the step, in one transaction per step.
 */

/** Outputs of one stage in a scope run (the latest visit wins). */
interface StageResult {
  visit: number;
  outputs: Json;
}

/** A human answer to a gate, as recorded in the context of the scope run. */
export interface GateAnswer {
  stage: string;
  /** Visit of `stage` in which the gate was answered. */
  visit: number;
  gate: string;
  choice?: string;
  text?: string;
  /** The kind of answerer: `human`, `delegate`, or `approval` for an earlier approval. */
  answeredBy: string;
  /** The delegate that answered, when `answeredBy` is `delegate` (docs/cli.md). */
  delegate?: string;
}

/** One scope run on the stack. The root frame is first. */
export interface Frame {
  /** Scope name: `root`, or the name of the wrapper stage. */
  scope: string;
  /** Worker that drives the scope. */
  worker: string;
  /** Run the scope's own turns belong to: `<task>/root`, or `<task>/<stage>@<visit>` for a child run. */
  runId: string;
  /** For nested scopes: the visit number of the wrapper stage that opened this run. */
  wrapperVisit?: number;
  /** Latest outputs of each stage of this scope run, by stage name, in first-completion order. */
  results: Record<string, StageResult>;
  /** Latest answer of each gate answered in this scope run, keyed `<stage>/<gate>`. */
  gateAnswers: Record<string, GateAnswer>;
}

/**
 * The wait a command stage is in after a run of its command asked to be run again later
 * (`x-ofs.run.retry`, docs/execution.md). Durable, like the rest of the position: a process that
 * starts in the middle of a wait resumes at `dueAt` and not a full interval after its own start.
 */
export interface RetryState {
  /** Runs the command has had in this visit of the stage. */
  runs: number;
  /** Clock value at the first start of the command in this visit: what the timeout counts from. */
  firstStartedAt: number;
  /** Clock value at which the next run is due. */
  dueAt: number;
}

/** Re-ask state shared by turns that the runtime may ask again. */
interface Retry {
  /** 1-based. Attempt 1 is the first ask; each re-ask adds one. */
  attempt: number;
  /**
   * The message sent instead of the full prompt when asking again (or continuing after a gate).
   * Kept by reference: it can hold long check output, which belongs in a blob, not in the log.
   */
  followUp?: TextRef;
}

export type Phase =
  /** Choose the next stage: the scope's `start` edges (`from` absent) or a stage's `to` edges. */
  | ({ kind: "edges"; from?: string } & Retry)
  /** Enter a stage: count the visit, then run a leaf or open a nested scope. */
  | {
      kind: "enter";
      /** Delivery check failure for the first turn of a new repair visit. */
      repair?: TextRef | undefined;
      stage: string;
      /**
       * For a task created with an entry stage inside nested scopes: the stages still to descend
       * into after this one (entering a scope with a path skips its `start` edges).
       */
      path?: string[];
      /**
       * For a task opened again at a stage inside nested scopes: what the stages of each scope on
       * that way gave that do not run again, by the scope's name.
       */
      given?: Record<string, Frame["results"]>;
      /**
       * Set by `retryTask` after a visit-limit failure, and by `iterate` at the gate `run-to`:
       * enter once more without the limit.
       */
      force?: boolean;
      /**
       * Set when a person answered `again` at the `visit-limit` gate: this entry is one more than
       * `maxVisits` allows, and `visit.counted` records it as such (docs/execution.md).
       */
      atLimitGate?: boolean;
      /**
       * Set when a person answered `stop` at the `visit-limit` gate a delivery's return opened:
       * after `ofs retry` that gate opens again before the stage is entered.
       */
      held?: PendingLimitEdge;
    }
  /** Issue a stage turn for a leaf stage. */
  | ({
      kind: "turn";
      repair?: TextRef | undefined;
      stage: string;
      visit: number;
      /** Gates the stage asked for (and got answered) during this visit. */
      requested: string[];
      /** Set when the turn continues the stage after a gate it asked for was answered. */
      afterGate?: string;
    } & Retry)
  /** Run the command of a command stage (`x-ofs.run`): no turn, no session, one attempt. */
  | {
      kind: "command";
      stage: string;
      visit: number;
      /**
       * Set once a run of the command asked to be run again later (`x-ofs.run.retry`): the runs
       * made in this visit, when the first of them started, and when the next one is due. The
       * task is `waiting_retry` until that time; `ofs retry` clears it, so the limits start again.
       */
      retry?: RetryState;
    }
  /** Run the stage's checks, starting at `index`, on outputs that already passed validation. */
  | {
      kind: "checks";
      stage: string;
      visit: number;
      attempt: number;
      requested: string[];
      index: number;
      outputs: Json;
    }
  /** Evaluate the stage's gates, starting at `index`. */
  | ({
      kind: "gates";
      stage: string;
      visit: number;
      index: number;
      skip: string[];
    } & Retry)
  /** Waiting for a human answer to a gate row. */
  | {
      kind: "wait";
      gateId: string;
      stage: string;
      gate: string;
      visit: number;
      /**
       * `requested`: the stage asked mid-work and continues after the answer. `completion`: next
       * gate or edges. `limit`: the runtime's own gate at a stage's visit limit, and the edge it
       * holds is in `limit`.
       */
      mode: GateMode;
      /** For `requested`: the attempt to continue with. For `completion`: the index of this gate. */
      attempt: number;
      index: number;
      requested: string[];
      skip: string[];
      /** `mode: limit`: the edge that was about to be taken when the stage reached its limit. */
      limit?: PendingLimitEdge;
      /** `mode: limit` at a delivery's return: the repair of the entry the gate holds. */
      repair?: TextRef | undefined;
    }
  /** The task is finished; no step remains. */
  | { kind: "done" };

export interface Position {
  stack: Frame[];
  phase: Phase;
}

/** The stage a phase concerns, when it concerns one. */
export function phaseStage(phase: Phase): string | undefined {
  switch (phase.kind) {
    case "edges":
      return phase.from;
    case "done":
      return undefined;
    default:
      return phase.stage;
  }
}

/** What a scope begins with: the results its frame has already, and the first phase in it. */
interface ScopeStart extends Pick<Frame, "results"> {
  phase: Phase;
}

/** How `scope` begins when this phase enters it. */
export function insideScope(
  { path = [], given = {} }: Extract<Phase, { kind: "enter" }>,
  scope: string,
): ScopeStart {
  const [stage, ...rest] = path;
  return {
    results: given[scope] ?? {},
    phase:
      stage === undefined
        ? { kind: "edges", attempt: 1 }
        : { kind: "enter", stage, path: rest, given },
  };
}

/** A position in one line: the scopes on the stack, the phase, and the stage it concerns. */
export function positionSummary(position: Position): string {
  const stage = phaseStage(position.phase);
  const scopes = position.stack.map((frame) => frame.scope).join(" > ");
  return `${scopes === "" ? "(no scope)" : scopes}: ${position.phase.kind}${stage === undefined ? "" : ` ${stage}`}`;
}
