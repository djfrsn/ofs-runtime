/**
 * Writing the record of what was done to a task from outside the factory (`ofs take`,
 * `ofs note`). One event each, and nothing about the task changes. Reading them back is
 * `intervened.ts`.
 */
import { UnknownTaskError } from "./errors.js";
import {
  INTERVENTION_KINDS,
  newEvent,
  type IntervenedBy,
  type InterventionKind,
  type TakenWork,
  type TaskIntervenedPayload,
} from "./events.js";
import { rootRunId } from "./ids.js";
import type { Intervention } from "./intervened.js";
import { InterventionError } from "./interventions.js";
import { TERMINAL_STATUSES, type Store } from "./store.js";

/** What `ofs note` may record: a take needs the commit and the branch `ofs take` asks for. */
type NoteKind = Exclude<InterventionKind, "take">;

/** The kind `ofs note --kind` names, or the usage error that names the kinds there are. */
export function noteKind(named: string): NoteKind {
  const kind = INTERVENTION_KINDS.find((one) => one === named);
  if (kind === undefined)
    throw new InterventionError(
      `${JSON.stringify(named)} is no kind of intervention; the kinds are ${INTERVENTION_KINDS.join(", ")}`,
    );
  if (kind === "take")
    throw new InterventionError(
      "a take names a commit and a branch: record it with ofs take <task> --branch <name>",
    );
  return kind;
}

/**
 * Throws while a worker runs the task: a runner holds it, and it neither waits at a gate nor has
 * ended. A task whose runner died is held by nobody once its lease has run out.
 */
export function assertTakeable(store: Store, taskId: string): void {
  const task = store.getTask(taskId);
  if (!task) throw new UnknownTaskError(taskId);
  if (task.status === "waiting_gate" || TERMINAL_STATUSES.includes(task.status))
    return;
  const lease = store.leaseOwner(taskId);
  if (lease === undefined || lease.expiresAt <= store.now()) return;
  throw new InterventionError(
    `task ${taskId} is being run by a worker, which can still change its work: record the take when the task waits at a gate or has ended (or say what you did now with ofs note ${taskId} "<text>")`,
  );
}

function append(
  store: Store,
  taskId: string,
  payload: TaskIntervenedPayload,
): Intervention {
  const [event] = store.append(taskId, [newEvent("task.intervened", payload)], {
    runId: rootRunId(taskId),
  });
  if (event === undefined) throw new Error("the intervention was not logged");
  return { ...payload, at: event.time };
}

/** Records that the task's work was taken to a branch; a `text` without words is left out. */
export function writeTake(
  store: Store,
  taskId: string,
  { text, ...work }: TakenWork & { text?: string },
  who: IntervenedBy,
): Intervention {
  const payload: TaskIntervenedPayload = { kind: "take", ...work, ...who };
  if (text !== undefined && text.trim() !== "") payload.text = text;
  return store.transaction(() => {
    assertTakeable(store, taskId);
    return append(store, taskId, payload);
  });
}

/** Records anything else that was done, in words, for a task in any status. */
export function writeNote(
  store: Store,
  taskId: string,
  note: { kind: NoteKind; text: string },
  who: IntervenedBy,
): Intervention {
  if (note.text.trim() === "")
    throw new InterventionError(
      "a note needs words: say what was done and why",
    );
  return append(store, taskId, { ...note, ...who });
}
