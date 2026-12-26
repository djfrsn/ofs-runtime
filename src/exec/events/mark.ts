/** Payload of the event of a mark: what was said of a task's landed commit from outside the task. */
import type { DelegatedFields, IntervenedBy } from "../event-payloads.js";
import type { TaskMark } from "../states-types.js";

export interface MarkPayloadMap {
  /**
   * `ofs mark` said of a commit that something is green or red, and this task has it: its landed
   * commit is that commit or an older one, or the caller named the task. The newest of a name counts.
   */
  "mark.given": IntervenedBy & Pick<DelegatedFields, "for" | "rule"> & TaskMark;
}
