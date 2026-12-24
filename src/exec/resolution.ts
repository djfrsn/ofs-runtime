/**
 * What a task's log says about a person having finished it **by hand**: `ofs resolve`
 * (decision 335).
 *
 * A task that stopped at its visit limit, whose work a person then finished and merged
 * themselves, has no way to say so: the only choices were `ofs retry`, which runs paid work
 * again, and a task that stays failed for ever. `task.resolved` is that record. It changes
 * nothing about the task: the status stays `failed` or `cancelled`, the failure stays in the log,
 * and nothing earlier is rewritten.
 *
 * **Which resolution stands** is the last `task.resolved` of the task, unless a `task.retried`
 * came after it. A retry gives the task a step to run again, so the end that was resolved is no
 * longer the task's end, and the resolution of that end no longer applies — the next failure is a
 * failure of its own. Resolving again appends another event and the last one is what every reader
 * shows.
 *
 * That rule is written twice, as every part of a task's state is: `rebuildTaskState`
 * (`rebuild.ts`) derives it from the events alone, and `projectEvent` (`projection.ts`) writes it
 * into `tasks.resolved`, the row every reader reads. `ofs verify` compares the two, so a
 * `resolved` value in the row that no event of the log leads to is a difference
 * (`task-resolved`).
 */
import { noteActor, type Actor } from "./actor.js";
import { doneByText } from "./answerer.js";
import type { OfsEvent, TaskResolvedPayload } from "./events.js";

/** A resolution as every reader carries it (`ofs show --json`, the MCP record, the API). */
export interface TaskResolution {
  /** Full commit id of the work, when the person named one. */
  commit?: string;
  /** The repository the commit was found in, as the task's log names it. */
  repo?: string;
  note: string;
  by: string;
  /** The delegate that resolved it, when `by` is `delegate`, and the person it acted for. */
  delegate?: string;
  for?: string;
  /** Time of the `task.resolved` event. */
  at: string;
  /** Who resolved it, as the event records them; absent in a log from before that. */
  actor?: Actor;
}

/**
 * The events that set or end a resolution: what `projection.ts` writes into `tasks.resolved`,
 * what `rebuildTaskState` derives from the log alone, and what `ofs verify` compares.
 */
export const RESOLVED_EVENTS: ReadonlySet<string> = new Set([
  "task.resolved",
  "task.retried",
]);

/** The resolution one `task.resolved` event records. */
export function resolutionOf(
  event: Extract<OfsEvent, { type: "task.resolved" }>,
): TaskResolution {
  const out: TaskResolution = {
    note: event.payload.note,
    by: event.payload.by,
    at: event.time,
  };
  if (event.payload.commit !== undefined) out.commit = event.payload.commit;
  if (event.payload.repo !== undefined) out.repo = event.payload.repo;
  const { delegate, for: person } = event.payload;
  if (delegate !== undefined) out.delegate = delegate;
  if (person !== undefined) out.for = person;
  noteActor(out, event.payload.actor);
  return out;
}

/**
 * The line `ofs log` prints for a `task.resolved` event. `note` is the note as that reader
 * quotes and shortens it, so this module needs nothing of the renderer.
 */
export function resolvedLogText(
  payload: TaskResolvedPayload,
  note: string,
): string {
  const where =
    payload.commit === undefined
      ? ""
      : ` (commit ${payload.commit.slice(0, 12)}${payload.repo === undefined ? "" : ` in ${payload.repo}`})`;
  return `task resolved by ${doneByText(payload)} via ${payload.channel}${where}: ${note}`;
}
