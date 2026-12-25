/**
 * Payloads of the events that hold a task where it is until a person acts. Kept apart from
 * `events.ts` so that file stays small; every type is documented in `docs/events.md`.
 */
import type { Actor } from "./actor.js";

/**
 * The executor found a gate's row saying answered while the log does not hold that answer, or
 * holds another one (decision 254). The gate is open again: the row's answer is cleared and
 * the task waits for a person to answer it through `ofs answer`.
 */
interface GateReopenedPayload {
  gateId: string;
  gate: string;
  /** The kinds of difference `ofs verify` reported for the gate (`gate-answered-without-event`, ...). */
  differences: string[];
  /**
   * `ofs verify`'s sentence for each difference, as it was before the row was cleared: what the
   * row held and what the log leads to, a text by length and digest only.
   */
  found: string[];
  /** One sentence for a person: which gate, why, and what to run. */
  reason: string;
}

/**
 * The digest of the factory a task runs under, recorded by the first process that touched a task
 * created before `task.created` carried one (decision 258). Always `late: true`.
 */
interface FactoryDigestRecordedPayload {
  digest: string;
  late: true;
}

/**
 * A process built the factory with another digest than the one the task runs under, and the
 * task does not continue until a person accepts the change (decision 257). Written once
 * per new digest.
 */
interface FactoryChangedPayload {
  /** The digest the task runs under. */
  from: string;
  /** The digest of the factory as its files are now, in the process that found it. */
  to: string;
  /** One sentence for a person: which task, what changed, and the command that accepts it. */
  reason: string;
}

/**
 * A process found the factory's files changed while the task had only closing work left, and the
 * task went on under the files it started with. Written once per new digest.
 */
interface FactoryContinuedPayload {
  /** The digest the task runs under, and went on under. */
  from: string;
  /** The digest of the factory as its files are now, in the process that found it. */
  to: string;
  /** One sentence for a person: what changed, and why the task was not held. */
  reason: string;
}

/**
 * The factory as its files are now was accepted for this task (`ofs accept`): by a person, or by
 * a delegate one declared (`--as`).
 */
interface FactoryAcceptedPayload {
  /** The digest the task ran under; absent for a task that had none recorded. */
  from?: string;
  /** The digest accepted: the task runs under it from now on. */
  digest: string;
  /** `human` for a person, `delegate` for a delegate of one. */
  by: string;
  channel: string;
  interactive?: boolean;
  /** The delegate that accepted, when `by` is `delegate`. */
  delegate?: string;
  /** The entry of the delegate's `accept` list that allowed it, as declared. */
  rule?: { factory: string };
  actor?: Actor;
}

/** Something that keeps a task where it is until a person acts, as `ofs show` and the API say it. */
export interface TaskHold {
  /**
   * `gate-reopened`: a gate's row held an answer the log does not (decision 254), or its answer
   * cancelled the task, which was then retried (1020).
   * `factory-changed`: the factory's files changed since the task started (decision 257).
   * `no-agent`: nobody attends the task, and no agent is named that may do its next turn
   * (`attended.ts`).
   */
  kind: "gate-reopened" | "factory-changed" | "no-agent";
  /** What happened and what a person runs. */
  message: string;
  /** The gate, for `gate-reopened`. */
  gateId?: string;
  /** For `factory-changed`: the digest the task runs under, and the one found. */
  from?: string;
  to?: string;
}

/**
 * Agents whose sign-in is for attended work only were passed over for a worker's turns, because
 * nobody attends the task (docs/execution.md, "An agent for attended work only"). The event's
 * `worker` names the worker.
 */
interface AgentPassedOverPayload {
  /** The worker's role; absent for one that declares none. */
  role?: string;
  /** The agents passed over, in the order the role names them. */
  passed: { harness: string; model: string }[];
  /** The agent that does the work; absent when none may: the task then waits. */
  takes?: { harness: string; model: string };
  /** Why, in a sentence; without `takes`, also what a person adds to the config. */
  reason: string;
}

/** The payloads of the events of this module, by type (part of `PayloadMap`). */
export interface HoldPayloadMap {
  "agent.passed_over": AgentPassedOverPayload;
  "gate.reopened": GateReopenedPayload;
  "factory.digest_recorded": FactoryDigestRecordedPayload;
  "factory.changed": FactoryChangedPayload;
  "factory.continued": FactoryContinuedPayload;
  "factory.accepted": FactoryAcceptedPayload;
}
