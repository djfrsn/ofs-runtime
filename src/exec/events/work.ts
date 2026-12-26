/** Payloads of the events of the work pool (`docs/events.md`, `docs/design/work-pool.md`). */
import type { WorkHolder } from "../work.js";

export interface WorkPayloadMap {
  /**
   * A command had to wait for units of the machine's work pool before it started, or gave its
   * place up while it waited. A check or a command stage's command writes it with its step: the
   * wait is in neither the check's `durationMs` nor its timeout. A command run by `ofs exec`
   * (`kind: exec`), in an agent's turn or inside a check, and one that gave up are written when
   * the step they were in is over, with `startedAt`.
   */
  "work.waited": {
    /** Absent for a wait outside a stage visit. */
    visit?: number;
    kind: "check" | "command" | "exec";
    /** What waited: `check <name>`, `stage <name>`, or the words of the `ofs exec` command. */
    name: string;
    /** When the wait began (ISO 8601); absent when the event is written with the command's step. */
    startedAt?: string;
    /** The units it was granted; 0 for a command that gave its place up. */
    units: number;
    /** The pool's size then. */
    size: number;
    waitedMs: number;
    /** What held the pool when the wait began, at most five. */
    behind: WorkHolder[];
  };
}
