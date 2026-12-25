/**
 * Payloads of the events of a proposed improvement: what the proposing task was asked about, what it
 * proposed, and the task an approval started (`docs/improve.md`, `docs/events.md`).
 */
import type { Actor } from "../actor.js";

/**
 * What a proposal asks for: one change to the factory, one to the code of a repository, one thing to
 * do on this machine, or none, when the problems have nothing in common.
 */
export type ChangeKind = "factory" | "code" | "machine" | "nothing";

/** One of the problems the proposing agent was given. */
export interface ProposalCase {
  /** The event that is its evidence. */
  event: string;
  /** The finished task it is of. */
  task: string;
  /** What went wrong, in the runtime's words and the factory's names: no text of a log. */
  what: string;
}

export interface ImprovementPayloadMap {
  /** In the log of a proposing task, written with it: the group of problems it is about. */
  "improvement.asked": {
    /** The group: an id `ofs improve --report` shows. */
    group: string;
    problem: string;
    cases: ProposalCase[];
    /** Every event of the group: what is not counted again once the proposal is answered. */
    evidence: string[];
    by: string;
    channel: string;
    interactive?: boolean;
    actor?: Actor;
  };
  /** The proposing stage ended with a version of the proposal; the last one counts. */
  "improvement.proposed": {
    visit: number;
    kind: ChangeKind;
    title: string;
    finding: string;
    /** The events of the cases that show the finding. */
    cases: string[];
    /** The request, or what to do on this machine; absent for `nothing`. */
    request?: string;
    /** The gate that waits for the answer; absent for `nothing`, which has none. */
    gate?: string;
  };
  /** A person approved the proposal, and this task was started with the request. */
  "improvement.approved": {
    gateId: string;
    task: string;
    /** The request as approved. */
    request: string;
    /** Whether the person changed it: the proposed one is on `improvement.proposed`. */
    changed: boolean;
  };
  /** In the log of the task an approval started, written with it. */
  "task.from_proposal": {
    /** The proposing task. */
    proposal: string;
    /** The lines of other tasks' logs the proposal was made from: they stay on this machine. */
    log?: string;
  };
}
