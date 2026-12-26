/**
 * When the queue stops by itself (docs/queue.md, "When starting does not help"): tasks it starts that
 * fail one after the other soon after their start say that something is broken which the next one
 * would meet too.
 */
import { attendedHolds } from "../exec/attended.js";
import type { EventType } from "../exec/events.js";
import type { Store, TaskRecord } from "../exec/store.js";

/** So many in a row stop the queue. */
const IN_A_ROW = 2;
/** What failed later than this after its start had begun to work. */
const SOON_MINUTES = 10;
const SOON_MS = SOON_MINUTES * 60_000;
/** The longest part of a reason that is repeated. */
const MOST = 200;

/**
 * What the log has when work begins. A run writes `runner.started` with its first step, which for a
 * turn or a command is when that ends, and for an error just before it.
 */
const BEGINS = ["turn.started", "command.started", "runner.started"] as const;

/** `failed`: it failed or could not go on, soon after its start, and why. `open`: it says nothing, or nothing yet. */
type Outcome = { is: "works" } | { is: "open" } | { is: "failed"; why: string };

/**
 * The first error since its work last went on, with a step or a turn of its agent: its run is tried
 * again and again. None while a turn, a command or a run that began after the last error is under
 * way: whether it gets past the error is not known yet.
 */
function standingError(store: Store, { id }: TaskRecord) {
  const last = (...types: EventType[]) =>
    Math.max(...types.map((type) => store.lastSeqOf(id, type)));
  if (last(...BEGINS) > last("error")) return undefined;
  const went = last("step.committed", "turn.completed");
  return store.eventsOf(id, ["error"]).find(({ seq }) => seq > went);
}

function outcomeOf(store: Store, task: TaskRecord): Outcome {
  const { id, status, createdAt, resolved, failureReason = "" } = task;
  if (status === "cancelled") return { is: "open" };
  if (
    resolved !== undefined ||
    status === "completed" ||
    status === "waiting_gate"
  )
    return { is: "works" };
  const isSoon = (time: string) => Date.parse(time) - createdAt <= SOON_MS;
  if (status === "failed") {
    const end = store.eventsOf(id, ["task.failed"]).at(-1);
    return end === undefined || isSoon(end.time)
      ? { is: "failed", why: failureReason }
      : { is: "works" };
  }
  // No agent may do it (`attended.ts`): it waits for an edit of the machine's config.
  const [held] = attendedHolds(store, id);
  if (held !== undefined && isSoon(held.since))
    return { is: "failed", why: held.message };
  const error = standingError(store, task);
  if (error !== undefined && isSoon(error.time))
    return { is: "failed", why: error.payload.message };
  return store.now() - createdAt > SOON_MS ? { is: "works" } : { is: "open" };
}

const inShort = (text: string): string => {
  const [line = ""] = text.trim().split("\n");
  return line.length > MOST ? `${line.slice(0, MOST - 1)}…` : line;
};

/**
 * Why the queue should stop, when the last tasks it started since `since` (clock ms) failed soon
 * after their start. One that runs and has not shown yet whether it works is passed over.
 */
export function whyStop(store: Store, since: number): string | undefined {
  const failed: string[] = [];
  for (const task of store.listTasks({ since }).toReversed()) {
    const { id, ticket } = task;
    if (ticket === undefined) continue;
    if (store.lastSeqOf(id, "queue.started") === 0) continue;
    const outcome = outcomeOf(store, task);
    if (outcome.is === "works") return undefined;
    if (outcome.is === "open") continue;
    failed.unshift(`${ticket} as ${id} (${inShort(outcome.why)})`);
    if (failed.length === IN_A_ROW)
      return `the last ${IN_A_ROW} tasks it started failed or could not go on within ${SOON_MINUTES} minutes of their start: ${failed.join(" and ")}. Look at them, then run ofs queue resume`;
  }
  return undefined;
}
