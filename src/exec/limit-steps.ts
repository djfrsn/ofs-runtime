/**
 * The two steps of a task whose agent is at its usage limit (docs/execution.md, "An agent at its
 * usage limit"): it begins to wait, and it goes on. Its position is the same throughout, so the
 * turn that waited is asked as it would have been, and no attempt is counted.
 */
import {
  newEvent,
  type EventContext,
  type NewEvent,
  type PayloadMap,
} from "./events.js";
import type { AgentLimitError } from "./limited-driver.js";
import { awaited, limitWaitOf } from "./limit-wait.js";
import type { Store, TaskRecord } from "./store.js";

const iso = (ms: number) => new Date(ms).toISOString();

/** What the step that begins a wait commits, beside the position it leaves as it is. */
interface WaitBegun {
  step: string;
  status: "waiting_retry";
  events: NewEvent[];
}

/**
 * The step that ends in the wait. `context` is of the scope; the turn's own worker goes over it.
 * `others` are the agents of a review's other reviewers, which can end it too.
 */
export function beginWait(
  { turn, wait, refusal }: AgentLimitError,
  context: EventContext,
  others: PayloadMap["turn.limited"]["others"] = [],
): WaitBegun {
  const { harness, id } = turn.worker;
  const payload: PayloadMap["turn.limited"] = {
    kind: turn.kind,
    sessionKey: turn.sessionKey,
    harness: harness.type,
    agent: wait.agent,
    what: wait.what,
    dueAt: iso(wait.dueAt),
    refused: refusal !== undefined,
  };
  if (wait.resetsAt !== undefined) payload.resetsAt = iso(wait.resetsAt);
  if (refusal !== undefined) payload.message = refusal.message;
  if (others.length > 0) payload.others = others;
  const about = {
    ...context,
    worker: id,
    adapter: harness.type,
    model: harness.model,
  };
  return {
    step: "turn.limited",
    status: "waiting_retry",
    events: [newEvent("turn.limited", payload, about)],
  };
}

/**
 * Whether a task may take its next step: `on` when it waits for no limit, `over` when it did and
 * may try now, `wait` when it still does. Of the tasks that wait for one agent, one gets `over`
 * until its turn is taken (`AgentLimits.take`). A review waits for the first of its reviewers'.
 */
export function limitStep(
  store: Store,
  task: TaskRecord,
): "on" | "over" | "wait" {
  const limited = limitWaitOf(store, task);
  if (limited === undefined) return "on";
  const { agentLimits } = store;
  if (agentLimits.take(limited.agent, task.id) !== "wait") return "over";
  // Another reviewer's agent is only looked at: the turn that is given to it takes the try.
  const [, ...others] = awaited(limited);
  return others.some(({ agent }) => agentLimits.look(agent, task.id) !== "wait")
    ? "over"
    : "wait";
}
