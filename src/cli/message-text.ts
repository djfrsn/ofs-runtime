/** What the command line says of a message nobody will read, and what its sender can do. */
import type { TaskStatus } from "../exec/store.js";

const reopening = (worker: string, taskId: string): string =>
  `open it again at a stage of ${worker}: ofs reopen ${taskId} --reason "<why>" --from <stage>`;

/** Of a task that goes on without another turn of `worker`. */
export const noTurnText = (worker: string, taskId: string): string =>
  `the task has no further turn for ${worker}. Write to another worker with --to <worker>, or, once the task has ended, ${reopening(worker, taskId)}`;

/** Of a task that ended before `worker` read it. */
export const endedText = (
  status: TaskStatus,
  worker: string,
  taskId: string,
): string =>
  status === "cancelled"
    ? `the task is cancelled. It goes on where it stood with: ofs retry ${taskId}`
    : `the task is ${status}. To have it read, ${reopening(worker, taskId)}`;
