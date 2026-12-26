/**
 * Payloads of the events of complaints: what slowed an agent down, as its result says it, and what a
 * person decided about a group of them (`docs/complaints.md`, `docs/events.md`).
 */
import type { TextRef, Usage } from "../event-payloads.js";
import type { Actor } from "../actor.js";

/** What slowed an agent down, in its own words. */
export interface Complaint {
  /** What happened. */
  what: string;
  /** How to see it again. */
  how: string;
  /** What it cost: minutes, turns or runs, in words. */
  cost: string;
  /** Which kind of the list it is (`src/exec/complaint-kinds.json`); absent for "something else". */
  kind?: string;
}

/** How much a problem slows the work. */
export type ComplaintWeight = "high" | "medium" | "low";

/** What a small model said of one problem: a group there was, or a new one with its title. */
export interface SortedGroup {
  group: string;
  title?: string;
  weight: ComplaintWeight;
  /** Why it slows the work that much, in one line. */
  reason: string;
  /** The ids of the complaints it put there. */
  complaints: string[];
}

/** One turn of the model that sorts, with its cost: no `turn.completed` is written for it. */
interface SortTurn {
  prompt: TextRef;
  reply: TextRef;
  durationMs: number;
  usage?: Usage;
}

export interface ComplaintPayloadMap {
  "complaint.reported": Complaint & { visit: number };
  /** In the log of the task whose complaint was the group's newest. */
  "complaint.dismissed": {
    group: string;
    reason?: string;
    by: string;
    channel: string;
    interactive?: boolean;
    actor?: Actor;
  };
  /** In the log of the task that was started to fix the group. */
  "complaint.fix_started": {
    group: string;
    by: string;
    channel: string;
    interactive?: boolean;
    actor?: Actor;
  };
  /** A person took one complaint out of a group, into one of its own. In the log of its task. */
  "complaint.taken_out": {
    /** The id of its `complaint.reported`. */
    complaint: string;
    from: string;
    group: string;
    by: string;
    channel: string;
    interactive?: boolean;
    actor?: Actor;
  };
  /**
   * A small model is about to be asked to sort. This event and the next two are in the log of the task
   * of the newest complaint it is given. Without one of the two after it, the runner was stopped.
   */
  "complaint.sort_started": {
    /** The ids of the complaints it is given. */
    complaints: string[];
    /** How many more wait for the next sorting. */
    left: number;
  };
  "complaint.sorted": SortTurn & { groups: SortedGroup[] };
  /** Nothing was sorted: the model could not be used, or its answer did not fit. */
  "complaint.sort_failed": Partial<SortTurn> & { reason: string };
}
