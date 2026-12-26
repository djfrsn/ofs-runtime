/**
 * Starting a task for a problem that a landed task caused (`ofs run --caused-by`, `ofs qa --fix`
 * and the same two in the control room). The new task says what caused it, and the causing task
 * gets one returned check that names the new one: both are written in the transaction that
 * creates the task, so there is never one without the other.
 */
import { taskLabels } from "../deliver/state.js";
import type { Actor } from "../exec/actor.js";
import type { IntervenedBy } from "../exec/events.js";
import type { TaskCause } from "../exec/events/task.js";
import { everLanded } from "../exec/landed.js";
import { writeQa } from "../exec/qa-write.js";
import type { QaAsk } from "../exec/qa-ask.js";
import {
  TERMINAL_STATUSES,
  type Store,
  type TaskRecord,
} from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import { commandActor } from "./actor.js";
import { checkedTask, howToRecord } from "./landed-task.js";
import type { NewTask } from "./new-task.js";
import { LookupError } from "./records.js";
import type { Runtime } from "./runtime.js";

/** What a new task was caused by, as whoever starts it says. */
export interface CausedBy {
  /** The causing task: its id, its ticket key, or the commit or pull request it landed. */
  task: string;
  /** The check that found the problem; without it, one that says the new task's title. */
  check?: { ask: QaAsk; who: IntervenedBy };
}

/** The cause as the new task records it, and how the causing task is told. */
export interface Cause {
  record: TaskCause;
  /** Writes the check; to be called in the transaction that created the task. */
  tell(taskId: string): void;
}

/** A person, an agent or the runtime as an intervention names them. */
const madeByActor = (actor: Actor): IntervenedBy => ({
  by: actor.kind === "person" ? "human" : actor.kind,
  channel: actor.via,
  actor,
});

/** Throws unless the task ended and its change landed. */
export function assertCause(store: Store, task: TaskRecord): void {
  if (!TERMINAL_STATUSES.includes(task.status))
    throw new LookupError(
      `task ${task.id} has not finished (it is ${task.status}), so it cannot be the cause of another task`,
    );
  if (everLanded(store, task) === undefined)
    throw new LookupError(
      `task ${task.id} landed nothing as far as its log says, so it cannot be the cause of another; ${howToRecord(task.id)}`,
    );
}

/**
 * The cause of a task that starts in `entry`, or a refusal that says why it cannot be one;
 * undefined for a task that names none.
 */
export function causeOf(
  runtime: Runtime,
  entry: RegisteredFactory,
  { causedBy, actor }: Pick<NewTask, "causedBy" | "actor">,
): Cause | undefined {
  if (causedBy === undefined) return undefined;
  const { task: named, check } = causedBy;
  const found = checkedTask(runtime, named, entry);
  const { store, task } = found;
  // One transaction writes both logs, and a transaction is within one factory's store.
  if (found.entry.id !== entry.id)
    throw new LookupError(
      `task ${task.id} is of factory ${found.entry.name}, and the new task starts in ${entry.name}: a task is caused by one of its own factory. Start it with --factory ${found.entry.name}`,
    );
  assertCause(store, task);
  const commit = everLanded(store, task)?.commits[0];
  const record: TaskCause = { task: task.id };
  if (commit !== undefined) record.commit = commit;
  return {
    record,
    tell(taskId) {
      const { ask, who } = check ?? {
        ask: titleAsk(store, taskId, commit),
        who: madeByActor(actor ?? commandActor(runtime)),
      };
      writeQa(store, task.id, ask, { who, fix: taskId });
    },
  };
}

/** The check of a problem a person only described: the title of the task that is to mend it. */
function titleAsk(
  store: Store,
  taskId: string,
  commit: string | undefined,
): QaAsk {
  const { name } = taskLabels(store.eventsOf(taskId, ["task.created"]));
  const request = store.getTask(taskId)?.request.trim() ?? "";
  const [line = ""] = request.split("\n");
  const ask: QaAsk = {
    result: "returned",
    findings: [{ what: name ?? (line === "" ? `task ${taskId}` : line) }],
  };
  if (commit !== undefined) ask.commit = commit;
  return ask;
}
