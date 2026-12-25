/** The states of a proposal that is a task (docs/improve.md). Types alone: the page reads them too. */
export type ChangeState =
  /** The agent reads the problems and writes its first version. */
  | "proposing"
  | "waiting"
  /** A person sent it back and the agent writes the next version. */
  | "sent-back"
  | "rejected"
  /** Approved: the task that makes the change runs. */
  | "in-flight"
  /** That task waits for an answer at one of its gates. */
  | "at-gate"
  /** Its change is on its target. */
  | "merged"
  /** That task completed, and its log does not say that the change merged. */
  | "completed"
  /** The person did what it asked for on this machine. */
  | "done"
  | "nothing"
  /** The proposing task or the one that makes the change failed or was cancelled. */
  | "ended";
