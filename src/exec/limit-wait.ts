/**
 * A task that waits because its agent has reached a usage limit (docs/execution.md, "An agent at
 * its usage limit"): which limit it waits for, how long still, and what it says meanwhile. The
 * task's log says that it waits (`turn.limited`), the row all tasks share says until when.
 */
import type { LimitWait } from "./agent-limits.js";
import type { OfsEvent, PayloadMap } from "./events.js";
import type { Store, TaskRecord } from "./store.js";
import { isSmallTurn } from "./title-log.js";

type Limited = PayloadMap["turn.limited"];

/** What the task's last `turn.limited` recorded, while the task waits for that and not for a command. */
export function limitWaitOf(
  store: Store,
  task: TaskRecord,
): Limited | undefined {
  if (task.status !== "waiting_retry") return undefined;
  const last = store
    .eventsOf(task.id, ["turn.limited", "command.retry_scheduled"])
    .at(-1);
  return last?.type === "turn.limited" ? last.payload : undefined;
}

/** An agent whose limit a task waits for. */
type Awaited = Pick<Limited, "harness" | "agent" | "what">;
/** One agent, or several of which any will do. */
type AwaitedAgents = Awaited & Pick<Limited, "others">;

/** The agents of which the first that takes turns again ends the wait: the turn's own first. */
export const awaited = (limited: AwaitedAgents): readonly Awaited[] => [
  limited,
  ...(limited.others ?? []),
];

interface NextAgent {
  agent: Awaited;
  /** The limit it is at; absent when it takes turns. */
  standing?: LimitWait;
}

/** The agent among them that is free, or else due first. */
function nextOf(store: Store, limited: AwaitedAgents): NextAgent {
  let next: Required<NextAgent> | undefined;
  for (const agent of awaited(limited)) {
    const standing = store.agentLimits.standing(agent.agent);
    if (standing === undefined) return { agent };
    if (next === undefined || standing.dueAt < next.standing.dueAt)
      next = { agent, standing };
  }
  return next ?? { agent: limited };
}

/**
 * Clock ms at which a waiting task goes on: the due time of its command stage, or of the limit its
 * agent is at. Undefined when nothing is left to wait for.
 */
export function goesOnAt(store: Store, task: TaskRecord): number | undefined {
  if (task.status !== "waiting_retry") return undefined;
  const limited = limitWaitOf(store, task);
  if (limited === undefined) return task.retryDueAt;
  return nextOf(store, limited).standing?.dueAt;
}

/** While the time has come and another task is trying: how soon to look again. */
const LOOK_AGAIN_MS = 1000;

/** Milliseconds until a waiting task may go on, or undefined when it may. */
export function waitLeft(store: Store, task: TaskRecord): number | undefined {
  const due = goesOnAt(store, task);
  if (due === undefined) return undefined;
  const left = due - store.now();
  if (left > 0) return left;
  const limited = limitWaitOf(store, task);
  if (limited === undefined) return undefined;
  return awaited(limited).every(
    ({ agent }) => store.agentLimits.look(agent, task.id) === "wait",
  )
    ? LOOK_AGAIN_MS
    : undefined;
}

/**
 * The tasks a runner starts of those that could go on: of the ones that wait for one agent that is
 * still at its limit, only the first, because the others would only find that one trying.
 */
export function oneTryEach<
  Ready extends { readonly store: Store; readonly task: TaskRecord },
>(ready: readonly Ready[]): readonly Ready[] {
  const tried = new Set<string>();
  return ready.filter(({ store, task }) => {
    const limited = limitWaitOf(store, task);
    if (limited === undefined || !nextOf(store, limited).standing) return true;
    // A review waits for several: it is the try of the first that no other task is started for.
    const { agentLimits } = store;
    const due = awaited(limited).find(
      ({ agent }) =>
        !tried.has(agent) && agentLimits.look(agent, task.id) !== "wait",
    );
    if (due === undefined) return false;
    tried.add(due.agent);
    return true;
  });
}

/** `Thu, Dec 24, 11:00 PST`: a time as the clock of this machine shows it. */
export const localTime = (ms: number): string =>
  new Date(ms).toLocaleString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  });

/** The one line of a task that waits for a limit: which agent's, which one, and until when. */
export function limitWords(store: Store, limited: AwaitedAgents): string {
  const { agent, standing } = nextOf(store, limited);
  const { harness } = agent;
  if (standing === undefined)
    return `${harness} takes turns again after its ${agent.what}; goes on as soon as a runner starts it`;
  const all = limited.others
    ? "every reviewer is at its usage limit, and the first to be free is next: "
    : "";
  const reached = `${all}${harness} has reached its ${standing.what}`;
  if (standing.dueAt <= store.now())
    return standing.trying
      ? `${reached}; one task is trying whether it is over`
      : `${reached}; it is time to try again, which one task does as soon as a runner starts it`;
  if (standing.resetsAt !== undefined)
    return `${reached} until ${localTime(standing.resetsAt)}; goes on by itself then`;
  return `${reached}, and until when is not known; one task tries again at ${localTime(standing.dueAt)}`;
}

/** The line of `ofs log` for a turn that was refused, or not asked, because of a limit. Its time is the agent's: another reviewer may take the turn over meanwhile. */
export function describeLimitedEvent(e: OfsEvent): string | undefined {
  if (e.type !== "turn.limited") return undefined;
  const { kind, harness, what, refused, dueAt } = e.payload;
  return `turn ${kind} ${refused ? "refused" : "not asked"}: ${harness} has reached its ${what}; ${harness} is tried again at ${dueAt}`;
}

/**
 * Whether a person had the task tried again (`ofs retry`, `ofs reopen`) after the limit was met at `since`, and it
 * has asked no agent yet: its next turn then asks at once. A retry from before the limit was about
 * something else. A turn of the small model is none of the task's own.
 */
export function askedForByPerson(
  store: Store,
  taskId: string,
  since: number,
): boolean {
  const last = store
    .eventsOf(taskId, [
      "task.retried",
      "task.reopened",
      "turn.limited",
      "turn.completed",
    ])
    .findLast(
      (e) => e.type !== "turn.completed" || !isSmallTurn(e.payload.kind),
    );
  return (
    (last?.type === "task.retried" || last?.type === "task.reopened") &&
    Date.parse(last.time) > since
  );
}
