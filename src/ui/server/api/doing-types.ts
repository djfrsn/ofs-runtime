/**
 * What happens in a task at this moment, as facts without words: the page has the words, in one
 * place for the list and for the task's own page (`app/src/data/doing.ts`). A fact the runtime
 * does not record is absent, never guessed.
 */

/** A tool call of the turn under way. */
export interface CallNowView {
  /** `execute`, `read`, `edit`, ... as the agent's adapter says. */
  kind: string;
  /** The command line, or what the agent calls the call; cut to one short line. */
  what: string;
  /** When it began, and when it ended; no end while it runs. */
  at?: string;
  endedAt?: string;
}

/** Why the agent works again on what it had done. */
export type AgainView =
  /**
   * A check failed, of its own stage or of a delivery that sent the work back to it: which one, and
   * which attempt of how many of its visit this is.
   */
  | { kind: "check"; name: string; attempt: number; of?: number }
  /** The review asked for changes: how many of its findings hold the change up. */
  | { kind: "review"; points?: number }
  /** Another stage sent the work back, for a reason the runtime records in no form of its own. */
  | { kind: "stage"; from: string };

interface Since {
  /** When it began. */
  since: string;
}

export type TaskDoingView =
  /** An agent has a turn, since `since`. */
  | (Since & {
      kind: "agent";
      worker?: string;
      adapter?: string;
      model?: string;
      /** Its newest tool call; absent while it has made none. */
      call?: CallNowView;
      again?: AgainView;
      /** It reviews: which review of this change it is, counted from 1. */
      round?: number;
    })
  /** The checks of the stage run one after another: how many are done, and which one runs. */
  | (Since & { kind: "checks"; name?: string; done: number; of?: number })
  /** A check or a command waits for the machine's work pool. */
  | (Since & { kind: "machine"; next: string })
  /** The stage runs a command, or waits to run it again (`note`: what it says it waits for). */
  | (Since & { kind: "command"; note?: string })
  /** The forge checks the pull request; `again`: the job that it runs once more. */
  | (Since & { kind: "pull-checks"; again?: string })
  /** The change waits to land: behind which task, or else what for. */
  | (Since & { kind: "land-wait"; after?: string; note?: string })
  /** The change lands; `checking`: it is checked on the newest base first. */
  | (Since & { kind: "landing"; checking?: true })
  | (Since & { kind: "landed" })
  /** A person must merge the pull request. */
  | (Since & { kind: "merge" })
  /** Its agent has reached a usage limit; `resetsAt` where the agent said until when. */
  | (Since & {
      kind: "limit";
      adapter: string;
      what: string;
      resetsAt?: string;
    })
  /** A gate is open. */
  | (Since & { kind: "gate"; question: string })
  /** No runner is there to go on with it; `since`: of one that was under way, where it is recorded. */
  | { kind: "offline"; since?: string }
  /** It failed because this check did not pass in any of its attempts. */
  | { kind: "check-failed"; name: string; attempts: number }
  /** Somebody cancelled it. */
  | { kind: "cancelled"; reason?: string; by?: string; agent?: true };

/** `GET /api/task/<id>/now`: the same facts of one task, for what is looked at while it goes on. */
export interface TaskNowResponse {
  now: string;
  status: string;
  statusSince?: string;
  /** Absent where the runtime records nothing of the moment. */
  doing?: TaskDoingView;
}
