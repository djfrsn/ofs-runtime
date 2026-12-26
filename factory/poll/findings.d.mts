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

/** What `read` finds in the log of a task, or what is known of it already. */
export type Found = <T>(
  task: { id: string; updatedAt: string },
  read: () => T,
) => T;

/** The next batch as an item, or why there is none. */
export function batchOf(
  tasks: readonly Task[],
  logOf: (id: string) => readonly Event[],
  at: { now: number; since: number; found?: Found },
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
