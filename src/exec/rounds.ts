/**
 * The rounds of a task (docs/execution.md, "Rounds"): the first begins when it is created, and
 * each `task.reopened` begins the next. Everything here is read from the task's log.
 *
 * A round that follows a landing works on a new branch. What the log says of the spent one is then
 * no part of its work, and `workLog` leaves it out, so that a reader of a branch, a delivery or a
 * review need not know of rounds.
 */
import type { EventOf, EventType, OfsEvent } from "./events.js";
import type { Store } from "./store.js";
import { sumTurnCosts, type TurnCostTotals } from "./turn-cost.js";

type Reopened = EventOf<"task.reopened">;

/** What the log says of the task itself, whatever branch it works on. */
const OF_THE_TASK: ReadonlySet<EventType> = new Set([
  "task.created",
  "task.renamed",
  "task.reopened",
  "task.from_proposal",
  "branch.making",
  "branch.chosen",
  "criteria.proposed",
  "document.attached",
  "message.sent",
  "message.delivered",
  "gate.opened",
  "gate.answered",
  "gate.reopened",
] satisfies EventType[]);

/** The events that say what is on a branch, whichever stage they are of. */
const OF_A_BRANCH = /^(workspace|deliver|setup)\./;

/** What a stage planned of the evidence, which is of no branch. */
const OF_A_PLAN = /^proof\.plan\./;

/** The stages whose outputs a new round leaves out: all that run again but those that lead to it. */
export const withoutOutputs = ({
  again,
  stands = [],
}: Pick<Reopened["payload"], "again" | "stands">): string[] =>
  again.filter((stage) => !stands.includes(stage));

/** `task.created` as if the task had begun on the branch of a later round. */
function onBranch(
  created: EventOf<"task.created">,
  { branch, target }: Pick<Reopened["payload"], "branch" | "target">,
): EventOf<"task.created"> {
  const {
    onto: _onto,
    startAt: _startAt,
    startBranch: _startBranch,
    ...rest
  } = created.payload;
  return {
    ...created,
    payload: {
      ...rest,
      ...(branch !== undefined && { branch }),
      ...(target !== undefined && { targetBranch: target }),
    },
  };
}

/**
 * The events that say something of the work on the branch the task is on now. For a task that never
 * went on to a new branch these are all of them. After a landing: what is of the task itself, what
 * is of a stage that did not run again, the evidence planned by one that leads to where the round
 * began, and everything since.
 */
export function workLog(events: readonly OfsEvent[]): readonly OfsEvent[] {
  const at = events.findLastIndex(
    (e) => e.type === "task.reopened" && e.payload.branch !== undefined,
  );
  const opened = events[at];
  if (opened?.type !== "task.reopened") return events;
  const { payload } = opened;
  const stays = (e: OfsEvent): boolean =>
    !OF_A_BRANCH.test(e.type) &&
    (OF_THE_TASK.has(e.type) ||
      (e.stage !== undefined &&
        (!payload.again.includes(e.stage) ||
          (OF_A_PLAN.test(e.type) &&
            payload.stands?.includes(e.stage) === true))));
  return [
    ...events
      .slice(0, at)
      .filter(stays)
      .map((e) => (e.type === "task.created" ? onBranch(e, payload) : e)),
    ...events.slice(at),
  ];
}

/** `workLog` of a task, of all its events or of those of `types`. */
export function workEvents(store: Store, taskId: string): readonly OfsEvent[];
export function workEvents<T extends EventType>(
  store: Store,
  taskId: string,
  types: readonly T[],
): Array<EventOf<T>>;
export function workEvents(
  store: Store,
  taskId: string,
  types?: readonly EventType[],
): readonly OfsEvent[] {
  if (types === undefined) return workLog(store.events(taskId));
  const read = store.eventsOf(taskId, [...types, "task.reopened"]);
  return workLog(read).filter((e) => types.includes(e.type));
}

/** The events of the round the task is in: from the `task.reopened` that began it. */
export function roundEvents(events: readonly OfsEvent[]): readonly OfsEvent[] {
  const at = events.findLastIndex((e) => e.type === "task.reopened");
  return at < 0 ? events : events.slice(at);
}

/** The event that began the round the task is in; undefined in its first. */
export const lastReopened = (
  store: Store,
  taskId: string,
): Reopened | undefined => store.eventsOf(taskId, ["task.reopened"]).at(-1);

/** One round of a task, as its readers carry it. */
export interface TaskRound {
  round: number;
  startedAt: string;
  /** Why it began, and the stage it began at; absent for the first. */
  reason?: string;
  check?: { name: string; url?: string };
  from?: string;
  /** The new branch it works on, after a landing. */
  branch?: string;
  /** The pull request it delivered last. */
  pullRequest?: { number: number; url: string };
  /** How it ended, and when; absent while it goes on. */
  end?: "completed" | "failed" | "cancelled";
  endedAt?: string;
  endReason?: string;
  /** From its start to its end, or to now. */
  durationMs: number;
  cost: TurnCostTotals;
}

/** The event types `taskRounds` reads. */
const ROUNDS_LOG_TYPES = [
  "task.created",
  "task.reopened",
  "task.retried",
  "task.completed",
  "task.failed",
  "task.cancelled",
  "deliver.pull_request",
  "turn.completed",
] as const satisfies readonly EventType[];

type RoundsEvent = EventOf<(typeof ROUNDS_LOG_TYPES)[number]>;

/** Why and how a round began that is not the first. */
function openingOf(
  begun: RoundsEvent,
): Pick<TaskRound, "reason" | "from" | "check" | "branch"> {
  if (begun.type !== "task.reopened") return {};
  const { reason, check, from, branch } = begun.payload;
  return {
    reason,
    from,
    ...(check !== undefined && { check }),
    ...(branch !== undefined && { branch }),
  };
}

/** The end a round is at after `last`, its last event of the task itself; none while it goes on. */
function endOf(
  last: RoundsEvent | undefined,
): Pick<TaskRound, "end" | "endedAt" | "endReason"> {
  switch (last?.type) {
    case "task.completed":
      return { end: "completed", endedAt: last.time };
    case "task.failed":
    case "task.cancelled":
      return {
        end: last.type === "task.failed" ? "failed" : "cancelled",
        endedAt: last.time,
        endReason: last.payload.reason,
      };
    default:
      return {};
  }
}

/** What one round was, from its events; `events` begins with the one that began it. */
function roundOf(
  events: readonly RoundsEvent[],
  number: number,
  now: number,
): TaskRound | undefined {
  const [begun] = events;
  if (begun === undefined) return undefined;
  const end = endOf(events.findLast(({ type }) => type.startsWith("task.")));
  const until = end.endedAt === undefined ? now : Date.parse(end.endedAt);
  const pull = events.findLast((e) => e.type === "deliver.pull_request");
  return {
    round: number,
    startedAt: begun.time,
    ...openingOf(begun),
    ...(pull !== undefined && {
      pullRequest: { number: pull.payload.number, url: pull.payload.url },
    }),
    ...end,
    durationMs: Math.max(0, until - Date.parse(begun.time)),
    cost: sumTurnCosts(
      events.flatMap((e) =>
        e.type === "turn.completed" ? [e.payload.usage] : [],
      ),
    ),
  };
}

/** The rounds of a task, the first one first; none for a task that was never opened again. */
export function taskRounds(
  store: Store,
  taskId: string,
  now: number,
): TaskRound[] {
  if (lastReopened(store, taskId) === undefined) return [];
  const rounds: RoundsEvent[][] = [[]];
  for (const event of store.eventsOf(taskId, ROUNDS_LOG_TYPES)) {
    if (event.type === "task.reopened") rounds.push([]);
    rounds.at(-1)?.push(event);
  }
  return rounds.flatMap((events, i) => roundOf(events, i + 1, now) ?? []);
}
