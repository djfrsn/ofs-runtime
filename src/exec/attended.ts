/**
 * Agents for attended work only, and the tasks nobody attends (docs/execution.md, "An agent for
 * attended work only"): which tasks those are, by their log; what the log says when such an agent
 * is passed over; and the hold of a task that has no other agent for its next turn.
 */
import type { EffectiveWorker } from "../model/types.js";
import type { Actor } from "./actor.js";
import { APPROVAL_BY, DELEGATE_BY } from "./answerer.js";
import { LeaseLostError } from "./errors.js";
import {
  newEvent,
  type EventContext,
  type NewEvent,
  type OfsEvent,
  type PayloadMap,
  type TaskTrigger,
} from "./events.js";
import type { TaskHold } from "./hold-types.js";
import { rootRunId } from "./ids.js";
import { type Store, TERMINAL_STATUSES } from "./store.js";

type PassedOver = PayloadMap["agent.passed_over"];

/** An agent as the event names it. */
type AgentRef = PassedOver["passed"][number];

/** What the machine's roles say of a worker whose first agent may not do a task's work. */
export type Passing = Omit<PassedOver, "reason">;

/** Which agents may work on a task nobody attends. */
export interface AttendedRule {
  mayRun: (harness: string) => boolean;
  /** What a person adds to the config so that the worker's turns can run. */
  advice: (workerId: string, agent: AgentRef) => string;
}

/** Whether a person, or an agent session of theirs, asked for the task when it was created. */
function askedFor({
  trigger,
  actor,
}: {
  trigger?: TaskTrigger;
  actor?: Actor;
}): boolean {
  // A log from before the actor was recorded: only an automation is known to be no person.
  if (actor === undefined)
    return trigger === undefined || trigger.by === "asked";
  return actor.kind !== "runtime" && actor.ofTask !== true;
}

const taskCreated = (store: Store, taskId: string) => {
  const [created] = store.eventsOf(taskId, ["task.created"]);
  return created?.type === "task.created" ? created.payload : undefined;
};

/** Whether a person gave the answer; in a log from before the actor was recorded only `by` says it. */
const byPerson = ({ by, actor }: PayloadMap["gate.answered"]): boolean =>
  actor === undefined
    ? by !== APPROVAL_BY && by !== DELEGATE_BY
    : by !== APPROVAL_BY && actor.kind === "person" && actor.ofTask !== true;

/**
 * Whether nobody attends the task: an automation or another task started it, and no person has
 * answered a gate of it since. A delegate's answer does not count, and none a command of a task
 * gives: each can be given with nobody there.
 */
export function isUnattended(store: Store, taskId: string): boolean {
  const created = taskCreated(store, taskId);
  if (created === undefined || askedFor(created)) return false;
  return !store
    .eventsOf(taskId, ["gate.answered"])
    .some((e) => e.type === "gate.answered" && byPerson(e.payload));
}

/** Why the agents are passed over: what they are for, and who started the task. */
function whyPassed(
  store: Store,
  taskId: string,
  passed: readonly AgentRef[],
): string {
  const { trigger, actor } = taskCreated(store, taskId) ?? {};
  const other = actor?.ofTask === true ? "another task" : "the runtime";
  const starter =
    trigger === undefined ? other : `automation ${trigger.automation}`;
  const names = [...new Set(passed.map(({ harness }) => harness))];
  return `${names.join(" and ")} may only work where a person asked for the work, and ${starter} started this task`;
}

/** The event that says who was passed over, why, and who does the work instead. */
export function passedOverEvent(
  store: Store,
  taskId: string,
  passing: Passing,
  context: EventContext,
): NewEvent {
  const reason = whyPassed(store, taskId, passing.passed);
  return newEvent("agent.passed_over", { ...passing, reason }, context);
}

/** The same before a turn of the worker; none when the log's last one of that worker says it. */
export function passedOverNews(
  store: Store,
  taskId: string,
  passing: Passing,
  context: EventContext,
): NewEvent[] {
  const last = store
    .eventsOf(taskId, ["agent.passed_over"])
    .findLast(({ worker }) => worker === context.worker);
  const said =
    last?.type === "agent.passed_over" ? last.payload.takes : undefined;
  const { takes } = passing;
  if (said?.harness === takes?.harness && said?.model === takes?.model)
    return [];
  return [passedOverEvent(store, taskId, passing, context)];
}

/** No agent that may do the work is named for the next turn of a worker: the task waits. */
export class NoAgentError extends Error {
  readonly worker: string;
  readonly passing: Passing;
  readonly advice: string;

  constructor(worker: string, passing: Passing, advice: string) {
    const names = passing.passed.map(({ harness }) => harness).join(", ");
    super(
      `${names} may only work where a person asked for the work, and nobody attends this task`,
    );
    this.name = "NoAgentError";
    this.worker = worker;
    this.passing = passing;
    this.advice = advice;
  }
}

/** Throws when the worker's agent may not do the work of the task the rule is of. */
export function assertMayRun(
  rule: AttendedRule | undefined,
  { id, harness }: Pick<EffectiveWorker, "id" | "harness">,
  passing?: Passing,
): void {
  if (rule === undefined || rule.mayRun(harness.type)) return;
  const agent = { harness: harness.type, model: harness.model };
  throw new NoAgentError(
    id,
    passing ?? { passed: [agent] },
    rule.advice(id, agent),
  );
}

/** The standing hold: the log's last word on it, with no step and no turn begun since. */
export function attendedHolds(store: Store, taskId: string): TaskHold[] {
  const last = store.eventsOf(taskId, ["agent.passed_over"]).at(-1);
  if (last?.type !== "agent.passed_over" || last.payload.takes !== undefined)
    return [];
  const since = Math.max(
    store.lastSeqOf(taskId, "step.committed"),
    store.lastSeqOf(taskId, "turn.started"),
  );
  return last.seq < since
    ? []
    : [{ kind: "no-agent", message: last.payload.reason, since: last.time }];
}

/**
 * Records that the task waits for an agent. Nothing else about it changes, so its next run asks
 * for the same turn again; a run that finds the same is not recorded again.
 */
export function recordHeld(
  store: Store,
  { taskId, owner }: { taskId: string; owner: string },
  { worker, passing, advice }: NoAgentError,
  stage: string | undefined,
): void {
  store.transaction(() => {
    if (store.leaseOwner(taskId)?.owner !== owner)
      throw new LeaseLostError(taskId);
    const status = store.getTask(taskId)?.status;
    if (status === undefined || TERMINAL_STATUSES.includes(status)) return;
    const why = whyPassed(store, taskId, passing.passed);
    const reason = `task ${taskId} waits, because no agent is named that may do the next turn of worker ${worker}: ${why}. ${advice}`;
    if (attendedHolds(store, taskId)[0]?.message === reason) return;
    const context: EventContext = { runId: rootRunId(taskId), worker };
    if (stage !== undefined) context.stage = stage;
    // Without `takes`, whatever the roles say by now: this turn has no agent.
    const payload: PassedOver = { passed: passing.passed, reason };
    if (passing.role !== undefined) payload.role = passing.role;
    store.append(taskId, [newEvent("agent.passed_over", payload)], context);
  });
}

const named = ({ harness, model }: AgentRef): string =>
  model === "" ? harness : `${harness} (${model})`;

/** The line of `ofs log` for agents that were passed over. */
export function describePassedOver(e: OfsEvent): string | undefined {
  if (e.type !== "agent.passed_over") return undefined;
  const { passed, takes, reason } = e.payload;
  const worker = `worker ${e.worker ?? "?"}`;
  const runs =
    takes === undefined
      ? `no agent for ${worker}`
      : `${worker} runs on ${named(takes)}`;
  return `${runs}, passed over ${passed.map(named).join(", ")}: ${reason}`;
}
