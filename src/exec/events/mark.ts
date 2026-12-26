/**
 * Payloads of the events of marks: what was said of a task's landed commit from outside the task, and
 * what a person can do to see whether the change works before they give theirs.
 */
import type { DelegatedFields, IntervenedBy } from "../event-payloads.js";
import type { TaskMark } from "../states-types.js";

export interface MarkPayloadMap {
  /**
   * `ofs mark` said of a commit that something is green or red, and this task has it: its landed
   * commit is that commit or an older one, or the caller named the task. The newest of a name counts.
   */
  "mark.given": IntervenedBy & Pick<DelegatedFields, "for" | "rule"> & TaskMark;
  /**
   * The worker that made the change said, beside its accepted result, what to open or do to see it
   * work. Asked for in a factory with a mark a person gives; the newest counts.
   */
  "mark.try_suggested": { visit: number; text: string };
}
