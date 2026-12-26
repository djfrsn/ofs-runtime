/**
 * Signals: facts in a factory's event log that say something went wrong and a person or a check
 * had to act. Pure functions over events (no store, no file system, no clock), read loosely by
 * type string and payload field, so a log with event types this module does not know is read,
 * not rejected. Definitions: docs/improve.md, "Signals".
 *
 * How a refused request is grouped — the command class, the tool name, inside or outside the
 * workspace — lives in `model/commands.ts`, so the Metrics page of the control room groups them
 * by the same rule from the same code (decision 190). They are re-exported here because
 * `src/improve` is where the report reads them.
 */
import { commandClass, scrubPaths, toolLocation } from "../model/commands.js";

export { commandClass, scrubPaths, toolLocation };
export { cut, reasonClass } from "./excerpts.js";
export { extractSignals } from "./extract.js";

/** The fields of an event the signals read. `OfsEvent` fits it. */
export interface SignalEvent {
  id: string;
  seq: number;
  time: string;
  taskId: string;
  type: string;
  stage?: string;
  worker?: string;
  adapter?: string;
  model?: string;
  payload?: unknown;
}

/** The kinds of the runtime's own signals. None has a slash. */
export type LogSignalKind =
  /** `edge.chosen` with `kickback: true`: a person or a delegate sent the work back. */
  | "kickback"
  /** `task.retried`: a person or a delegate retried a failed or cancelled task. */
  | "retried"
  /** `task.reopened`: a person or a delegate opened a finished task again. */
  | "reopened"
  /** `task.cancelled`: a person or a delegate cancelled a task. */
  | "cancelled"
  /** `check.ran` with `passed: false`. */
  | "check-failed"
  /** `output.rejected` (not the one that follows a failed check in the same attempt). */
  | "output-rejected"
  /** `edge.rejected`: the scope worker's edge answer was refused. */
  | "edge-rejected"
  /** `gate.rejected`: the scope worker's gate decision was refused. */
  | "gate-rejected"
  /**
   * A stage entered again. Keyed by the transition that sent the work back (an `edge.chosen` to a
   * stage first visited no later than the stage it leaves); the forward re-entries that follow
   * are the same loop and no signal. A `visit.counted` above 1 with no edge before it (a retry
   * resumed there, say) is a signal of its own, keyed by the stage.
   */
  | "rework"
  /** `visit.limit`: entering again would exceed `maxVisits`. */
  | "visit-limit"
  /** `permission.decided` with `decision: denied`. */
  | "permission-denied"
  /** `task.failed`. */
  | "task-failed"
  /** `error`: the driver or workspace provider threw. */
  | "error"
  /** `score.recorded` with `passed: false` from a validated scorer with `x-improve: true`. */
  | "judge-failed";

/**
 * A signal of the log, or one a plugin gave (`plugin-signals.ts`): `<plugin id>/<its kind>`, which
 * no kind of the log can equal.
 */
export type SignalKind = LogSignalKind | `${string}/${string}`;

/** Event types the signals read (a reader may fetch only these). */
export const SIGNAL_EVENT_TYPES: readonly string[] = [
  "stage.started",
  "gate.answered",
  "output.accepted",
  "edge.chosen",
  "task.retried",
  "task.reopened",
  "task.cancelled",
  "check.ran",
  "output.rejected",
  "edge.rejected",
  "gate.rejected",
  "visit.counted",
  "visit.limit",
  "permission.decided",
  "task.failed",
  "error",
  "score.recorded",
];

export interface Signal {
  kind: SignalKind;
  taskId: string;
  /** The event the signal is. For a plugin's, an id that stands for the plugin and its own id. */
  eventId: string;
  /** Its place in the log. For a plugin's, its place in time among the plugins' signals. */
  seq: number;
  time: string;
  stage?: string;
  worker?: string;
  /**
   * What the signal is about, normalised for grouping: a check name, a command class, a reason
   * class, a failed step, a scorer slug, the stage a kickback went back to.
   */
  detail?: string;
  /**
   * Text from the log (a gate answer, a note, a reason, a check's output tail), for the person's
   * report and the proposing task's request only. It is never written to the repository.
   */
  excerpt?: string;
  /**
   * What a denied tool call or command was aimed at, as the log has it (the tool call's title, or
   * the command line). May hold paths of this machine: it is never part of a pattern's key, id or
   * label; the proposing agent sees it. For a plugin's signal, where its evidence is.
   */
  target?: string;
  /** The id of the plugin that gave the signal: `excerpt` and `target` are its words. */
  plugin?: string;
  /**
   * Other events behind the signal: the `gate.answered` before a kickback; for a kickback or a
   * loop, the `edge.chosen` and the sending stage's `output.accepted`.
   */
  related?: string[];
}

/** What a score was made with. */
interface ScoreSource {
  slug: string;
  rubricDigest?: string | undefined;
  adapter?: string | undefined;
  model?: string | undefined;
}

export interface SignalOptions {
  /** Slugs of the scorers that declare `x-improve: true`. Scores of other scorers are ignored. */
  improveScorers: ReadonlySet<string>;
  /**
   * Whether a score may count: its scorer is validated now, for the rubric and the model the score
   * was made with. Without it, one that was recorded as validated counts.
   */
  trusts?: (score: ScoreSource) => boolean;
  /**
   * The workspace folder of a task (`$OFS_HOME/factories/<id>/workspaces/<task>`), each spelling
   * of it (as written and with symlinks resolved), to say whether a denied tool call was aimed
   * inside it. Without it, a path is inside when it has the segment `/workspaces/<task>/`.
   */
  workspaceOf?: (taskId: string) => readonly string[];
  /**
   * `false` for a reader that shows no text of the signals: they are found and grouped the same, and
   * have no `excerpt`. In a long log those of thousands of signals are tens of megabytes.
   */
  excerpts?: boolean;
}
