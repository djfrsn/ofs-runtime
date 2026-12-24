/** The payload of the event of a command whose output is findings (`docs/events.md`). */

/** One finding, as the published format has it (docs/guarantees.md, "A finding"). */
export interface Finding {
  id: string;
  kind: "budget" | "ratchet" | "replay" | "stress";
  status: "kept" | "broken" | "error";
  says: string;
  /** The number at the base commit; null with `beforeReason`, absent when none was asked for. */
  before?: number | null | undefined;
  beforeReason?: string | undefined;
  /** The number now; null when there is none. */
  measured: number | null;
  /** What `measured` is held against; a ratchet has `pin` instead, null when it has none. */
  limit?: number | undefined;
  pin?: number | null | undefined;
  /** Of `before`, `measured` and `limit` or `pin`. */
  unit: string;
  message: string;
  command: string;
  seconds: number;
}

export interface FindingsPayloadMap {
  /**
   * A check or a command stage's command that declares `findings: true` ended (docs/execution.md).
   * Written with the step of its `check.ran` or `command.ended`, after it, once for each run.
   */
  "findings.recorded": {
    visit: number;
    kind: "check" | "command";
    /** What printed them: `check <name>` or `stage <name>`. */
    name: string;
    /** The full id of the commit `before` was measured at, when the output names one. */
    base?: string | undefined;
    /** Empty when nothing was run (`errors`) or the output could not be read (`unreadable`). */
    findings: Finding[];
    /** Why nothing was run, as the output says it. */
    errors: string[];
    /** Why the output could not be read as findings; absent when it could. */
    unreadable?: string;
  };
}
