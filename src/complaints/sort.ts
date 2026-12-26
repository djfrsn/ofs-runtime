/**
 * When a factory's complaints are sorted, which of them and into which groups
 * (docs/complaints.md, "Sorting"). Pure functions: `src/runtime/sort-complaints.ts` asks the model.
 */
import type { EventOf } from "../exec/events.js";
import type { SortedGroup } from "../exec/events/complaint.js";
import {
  groupComplaints,
  groupIdOf,
  kindsFit,
  type ComplaintEvent,
  titleOf,
  type EventGroup,
  type Report,
} from "./groups.js";
import { givenKind } from "../exec/complaint-kinds.js";
import type { SortAnswer, SortWork } from "./sort-prompt.js";

/** A factory's complaints are sorted at most once in this time. */
const EVERY_MS = 60 * 60 * 1000;
/** The most complaints one turn is given, the oldest first; the others wait for the next. */
const MOST_COMPLAINTS = 100;
/** The most groups it is shown: those with the newest complaints. */
const MOST_GROUPS = 200;

const lastSeq = ({ reports }: EventGroup) => reports.at(-1)?.seq ?? 0;

const kindOf = ({ payload }: Report) => givenKind(payload.kind);

/** Whether a model or a person has decided about the group: it stays, whatever comes in. */
const kept = ({ reports, unsorted }: EventGroup) =>
  reports.length > unsorted.size;

type SortStart = EventOf<"complaint.sort_started">;
type SortEnd = EventOf<"complaint.sorted" | "complaint.sort_failed">;

interface LastSorting {
  started: SortStart | undefined;
  ended: SortEnd | undefined;
}

/** The last time a model was asked, and what came of it; no end: it runs, or its runner was stopped. */
export function lastSorting(events: readonly ComplaintEvent[]): LastSorting {
  const started = events.findLast((e) => e.type === "complaint.sort_started");
  const ended = events.findLast(
    (e) => e.type === "complaint.sorted" || e.type === "complaint.sort_failed",
  );
  return {
    started,
    ended: (ended?.seq ?? 0) > (started?.seq ?? 0) ? ended : undefined,
  };
}

/**
 * When the model may be asked again; undefined when nothing new came in since it was asked. What a
 * stopped runner or a full turn left is still to be sorted. What the model failed on waits for the
 * next complaint, so that one it cannot sort is not asked about for ever.
 */
function dueAt(
  events: readonly ComplaintEvent[],
  newest: number,
): number | undefined {
  const { started, ended } = lastSorting(events);
  if (started === undefined) return 0;
  const over =
    ended?.type === "complaint.sort_failed" ||
    (ended !== undefined && started.payload.left === 0);
  return over && newest < started.seq
    ? undefined
    : Date.parse(started.time) + EVERY_MS;
}

/** What there is to sort; undefined when nothing new came in. */
export function sortWork(
  events: readonly ComplaintEvent[],
): SortWork | undefined {
  const groups = groupComplaints(events);
  const waiting = groups
    .flatMap(({ reports, unsorted }) =>
      reports.filter(({ id }) => unsorted.has(id)),
    )
    .toSorted((a, b) => a.seq - b.seq);
  const there = groups.filter(kept);
  const unweighed = there.filter(
    ({ away, weight }) => !away && weight === undefined,
  );
  if (waiting.length + unweighed.length === 0) return undefined;
  const newest = Math.max(
    waiting.at(-1)?.seq ?? 0,
    ...unweighed.map((group) => lastSeq(group)),
  );
  const at = dueAt(events, newest);
  if (at === undefined) return undefined;
  const complaints = waiting.slice(0, MOST_COMPLAINTS);
  return {
    at,
    complaints: complaints.toSorted((a, b) =>
      (kindOf(a) ?? "").localeCompare(kindOf(b) ?? ""),
    ),
    left: waiting.length - complaints.length,
    groups: there
      .toSorted((a, b) => lastSeq(b) - lastSeq(a))
      .slice(0, MOST_GROUPS),
  };
}

/** The complaints of one problem, apart by the kind their agents gave; those without one go with the first. */
function byKind(
  reports: readonly Report[],
  into: string | undefined,
): Map<string | undefined, Report[]> {
  const main = into ?? reports.map(kindOf).find((kind) => kind !== undefined);
  const parts = new Map<string | undefined, Report[]>();
  for (const report of reports) {
    const kind = kindOf(report) ?? main;
    parts.set(kind, [...(parts.get(kind) ?? []), report]);
  }
  return parts;
}

/**
 * The model's answer as the event holds it, read against the groups as they are now: a complaint a
 * person has decided about since is left where it is. A new problem keeps the id its first complaint
 * is listed under where it can, so an id a person has just read still names it.
 */
export function placeAnswer(
  answer: SortAnswer,
  work: SortWork,
  events: readonly ComplaintEvent[],
): SortedGroup[] {
  const groups = groupComplaints(events);
  const used = new Set<string>();
  const holding = (report: Report) =>
    groups.find(({ unsorted }) => unsorted.has(report.id));
  const newId = (first: Report, kind: string | undefined): string => {
    const now = holding(first);
    const free =
      now !== undefined &&
      !kept(now) &&
      !used.has(now.id) &&
      kindsFit(now.kind, kind);
    return free ? now.id : groupIdOf(`sorted ${first.id}`);
  };
  return answer.flatMap(({ group: id, title, slows, reason, complaints }) => {
    const into = groups.find((group) => group.id === id);
    const reports = complaints
      .flatMap((n) => work.complaints[n - 1] ?? [])
      .filter((report) => holding(report) !== undefined);
    const out: SortedGroup[] = [];
    const say = { weight: slows, reason };
    const parts = byKind(reports, into?.kind);
    if (into !== undefined) {
      const main = into.kind ?? [...parts.keys()].find(Boolean);
      const joined = parts.get(main) ?? [];
      parts.delete(main);
      out.push({
        group: into.id,
        ...say,
        complaints: joined.map((report) => report.id),
      });
    }
    const name = title ?? (into && titleOf(into));
    for (const [kind, [first, ...rest]] of parts) {
      if (first === undefined || name === undefined) continue;
      const group = newId(first, kind);
      used.add(group);
      const ids = [first, ...rest].map((report) => report.id);
      out.push({ group, title: name, ...say, complaints: ids });
    }
    return out;
  });
}

/** The events of the sortings that ended, for their cost. */
export const endedSortings = (events: readonly ComplaintEvent[]): SortEnd[] =>
  events.filter(
    (e): e is SortEnd =>
      e.type === "complaint.sorted" || e.type === "complaint.sort_failed",
  );
