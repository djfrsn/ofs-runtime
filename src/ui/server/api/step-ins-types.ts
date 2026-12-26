/**
 * What the answers about tasks say of people stepping in (`step-ins.ts`). Types only, so the
 * control room's page can name them without the server's code.
 */
import type { InterventionKind } from "../../../exec/event-payloads.js";
import type { ActorView } from "../api-types.js";
import type { NearMatchRow } from "./near-match-types.js";

/**
 * One thing done to a task from outside the factory: a `task.intervened` of any kind, or a
 * `task.retried`, `task.reopened`, `task.cancelled`, `task.paused` or `task.resumed` the runtime did not write itself. What was not recorded is
 * absent: nothing here is worked out.
 */
export interface StepInView {
  /** The kind of the intervention, or the command that was given. */
  kind:
    | InterventionKind
    | "retry"
    | "reopen"
    | "cancel"
    | "pause"
    | "stop"
    | "resume";
  at: string;
  /** `human`, `agent`, or `delegate`. */
  by: string;
  /** The delegate, when `by` is `delegate`. */
  delegate?: string;
  /** The person the delegate acted for; only a command records it. */
  for?: string;
  actor?: ActorView;
  /** The words left with it, as plain text: at most 2,000 characters of them. */
  text?: string;
  /** `text` is the start of a longer one; the whole is in the task's events. */
  textCut?: true;
  /** Of a `take`: the commit of the task that was taken, its repository, and the branch it went to. */
  commit?: string;
  repo?: string;
  branch?: string;
}

/**
 * That a person landed the work: a resolution that is not the runtime's, or a merge recorded for a
 * task that completed. It says nothing of the task's status, which stays as it was.
 */
export interface FinishedByHandView {
  at: string;
  /** The commit that was named, in full, and its repository; a merge records none. */
  commit?: string;
  repo?: string;
}

/** What a row of the list says of it. */
export interface StepInRow extends NearMatchRow {
  /** How often somebody stepped in, notes left out; absent when nobody did. */
  stepIns?: number;
  /** Absent for a task no person landed. */
  finishedByHand?: FinishedByHandView;
}

/** What the page of one task says beside that. */
export interface StepInDetail {
  /** Every step-in and note, oldest first: the last 200. Absent when there is none. */
  steppedIn?: StepInView[];
  /**
   * How the runner found the work of a task it resolved itself: the branch that holds it, and
   * whether a commit there names the task or the task's branch adds nothing to it.
   */
  found?: { branch: string; signal: "named" | "no-change" };
}
