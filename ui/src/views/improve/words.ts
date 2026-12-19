/**
 * The Improve view's words and addresses, as pure functions: the time stamp, what the report left
 * out, the summary line, and the links to the task list and a task's timeline. The words are
 * those of the current page (`src/ui/web/views/improve.ts`, `src/ui/web/format.ts`).
 */
import type {
  ImproveProposalRowView,
  ImproveResponse,
} from "../../../../src/ui/web/api-types.ts";
import { plural } from "../../format.ts";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Local date and time, to the second: "2026-03-02 09:15:04". A time that cannot be read is shown as given. */
export function stamp(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const date = `${at.getFullYear()}-${pad2(at.getMonth() + 1)}-${pad2(at.getDate())}`;
  return `${date} ${pad2(at.getHours())}:${pad2(at.getMinutes())}:${pad2(at.getSeconds())}`;
}

/** What was left out of the report, in words; null when nothing was. */
export function leftOut(excluded: ImproveResponse["excluded"]): string | null {
  const parts = [
    excluded.used > 0
      ? `${plural(excluded.used, "signal")} used by a merged or dismissed proposal`
      : "",
    excluded.beforeSince > 0
      ? `${plural(excluded.beforeSince, "signal")} outside the time window`
      : "",
    excluded.otherTasks > 0
      ? `${plural(excluded.otherTasks, "signal")} of other tasks`
      : "",
  ].filter((part) => part !== "");
  return parts.length > 0 ? `Left out: ${parts.join(", ")}.` : null;
}

/** "8 signals counted · 3 candidates · 3 proposals". */
export function countsLine(data: ImproveResponse): string {
  const candidates = data.patterns.filter((p) => p.candidate).length;
  return [
    `${plural(data.signals, "signal")} counted`,
    plural(candidates, "candidate"),
    plural(data.proposals.length, "proposal"),
  ].join(" · ");
}

/** The task list filtered to exactly the tasks behind a pattern (as the Numbers view links). */
export function tasksLink(ids: readonly string[]): string {
  return `#/tasks?${new URLSearchParams({ ids: ids.join(",") }).toString()}`;
}

/** One event in its task's timeline: `#/task/<task>/e-<event>`, each id encoded. */
export function eventLink(taskId: string, eventId: string): string {
  return `#/task/${encodeURIComponent(taskId)}/e-${encodeURIComponent(eventId)}`;
}

/** The words for a proposal's state. */
export const STATE_WORDS = {
  open: "open",
  merged: "merged",
  dismissed: "dismissed",
  refused: "refused",
} satisfies { readonly [S in ImproveProposalRowView["state"]]: string };

/** What each state means, in the badge's tooltip. */
export const STATE_MEANING = {
  open: "a person has not merged or dismissed it yet",
  merged: "its commit is in the repository's current branch",
  dismissed: "a person dismissed it; its signals are not counted again",
  refused:
    "the runtime refused every turn because it would loosen a control; nothing was kept",
} satisfies { readonly [S in ImproveProposalRowView["state"]]: string };
