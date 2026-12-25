/**
 * The answer of `GET /api/improve/proposal/<id>/detail` (`improve-detail.ts`): what a proposal's
 * record and its repository hold beyond what `GET /api/improve/proposal/<id>` says — the change as
 * lines, the signals it was made from as the log has them, and the reports of a comparison a
 * person ran. No field names a folder of the machine the server runs on.
 */

import type { Place } from "../../../app/place.js";
import type { TaskCalledView } from "../api-types.js";

/** One line of a change: as it was and is, taken away, or put in. Text, never markup. */
interface ImproveLineView {
  kind: "same" | "removed" | "added";
  /** Its number in the file before the change; absent for a line that was put in. */
  before?: number;
  /** Its number in the file after; absent for a line that was taken away. */
  after?: number;
  text: string;
}

interface ImproveHunkView {
  /** The line git begins a hunk with: `@@ -49,5 +49,9 @@ ## When you implement`. */
  header: string;
  lines: ImproveLineView[];
}

interface ImproveFileChangeView {
  /** The file's name in its repository (or in the factory's folder, for a patch). */
  name: string;
  /** Its name before, when the change renamed it. */
  from?: string;
  change: "changed" | "added" | "removed" | "renamed";
  added: number;
  removed: number;
  /** True for a file git does not show as lines. */
  binary: boolean;
  hunks: ImproveHunkView[];
}

/** The change of a proposal, or why none can be shown. */
export type ImproveChangeView =
  | {
      kind: "lines";
      files: ImproveFileChangeView[];
      /** True when the change has more lines than are sent: `ofs improve diff` prints all. */
      cut: boolean;
    }
  /** The record kept no change: the proposal was refused. */
  | { kind: "none" }
  /** A change was kept and cannot be read now: its commit, or its patch file, is gone. */
  | { kind: "gone" };

/** One signal behind a proposal, as its record holds it. */
/** With what its task is called, while the task is still in the factory's state. */
export interface ImproveSignalView extends Partial<TaskCalledView> {
  /** The id of its event; for a signal a plugin gave, which is no event, `s-` and a hash. */
  eventId: string;
  taskId: string;
  /** What kind of signal it is (`check-failed`, `judge-failed`, …; docs/improve.md), a plugin's with its id. */
  kind: string;
  stage?: string;
  worker?: string;
  /** What it is about: a check's name, a scorer, a class of reason. */
  detail?: string;
  /** When it happened. */
  time: string;
  /**
   * Text of the log (a reason, the end of a check's output), or a plugin's own words. Folders of the
   * machine are replaced.
   */
  excerpt?: string;
  /** The evidence of a signal a plugin gave, as the plugin gave it. */
  link?: Place;
}

/** The two reports `ofs improve compare` wrote for one suite, each with when it was written. */
export interface ImproveCompareView {
  suite: string;
  /** When the report of the factory as it is was written; absent when there is none. */
  currentAt?: string;
  /** When the report of the factory as proposed was written. */
  proposedAt?: string;
}

export interface ImproveDetailResponse {
  now: string;
  change: ImproveChangeView;
  /** At most `MAX_SIGNALS` of them, in the record's order. */
  signals: ImproveSignalView[];
  /** How many signals the record holds in all. */
  signalCount: number;
  /** How many of them are grades of a scorer that is not validated now, which are not sent. */
  hiddenSignals: number;
  /** How many turns the proposal's session took; the last is the accepted one unless it was refused. */
  turns: number;
  /** One entry for each benchmark suite the record names. */
  compare: ImproveCompareView[];
}
