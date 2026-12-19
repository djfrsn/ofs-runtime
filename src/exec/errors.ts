/** Another live runner holds the task's lease. */
export class TaskBusyError extends Error {
  readonly taskId: string;
  constructor(taskId: string) {
    super(`task ${taskId} is being run by another runner`);
    this.taskId = taskId;
  }
}

/** This runner lost the task's lease (it went stale and another runner took over). */
export class LeaseLostError extends Error {
  readonly taskId: string;
  constructor(taskId: string) {
    super(`lost the lease of task ${taskId} to another runner`);
    this.taskId = taskId;
  }
}

export class UnknownTaskError extends Error {
  readonly taskId: string;
  constructor(taskId: string) {
    super(`no task ${taskId} in this factory`);
    this.taskId = taskId;
  }
}

/**
 * Thrown by test doubles (the scripted fake agent, step hooks) to mimic the process dying.
 * The executor does nothing on the way out: no event, no status change, and it does not
 * release its lease, exactly as if the process had been killed.
 */
export class SimulatedCrash extends Error {
  readonly simulatedCrash = true;
  constructor(message = "simulated crash") {
    super(message);
  }
}

export function isSimulatedCrash(error: unknown): boolean {
  return (
    error instanceof SimulatedCrash ||
    (typeof error === "object" && error !== null && "simulatedCrash" in error)
  );
}
