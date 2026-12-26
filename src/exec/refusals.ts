/**
 * The requests of a task's agents that the permission policy refused, by the reason it gave
 * (`permission.decided`, docs/events.md): what `ofs show` lists, and the line of `ofs log`. A log
 * written before the reason was recorded says so in its place.
 */
import { reasonAlone } from "../model/commands.js";
import type { OfsEvent, PayloadMap } from "./events.js";
import type { Store } from "./store.js";

type Decided = PayloadMap["permission.decided"];

/** The refused requests with one reason. */
interface RefusedForReason {
  /** Absent for requests refused before the reason was recorded. */
  reason?: string;
  count: number;
  /** The last of them: its command line, or the title of the tool call. */
  last: string;
}

/** The refused requests of a task, the most frequent reason first. */
export interface TaskRefusals {
  count: number;
  reasons: RefusedForReason[];
}

const requestOf = (p: Decided) => p.command ?? p.tool;

/** The refused requests in a task's log; undefined when there are none. */
export function taskRefusals(
  store: Store,
  taskId: string,
): TaskRefusals | undefined {
  const reasons = new Map<string | undefined, RefusedForReason>();
  let count = 0;
  for (const { payload } of store.eventsOf(taskId, ["permission.decided"])) {
    if (payload.decision !== "denied") continue;
    count += 1;
    // Without the target and the folder: they differ between refusals for one reason.
    const reason = payload.reason && reasonAlone(payload.reason);
    const group = reasons.get(reason) ?? { count: 0, last: "" };
    if (reason !== undefined) group.reason = reason;
    group.count += 1;
    group.last = requestOf(payload);
    reasons.set(reason, group);
  }
  if (count === 0) return undefined;
  return {
    count,
    reasons: [...reasons.values()].toSorted((a, b) => b.count - a.count),
  };
}

const LONGEST_REQUEST = 120;

/** A request on one line of a terminal, without control characters, cut where it is long. */
function oneLine(request: string): string {
  const line = request.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
  return line.length > LONGEST_REQUEST
    ? `${line.slice(0, LONGEST_REQUEST)}…`
    : line;
}

/** The lines of `ofs show`; empty for a task without a refused request. */
export function refusalsText(refusals: TaskRefusals | undefined): string {
  if (refusals === undefined) return "";
  const lines = refusals.reasons.map(
    ({ reason, count, last }) =>
      `    ${count}× ${reason ?? "reason not recorded"}; last: ${oneLine(last)}\n`,
  );
  return `  refused requests: ${refusals.count}\n${lines.join("")}`;
}

/** The line of `ofs log`; undefined for every other event. */
export function describePermissionEvent(e: OfsEvent): string | undefined {
  if (e.type !== "permission.decided") return undefined;
  const { decision, reason, toolKind } = e.payload;
  // In front of the request, which may be long.
  const why =
    decision === "denied" && reason !== undefined ? ` (${reason})` : "";
  return `permission ${decision}${why}: ${toolKind} ${requestOf(e.payload)}`;
}
