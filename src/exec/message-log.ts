/**
 * A person's messages to a running task, read back from its log (docs/execution.md, "A person's
 * message to a running task"). Nothing caches them: a message waits as long as no
 * `message.delivered` names it, and that event is committed with the turn that carried it.
 *
 * Nothing here writes a message: `message-send.ts` does, and only a person's command and that of a
 * delegate given it reach that.
 */
import type { TurnKind } from "../model/types.js";
import { noteActor, type Actor } from "./actor.js";
import { doneByText } from "./answerer.js";
import type { EventOf, NewEvent, OfsEvent } from "./events.js";
import type { MessageWay } from "./events/message.js";
import { quote } from "./finally-log.js";
import type { Store } from "./store.js";

/** The ids of the messages these events say were delivered. */
function deliveredIn(events: readonly (OfsEvent | NewEvent)[]): string[] {
  return events.flatMap((e) =>
    e.type === "message.delivered" ? e.payload.messages : [],
  );
}

/**
 * The messages to a worker that no completed turn carried yet, oldest first. `uncommitted` are
 * events of the running step, which the log does not hold yet.
 */
export function pendingMessages(
  store: Store,
  taskId: string,
  worker: string,
  uncommitted: readonly NewEvent[] = [],
): EventOf<"message.sent">[] {
  const sent = store
    .eventsOf(taskId, ["message.sent"])
    .filter((e) => e.payload.to === worker);
  if (sent.length === 0) return [];
  const delivered = new Set([
    ...deliveredIn(store.eventsOf(taskId, ["message.delivered"])),
    ...deliveredIn(uncommitted),
  ]);
  return sent.filter((e) => !delivered.has(e.id));
}

/** A person's message in a thread. */
interface ThreadMessage {
  kind: "message";
  /** The id of its `message.sent`. */
  id: string;
  at: string;
  /** The conversation that got it, or the one it was sent to while it waits. */
  sessionKey: string;
  to: string;
  text: string;
  /** The way the sender chose; absent when they chose none. */
  way?: MessageWay;
  by: string;
  channel: string;
  interactive?: boolean;
  actor?: Actor;
  /** The delegate that wrote it, when `by` is `delegate`, and the person it acted for. */
  delegate?: string;
  for?: string;
  /**
   * When it was delivered: the moment the agent took it into a running turn (`duringTurn`), else
   * when the turn whose prompt carried it was committed. Absent while no such turn was committed.
   */
  deliveredAt?: string;
  /** It reached the agent while a turn was running, not in a prompt. */
  duringTurn?: true;
  /**
   * It waits, and the task gives its worker no turn any more (`message-ahead.ts`): it is read only
   * when the task is opened again. Only `messageThread` there says it, and of no task that ended.
   */
  noTurnAhead?: true;
}

/** A completed turn in a thread. */
interface ThreadTurn {
  kind: "turn";
  at: string;
  sessionKey: string;
  turn: TurnKind;
  stage?: string;
  visit?: number;
  attempt: number;
  /** The start of the agent's reply, on one line and quoted. */
  reply: string;
}

export type ThreadEntry = ThreadMessage | ThreadTurn;

/** How much of a reply a thread shows, in characters. */
const REPLY_MAX = 160;

function threadTurn(event: EventOf<"turn.completed">): ThreadTurn {
  const { kind, sessionKey, attempt, visit, reply } = event.payload;
  const out: ThreadTurn = {
    kind: "turn",
    at: event.time,
    sessionKey,
    turn: kind,
    attempt,
    reply: quote(reply.text ?? reply.excerpt?.head ?? "", REPLY_MAX),
  };
  if (event.stage !== undefined) out.stage = event.stage;
  if (visit !== undefined) out.visit = visit;
  return out;
}

function threadMessage(
  event: EventOf<"message.sent">,
  delivered: EventOf<"message.delivered"> | undefined,
): ThreadMessage {
  const { to, text, way, by, channel, interactive, actor } = event.payload;
  const out: ThreadMessage = {
    kind: "message",
    id: event.id,
    at: event.time,
    sessionKey: delivered?.payload.sessionKey ?? event.payload.sessionKey,
    to,
    text,
    by,
    channel,
  };
  if (way !== undefined) out.way = way;
  if (interactive !== undefined) out.interactive = interactive;
  noteActor(out, actor);
  const { delegate, for: person } = event.payload;
  if (delegate !== undefined) out.delegate = delegate;
  if (person !== undefined) out.for = person;
  if (delivered !== undefined) {
    const { duringTurnAt } = delivered.payload;
    out.deliveredAt = duringTurnAt ?? delivered.time;
    if (duringTurnAt !== undefined) out.duringTurn = true;
  }
  return out;
}

/**
 * The conversations a person wrote into: their messages and the turns of the same conversations,
 * in log order. Undefined for a task nobody wrote to.
 */
export function taskThread(
  store: Store,
  taskId: string,
): ThreadEntry[] | undefined {
  if (store.lastSeqOf(taskId, "message.sent") === 0) return undefined;
  const events = store.eventsOf(taskId, [
    "message.sent",
    "message.delivered",
    "turn.completed",
  ]);
  const delivered = new Map<string, EventOf<"message.delivered">>();
  for (const event of events)
    if (event.type === "message.delivered")
      for (const id of event.payload.messages) delivered.set(id, event);
  const entries = events.flatMap((event): ThreadEntry[] => {
    if (event.type === "message.sent")
      return [threadMessage(event, delivered.get(event.id))];
    return event.type === "turn.completed" ? [threadTurn(event)] : [];
  });
  const written = new Set(
    entries.filter((e) => e.kind === "message").map((e) => e.sessionKey),
  );
  return entries.filter((e) => written.has(e.sessionKey));
}

/** A message's line in the text log, without its times; undefined for every other event. */
export function describeMessageEvent(e: OfsEvent): string | undefined {
  if (e.type === "message.sent") {
    const held =
      e.payload.way === "after-turn" ? ", held until its turn ends" : "";
    return `message to ${e.payload.to} from ${doneByText(e.payload)} via ${e.payload.channel}${held}: ${quote(e.payload.text)}`;
  }
  if (e.type !== "message.delivered") return undefined;
  const n = e.payload.messages.length;
  const during = e.payload.duringTurnAt;
  return `${n} message${n === 1 ? "" : "s"} delivered to ${e.payload.sessionKey.replace(`${e.taskId}:`, "")}${during === undefined ? "" : " during the turn"}`;
}
