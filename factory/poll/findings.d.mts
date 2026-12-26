/** An event of a task's log, as far as this reads it. */
interface Event {
  type: string;
  time: string;
  stage?: string;
  payload: { outputs?: Record<string, unknown> };
}

interface Task {
  id: string;
  status: string;
  updatedAt: string;
  trigger?: { automation: string; key: string };
}

/** What a completed task leaves: when it ended, and its small findings as lines of a list. */
export function leftBy(log: readonly Event[]): {
  at: string | undefined;
  lines: string[];
};

/** The next batch as an item, or why there is none. */
export function batchOf(
  tasks: readonly Task[],
  logOf: (id: string) => readonly Event[],
  at: { now: number; since: number },
): {
  why?: string;
  item?: {
    key: string;
    ticket: string;
    title: string;
    request: string;
    criteria: string[];
  };
};
