/**
 * The messages sent to a task's workers (`GET /api/task/<id>/messages`): one a turn carried, or
 * that the task ended before, is a row at the time it was sent; one on its way, or that waits for a
 * worker with no turn ahead, stands under what happened. With them, whom one sent now would go to, or why the task takes none. A server that
 * has no such route is read as one that takes no message.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { standsStill } from "../../data/held-words.ts";
import type { Ask } from "../../data/reads.ts";
import type { MessageProps } from "../../kit/message.tsx";
import { followsWork } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";
import type { Entry } from "./entry.ts";
import type { Source } from "./rows.ts";
import { stageName, workerName } from "../../kit/stage-words.ts";
import { ago } from "./words.ts";

const Message = z.object({
  id: z.string(),
  to: z.string(),
  text: z.string(),
  sentAt: z.string(),
  from: z.string(),
  deliveredAt: z.string().optional(),
  duringTurn: z.literal(true).optional().catch(undefined),
  way: z.enum(["into-turn", "after-turn"]).optional().catch(undefined),
  /** The agent has it, in the turn that runs now. */
  inTurn: z.literal(true).optional().catch(undefined),
  /** The task gives its worker no turn any more. */
  noTurnAhead: z.literal(true).optional().catch(undefined),
});

const Worker = z.object({
  name: z.string(),
  stages: z.array(z.string()),
  adapter: z.string().optional(),
  model: z.string().optional(),
  state: z.enum(["working", "idle", "not-started"]),
  lastWorkedAt: z.string().optional(),
  takesMessageInTurn: z.boolean(),
});

const Messages = z.object({
  messages: z.array(Message.optional().catch(undefined)),
  reply: z.union([
    z.object({ to: z.string() }),
    z.object({ refused: z.string() }),
  ]),
  workers: z.array(Worker).catch([]),
});

type MessageData = z.infer<typeof Message>;
/** A worker of the task's blueprint, and what it is doing. */
type WorkerData = z.infer<typeof Worker>;

export interface MessagesData {
  readonly messages: readonly MessageData[];
  readonly reply: { readonly to: string } | { readonly refused: string };
  /** Everybody a message can go to; none where the server does not say. */
  readonly workers: readonly WorkerData[];
}

export const NO_MESSAGES: MessagesData = {
  messages: [],
  reply: {
    refused:
      "This control room's server does not say whether this task takes a message.",
  },
  workers: [],
};

/** The answer; a message this version cannot read is left out, and so is an answer it cannot. */
export function readMessages(answer: unknown): MessagesData {
  const read = Messages.safeParse(answer);
  if (!read.success) return NO_MESSAGES;
  const { messages, ...rest } = read.data;
  return { ...rest, messages: messages.filter((one) => one !== undefined) };
}

export const messagesPath = (id: string) =>
  `/api/task/${encodeURIComponent(id)}/messages`;

/** The messages of a task. Every event of the task makes this stale, and so does its running turn. */
export const messagesQuery = (ask: Ask, factory: string, id: string) =>
  queryOptions({
    queryKey: ["task", id, "messages"],
    queryFn: async () => {
      const reply = await ask(messagesPath(id));
      if (reply.status === 404) return NO_MESSAGES;
      // What was read before stands: a read that failed does not close the box.
      if (!reply.ok) throw new Error(`the messages answered ${reply.status}`);
      return readMessages(await reply.json());
    },
    retry: false,
    meta: followsWork(factory, id),
  });

/**
 * The same of a task whose runner is stopped: no worker is at work, and no turn has a message. No
 * event tells that a runner stopped, so what was read before still says that one is.
 */
export const atRest = (
  { messages, workers, ...rest }: MessagesData,
  turnBeganAt: string | undefined,
): MessagesData => ({
  ...rest,
  messages: messages.map((one) => ({ ...one, inTurn: undefined })),
  workers: workers.map((one) =>
    one.state === "working"
      ? { ...one, state: "idle", lastWorkedAt: turnBeganAt }
      : one,
  ),
});

const ENDED = new Set(["completed", "failed", "cancelled"]);

/** Whether that worker is at work on a stage of the task. */
function inTurn(task: TaskData, to: string): boolean {
  const last = task.stageVisits.at(-1);
  return (
    task.runtimeAlive &&
    task.status === "running" &&
    !standsStill(task) &&
    last?.worker === to &&
    last.endedAt === undefined
  );
}

/** The end of "waiting": what a message waits for. */
function waitsFor(
  task: TaskData,
  { to, way }: MessageData,
  workers: readonly WorkerData[],
): string {
  const worker = workers.find(({ name }) => name === to);
  const working =
    worker === undefined ? inTurn(task, to) : worker.state === "working";
  if (!working) return ` · ${workerName(to)} isn't working now`;
  return way === "after-turn" || worker?.takesMessageInTurn === false
    ? " for the turn to end"
    : " for the turn to take it, else for its next prompt";
}

/** Whether a message arrived, and in words when it did or what it waits for. */
function standOf(
  task: TaskData,
  message: MessageData,
  workers: readonly WorkerData[],
  now: string,
): Pick<MessageProps, "stand" | "state" | "more"> {
  const { deliveredAt, duringTurn, inTurn: taken, noTurnAhead } = message;
  if (deliveredAt !== undefined)
    return {
      stand: "arrived",
      state: `delivered ${ago(deliveredAt, now)}`,
      more: duringTurn ? ", during the turn" : undefined,
    };
  if (ENDED.has(task.status))
    return {
      stand: "missed",
      state: "not delivered",
      more: `, the task ended. ${task.status === "cancelled" ? "Retry it to go on" : "ofs reopen opens it again"}`,
    };
  if (taken)
    return {
      stand: "arrived",
      state: "received",
      more: ", in the turn under way",
    };
  if (noTurnAhead)
    return {
      stand: "missed",
      state: "not delivered",
      more: `, no turn of ${workerName(message.to)} is ahead. Write to another worker, or open the task again with ofs reopen once it has ended`,
    };
  return {
    stand: "waits",
    state: "waiting",
    more: waitsFor(task, message, workers),
  };
}

/** The rows of the messages, each at the time it was sent. */
export const messageRows =
  ({ messages, workers }: MessagesData): Source =>
  (task, now) =>
    messages.map((message) => ({
      at: message.sentAt,
      entries: [
        {
          kind: "message",
          id: `message/${message.id}`,
          onItsWay:
            message.deliveredAt === undefined && !ENDED.has(task.status),
          text: message.text,
          from: message.from,
          to: workerName(message.to),
          ...standOf(task, message, workers, now),
        } as const,
      ],
    }));

/** A message no completed turn has carried yet, while the task goes on, also one that none will. */
export const isOnItsWay = (entry: Entry) =>
  entry.kind === "message" && entry.onItsWay;

interface Recipient {
  readonly to: string;
  /** Why the task takes no message. */
  readonly closed: string | undefined;
}

/**
 * Whom the box writes to: the worker that was chosen, else the one `ofs say` would write to. That
 * command wants a name while no agent has started a stage, the one reason to refuse a task that has
 * not ended, so the first worker with a stage stands there then.
 */
export function recipientOf(
  task: TaskData,
  { reply, workers }: MessagesData,
  chosen: string | undefined,
): Recipient {
  const wantsName = workers.length > 0 && !ENDED.has(task.status);
  const first = wantsName
    ? workers.find(({ stages }) => stages.length > 0)
    : undefined;
  const usual =
    "to" in reply
      ? reply.to
      : (first?.name ??
        task.stageVisits.findLast((visit) => visit.worker)?.worker);
  return {
    to:
      workers.find(({ name }) => name === chosen)?.name ??
      usual ??
      "the worker",
    closed: "to" in reply || wantsName ? undefined : reply.refused,
  };
}

/** What a worker is doing, in words. */
export function doingWords(
  { state, lastWorkedAt }: WorkerData,
  now: string,
): string {
  if (state === "working") return "Working now";
  if (lastWorkedAt === undefined) return "Not started";
  const when = ago(lastWorkedAt, now);
  return `Worked ${when === "now" ? "just now" : when}`;
}

interface When {
  /** It goes into the turn that runs. */
  readonly into: boolean;
  /** Whether that can be chosen. */
  readonly choice: boolean;
  readonly words: string;
}

/** When a message sent now goes out; `held` is that a person switched it to wait. */
export function whenOf(
  { name, stages, state, takesMessageInTurn }: WorkerData,
  held: boolean,
  runnerAlive: boolean,
): When {
  if (state === "working" && takesMessageInTurn)
    return {
      into: !held,
      choice: true,
      words: held ? "Sent when this turn ends" : "Sent into this turn",
    };
  const waits = { into: false, choice: false };
  if (state === "working")
    return {
      ...waits,
      words: `The agent of ${workerName(name)} takes no message during a turn: sent when this turn ends`,
    };
  const why = runnerAlive
    ? `${workerName(name)} isn't working now`
    : "No runner is alive";
  const turn = state === "not-started" ? "first" : "next";
  const [stage] = stages;
  // Which of several stages comes next is not known.
  const where =
    stage === undefined || stages.length > 1 ? "" : `, in ${stageName(stage)}`;
  return { ...waits, words: `${why}: sent at its ${turn} turn${where}` };
}
