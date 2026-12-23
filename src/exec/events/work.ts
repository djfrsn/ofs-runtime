/** Payloads of the events of the work pool (`docs/events.md`, `docs/design/work-pool.md`). */
import type { WorkHolder } from "../work.js";

export interface WorkPayloadMap {
  /**
   * A check or a command stage's command had to wait for units of the machine's work pool
   * before it started. Written with the step the command belongs to, and only when it waited:
   * the wait is in neither the check's `durationMs` nor its timeout.
   */
  "work.waited": {
    visit: number;
    kind: "check" | "command";
    /** What waited: `check <name>` or `stage <name>`. */
    name: string;
    /** The units it was granted. */
    units: number;
    /** The pool's size then. */
    size: number;
    waitedMs: number;
    /** What held the pool when the wait began, at most five. */
    behind: WorkHolder[];
  };
}
