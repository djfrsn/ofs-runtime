/**
 * Payloads of the events of complaints: what slowed an agent down, as its result says it, and what a
 * person decided about a group of them (`docs/complaints.md`, `docs/events.md`).
 */
import type { Actor } from "../actor.js";

/** What slowed an agent down, in its own words. */
export interface Complaint {
  /** What happened. */
  what: string;
  /** How to see it again. */
  how: string;
  /** What it cost: minutes, turns or runs, in words. */
  cost: string;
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
}
