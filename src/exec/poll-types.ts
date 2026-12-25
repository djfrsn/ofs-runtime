/**
 * One poll of a poll trigger as the factory's poll log keeps it (docs/execution.md, "Poll
 * triggers"). The log is a table of the state store next to the event log; `src/exec/store.ts`
 * writes and reads it. An automation without a poll that started its task, or could not, has a
 * record there too (`ran: "task"`): the log is what an automation did, whatever fired it.
 */
import type { Actor } from "./actor.js";

/** A task a poll started, with the key of the item it came from. */
interface PollStarted {
  key: string;
  taskId: string;
}

/** An item the factory refused, with why. */
interface PollRefused {
  key: string;
  reason: string;
}

/** An item another runtime holds the claim of: no task was started for it here. */
export interface PollSkipped {
  key: string;
  /** Who holds the claim, as the source names them. */
  by: string;
  /** Since when, as the source gives it. */
  since?: string;
}

/** The claims a poll looked after (docs/execution.md, "Work sources and the claim"). */
export interface PollClaims {
  /** Tasks that have not ended, whose claim was made again so its lease runs on. */
  renewed: string[];
  /** Tasks whose end was written back to the source, with the end reported. */
  ended: Array<{ key: string; taskId: string; status: string }>;
  /** Tasks whose claim another runtime holds now: each was cancelled here. */
  lost: Array<{ key: string; taskId: string; by: string }>;
  /** Claims that could not be renewed or ended at this poll, with why; tried again at the next. */
  problems: Array<{ key: string; reason: string }>;
}

export interface PollRecord {
  /** The automation's name: its directory under `automations/`. */
  automation: string;
  /** When the poll started, ISO 8601, on the runtime's clock. */
  at: string;
  /**
   * The automation has no poll: it was to start its one task, with its text as the request.
   * `exitCode` is null and nothing is counted then. Absent in the record of a poll.
   */
  ran?: "task";
  /** Who asked for it (`ofs triggers run`, **Run now**); absent when its schedule was due. */
  asked?: Actor;
  /** `failed`: a non-zero exit, a timeout, or a line that is not a valid item; nothing started. */
  result: "ok" | "failed";
  /** Why a failed poll failed. */
  reason?: string;
  /** The command's exit code; null when it was stopped (a timeout) or did not start, or there is none. */
  exitCode: number | null;
  /** How many valid items the command listed; for a failed poll, those before the first bad line. */
  items: number;
  /** How many of them no task of this automation had started before. */
  new: number;
  started: PollStarted[];
  /** New items over `maxItems` or `maxOpen`: not started, not seen, started by a later poll. */
  held: string[];
  /**
   * Of a poll that watches the log and held an item: from when the signals of each held group
   * were counted, ISO 8601, by the group's id. The next poll counts those from no later, so what
   * waits does not grow too old. A poll that failed keeps what the one before it said.
   */
  waiting?: Record<string, string>;
  /** Items the factory refused, each logged again only when its reason changes. */
  refused: PollRefused[];
  /**
   * New items a claim was asked for and another runtime holds: not started, not seen, asked for
   * again at the next poll. Absent in the record of a trigger without a claim.
   */
  skipped?: PollSkipped[];
  /**
   * What the poll did for the claims of this runtime's own tasks, before it listed: absent when
   * the trigger has no claim or no claimed task needed anything.
   */
  claims?: PollClaims;
  /** The tail of the command's output: of a failed poll, and of one that listed nothing and said why. */
  output?: string;
}

/**
 * How long the poll log keeps a poll's record: a record is removed once it is older than `days`
 * and is not one of the last `polls` of its automation.
 */
export interface PollKeep {
  days: number;
  polls: number;
}

/** How long every factory's poll log keeps one (docs/execution.md, "Poll triggers"). */
export const POLL_KEEP: Readonly<PollKeep> = { days: 30, polls: 50 };

/** The last polls of one automation, newest first, and how many it has in all (`Store.recentPolls`). */
export interface RecentPolls {
  polls: PollRecord[];
  total: number;
}

/** How many of one automation's newest kept polls failed in a row (`Store.failedInRow`). */
export interface FailedInRow {
  polls: number;
  /** Every kept poll failed: older polls may have been removed, so the run is at least `polls`. */
  everyKept: boolean;
}

/** How many polls of an automation the log keeps from some time on, and how many of them failed. */
export interface PollCounts {
  polls: number;
  failed: number;
}
