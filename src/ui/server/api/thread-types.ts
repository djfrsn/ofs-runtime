/**
 * NOT SERVED YET. The shape `GET /api/task/<id>/thread` will have once the runtime keeps a
 * task's thread: messages a person sent to a worker and where each stands (roadmap 0.2.10), a
 * worker that reported it cannot go on (0.2.10). No handler answers this path. The page's parts for it are drawn in the
 * workbench only, from made-up answers of this shape (`app/src/pages/task/seed-thread.ts`).
 *
 * What the runtime does keep, the messages of `ofs say` and whether each was delivered, is served
 * by `messages.ts` and is on the Task page. That a worker asked for a decision, and what it asks, is
 * the gate it asked for: `blocked.ts` says which one that is.
 *
 * What reopening a task that ended would run again is served on a path of its own (`reopen.ts`),
 * since it depends on the worker that is written to: its answer is `ReopenView`.
 *
 * What the runtime must record for it is in `docs/decisions/gates-and-autonomy.md`.
 */

/** A message a person sent to a worker of the task (`message.sent` and what followed it). */
export interface ThreadMessageView {
  id: string;
  text: string;
  /** Who sent it, as the task names a person. */
  from: string;
  sentAt: string;
  /**
   * `queued`: waits for the running turn to end. `delivered`: the worker has it as a prompt.
   * `cancelled`: taken back before it was delivered, and never sent.
   */
  state: "queued" | "delivered" | "cancelled";
  /** While queued: the turn whose end delivers it. */
  afterTurn?: number;
  /** It cancelled the running turn to be delivered at once. */
  interrupted?: boolean;
  /** Where it was delivered: the stage, and the turn it became the prompt of. */
  stage?: string;
  turn?: number;
}

/** Whom a reply written now would go to, and where that worker stands. */
export interface ThreadReplyView {
  worker: string;
  stage: string;
  /** What the worker is doing: a reply to one that is `running` waits or interrupts. */
  state: "running" | "waiting" | "blocked" | "completed";
  /** The turn that is running, counted within the visit. */
  turn?: number;
  /** The attempt of the stage and its limit: an interrupt leaves both as they are. */
  attempt?: number;
  maxAttempts?: number;
  /** What a reply sent during a turn does, by the factory's setting. */
  whileRunning: "wait" | "interrupt";
}

/** A worker that ended its turn because it needs a decision of a person. */
export interface BlockedView {
  worker: string;
  stage: string;
  visit: number;
  since: string;
  /** What it needs to know. A name between backticks is code. */
  reason: string;
  /** What it assumed up to here, each in a sentence. */
  assumptions: string[];
  /** Answers it offers, each short enough for a button. */
  suggestions: string[];
  /** How many files the visit changed so far, and the first of them, relative to the repository. */
  filesChanged: number;
  files: string[];
  checks: "not-run" | "passed" | "failed";
}

/** A stage or a gate that runs again when the task is reopened. */
export interface ReopenStepView {
  name: string;
  kind: "stage" | "gate";
  /** For the stage the message goes to: the visit it starts, counted in the new round. */
  visit?: number;
}

/**
 * What reopening a task that ended would do, before a person confirms it. Its visits are counted
 * for the new round, as the limit counts them.
 */
export interface ReopenView {
  /** The stage whose worker gets the message, the visit that starts, and the limit of visits. */
  stage: string;
  worker: string;
  visit: number;
  maxVisits: number;
  /** From that stage on, in the order of the blueprint. */
  runsAgain: ReopenStepView[];
  /**
   * What the round goes on with. After a merge it has a new branch and makes a new pull request,
   * so neither is named. The worktree is named by its folder under the home, never by a path of
   * the machine.
   */
  kept: {
    worktree?: string;
    branch?: string;
    pullRequest?: number;
    /**
     * The log knows of no merge of the pull request, and this read asks no forge. Opening the task
     * asks it: if it is merged there, the round begins on a new branch and makes a new one.
     */
    unlessMerged?: true;
  };
}

export interface ThreadResponse {
  reply: ThreadReplyView;
  /** Oldest first. */
  messages: ThreadMessageView[];
  blocked?: BlockedView;
  /** Only for a task that ended and can be reopened. */
  reopen?: ReopenView;
}
