/**
 * The groups of a factory's complaints, made from its event log alone (docs/complaints.md): which
 * complaints are about the same thing, what a person decided about a group, and the task that was
 * started to fix it. Pure functions.
 */
import { createHash } from "node:crypto";
import type { Actor } from "../exec/actor.js";
import type { EventOf } from "../exec/events.js";
import { aboutKey, aboutOf, type About } from "./about.js";

/** The events the groups are made from. */
export const COMPLAINT_EVENTS = [
  "complaint.reported",
  "complaint.dismissed",
  "complaint.fix_started",
] as const;

export type ComplaintEvent = EventOf<(typeof COMPLAINT_EVENTS)[number]>;

/** A group id as `ofs complaints` prints it. */
export const GROUP_ID = /^c-[0-9a-f]{8}$/;

/** A person put the group away. */
export interface Dismissal {
  at: string;
  by: string;
  reason?: string;
}

/** The complaints about one thing, oldest first (never empty), and what was decided about them. */
export interface EventGroup {
  id: string;
  about: About;
  reports: EventOf<"complaint.reported">[];
  /** The newest dismissal; with `away`, no complaint came in after it. */
  dismissed?: Dismissal;
  away: boolean;
  /** The tasks that were started to fix it, oldest first. */
  fixes: { taskId: string; at: string }[];
}

const groupId = (about: About): string =>
  `c-${createHash("sha256").update(aboutKey(about)).digest("hex").slice(0, 8)}`;

const nameOf = (by: string, actor: Actor | undefined): string =>
  actor?.name ?? by;

/** The groups of `events` (a factory's `COMPLAINT_EVENTS` in log order), in the order they began. */
export function groupComplaints(
  events: readonly ComplaintEvent[],
): EventGroup[] {
  const groups = new Map<string, EventGroup>();
  for (const event of events) {
    if (event.type === "complaint.reported") {
      const about = aboutOf(event.payload);
      const id = groupId(about);
      const group = groups.get(id) ?? {
        id,
        about,
        reports: [],
        away: false,
        fixes: [],
      };
      group.reports.push(event);
      group.away = false;
      groups.set(id, group);
      continue;
    }
    const group = groups.get(event.payload.group);
    if (group === undefined) continue;
    if (event.type === "complaint.fix_started") {
      group.fixes.push({ taskId: event.taskId, at: event.time });
      continue;
    }
    const { by, actor, reason } = event.payload;
    group.away = true;
    group.dismissed = { at: event.time, by: nameOf(by, actor) };
    if (reason !== undefined) group.dismissed.reason = reason;
  }
  return [...groups.values()];
}
