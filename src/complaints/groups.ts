/**
 * The groups of a factory's complaints, made from its event log alone (docs/complaints.md): which
 * complaints are about the same thing, what a small model made of them, what a person decided about
 * a group, and the task that was started to fix it. Pure functions.
 */
import { createHash } from "node:crypto";
import type { Actor } from "../exec/actor.js";
import type { EventOf } from "../exec/events.js";
import type { ComplaintWeight } from "../exec/events/complaint.js";
import { aboutKey, aboutOf, type About } from "./about.js";
import { givenKind } from "../exec/complaint-kinds.js";

/** The events the groups are made from. */
export const COMPLAINT_EVENTS = [
  "complaint.reported",
  "complaint.dismissed",
  "complaint.fix_started",
  "complaint.taken_out",
  "complaint.sort_started",
  "complaint.sorted",
  "complaint.sort_failed",
] as const;

export type ComplaintEvent = EventOf<(typeof COMPLAINT_EVENTS)[number]>;
export type Report = EventOf<"complaint.reported">;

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
  /** The kind its agents gave; undefined for "something else". A group never holds two of them. */
  kind: string | undefined;
  /** What the model named it; undefined while no model has. */
  title?: string;
  /** How much it slows the work, and why, as the model last said. */
  weight?: ComplaintWeight;
  reason?: string;
  reports: Report[];
  /** The ids of its complaints that no model has placed and no person has decided about. */
  unsorted: ReadonlySet<string>;
  /** The newest dismissal; with `away`, no complaint came to the group after it. */
  dismissed?: Dismissal;
  away: boolean;
  /** The tasks that were started to fix it, oldest first. */
  fixes: { taskId: string; at: string }[];
}

/** One complaint, and where it is. */
interface Placed {
  event: Report;
  kind: string | undefined;
  group: Draft;
  /** A model placed it, or a person decided about its group: no later sorting moves it. */
  settled: boolean;
  /** It was in its group when a person dismissed that. */
  away: boolean;
}

interface Draft
  extends Pick<
    EventGroup,
    "id" | "title" | "weight" | "reason" | "dismissed" | "fixes"
  > {
  members: Set<Placed>;
}

export const groupIdOf = (text: string): string =>
  `c-${createHash("sha256").update(text).digest("hex").slice(0, 8)}`;

/** Whether complaints of the two kinds may be one group: one without a kind goes with any. */
export const kindsFit = (
  a: string | undefined,
  b: string | undefined,
): boolean => a === undefined || b === undefined || a === b;

const kindIn = (members: Iterable<Placed>): string | undefined =>
  [...members].find(({ kind }) => kind !== undefined)?.kind;

const inOrder = (members: Iterable<Placed>): Placed[] =>
  [...members].toSorted((a, b) => a.event.seq - b.event.seq);

/** Plays the events in log order. */
class Groups {
  private readonly groups = new Map<string, Draft>();
  private readonly placed = new Map<string, Placed>();
  /** The complaints about one thing, by `aboutKey`. */
  private readonly alike = new Map<string, Placed[]>();

  play(event: ComplaintEvent): void {
    switch (event.type) {
      case "complaint.reported":
        return this.report(event);
      case "complaint.dismissed":
        return this.dismiss(event);
      case "complaint.fix_started": {
        const group = this.groups.get(event.payload.group);
        group?.fixes.push({ taskId: event.taskId, at: event.time });
        for (const member of group?.members ?? []) member.settled = true;
        return;
      }
      case "complaint.taken_out": {
        const one = this.placed.get(event.payload.complaint);
        if (one === undefined) return;
        this.move(one, this.named(event.payload.group));
        one.settled = true;
        return;
      }
      case "complaint.sorted":
        return this.sorted(event);
      default:
        return;
    }
  }

  all(): EventGroup[] {
    return [...this.groups.values()]
      .filter(({ members }) => members.size > 0)
      .map(({ members, ...group }) => {
        const ordered = inOrder(members);
        const reports = ordered.map(({ event }) => event);
        const waiting = ordered.filter(({ settled }) => !settled);
        return {
          ...group,
          about: aboutOf(reports[0]?.payload ?? { what: "", how: "" }),
          kind: kindIn(ordered),
          reports,
          unsorted: new Set(waiting.map(({ event }) => event.id)),
          away: ordered.every(({ away }) => away),
        };
      });
  }

  private named(id: string): Draft {
    const group = this.groups.get(id) ?? { id, fixes: [], members: new Set() };
    this.groups.set(id, group);
    return group;
  }

  /** With the last complaint about the same thing, else in a group of its own; never with another kind. */
  private report(event: Report): void {
    const kind = givenKind(event.payload.kind);
    const key = aboutKey(aboutOf(event.payload));
    const alike = this.alike.get(key) ?? [];
    this.alike.set(key, alike);
    const fits = ({ members }: Draft) => kindsFit(kind, kindIn(members));
    const free = [key, `${key} ${kind ?? ""}`, event.id]
      .map(groupIdOf)
      .find((id) => {
        const taken = this.groups.get(id);
        return taken === undefined || fits(taken);
      });
    const group =
      alike.findLast((one) => fits(one.group))?.group ??
      this.named(free ?? groupIdOf(event.id));
    const one = { event, kind, group, settled: false, away: false };
    group.members.add(one);
    alike.push(one);
    this.placed.set(event.id, one);
  }

  private dismiss({ payload, time }: EventOf<"complaint.dismissed">): void {
    const group = this.groups.get(payload.group);
    if (group === undefined) return;
    group.dismissed = { at: time, by: nameOf(payload.by, payload.actor) };
    if (payload.reason !== undefined) group.dismissed.reason = payload.reason;
    for (const member of group.members) {
      member.settled = true;
      member.away = true;
    }
  }

  private sorted({ payload }: EventOf<"complaint.sorted">): void {
    for (const {
      group: id,
      title,
      weight,
      reason,
      complaints,
    } of payload.groups) {
      const group = this.named(id);
      if (title !== undefined) group.title = title;
      group.weight = weight;
      group.reason = reason;
      for (const complaint of complaints) {
        const one = this.placed.get(complaint);
        // What a person has decided about since the model was asked stays where it is.
        if (one === undefined || one.settled) continue;
        this.move(one, group);
        one.settled = true;
      }
    }
  }

  /** A complaint that comes to another group was not in it when that was dismissed: it brings it back. */
  private move(one: Placed, to: Draft): void {
    if (one.group === to) return;
    one.group.members.delete(one);
    if (one.group.members.size === 0) this.groups.delete(one.group.id);
    to.members.add(one);
    one.group = to;
    one.away = false;
  }
}

const nameOf = (by: string, actor: Actor | undefined): string =>
  actor?.name ?? by;

/** The groups of `events` (a factory's `COMPLAINT_EVENTS` in log order), in the order they began. */
export function groupComplaints(
  events: readonly ComplaintEvent[],
): EventGroup[] {
  const groups = new Groups();
  for (const event of events) groups.play(event);
  return groups.all();
}

/** In one line, what a group is about: the model's title, a name, or the first line of the newest report. */
export function titleOf({ title, about, reports }: EventGroup): string {
  if (title !== undefined) return title;
  if (about.kind !== "text") return about.name;
  const first = reports.at(-1)?.payload.what.split("\n")[0]?.trim() ?? "";
  return first.length > 100 ? `${first.slice(0, 99)}…` : first;
}
