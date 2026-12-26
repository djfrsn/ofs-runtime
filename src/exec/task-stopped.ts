/**
 * The task was stopped (`ofs stop <task>`) while a run worked on it: its step ends uncommitted. The
 * reason a run's abort signal carries then. A module of its own, because the driver reads it too: it
 * keeps the conversation of a turn that ended so.
 */
export class TaskStoppedError extends Error {
  constructor(taskId: string) {
    super(`task ${taskId} was stopped`);
  }
}
