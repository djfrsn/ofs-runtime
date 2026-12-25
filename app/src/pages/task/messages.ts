/**
 * The messages sent to a task's workers (`GET /api/task/<id>/messages`): one a turn carried, or
 * that the task ended before, is a row at the time it was sent; one on its way stands under what
 * happened. With them, whom one sent now would go to, or why the task takes none. A server that
 * has no such route is read as one that takes no message.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import type { MessageProps } from "../../kit/message.tsx";
import { followsWork } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";
import type { Entry } from "./entry.ts";
import type { Source } from "./rows.ts";
import { ago } from "./words.ts";

const Message = z.object({
  id: z.string(),
  to: z.string(),
  text: z.string(),
  sentAt: z.string(),
  from: z.string(),
  deliveredAt: z.string().optional(),
  duringTurn: z.literal(true).optional().catch(undefined),
  /** The agent has it, in the turn that runs now. */
  inTurn: z.literal(true).optional().catch(undefined),
});

const Messages = z.object({
  messages: z.array(Message.optional().catch(undefined)),
  reply: z.union([
    z.object({ to: z.string() }),
    z.object({ refused: z.string() }),
  ]),
});

type MessageData = z.infer<typeof Message>;

export interface MessagesData {
  readonly messages: readonly MessageData[];
  readonly reply: { readonly to: string } | { readonly refused: string };
}

export const NO_MESSAGES: MessagesData = {
  messages: [],
  reply: {
    refused:
      "This control room's server does not say whether this task takes a message.",
  },
};

/** The answer; a message this version cannot read is left out, and so is an answer it cannot. */
export function readMessages(answer: unknown): MessagesData {
  const read = Messages.safeParse(answer);
  if (!read.success) return NO_MESSAGES;
  const { messages, reply } = read.data;
  return { messages: messages.filter((one) => one !== undefined), reply };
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

const ENDED = new Set(["completed", "failed", "cancelled"]);

/** Whether that worker is at work on a stage of the task. */
function inTurn(task: TaskData, to: string): boolean {
  const last = task.stageVisits.at(-1);
  return (
    task.runtimeAlive &&
    task.status === "running" &&
    (task.holds?.length ?? 0) === 0 &&
    last?.worker === to &&
    last.endedAt === undefined
  );
}

/** Whether a message arrived, and in words when it did or what it waits for. */
function standOf(
  task: TaskData,
  message: MessageData,
  now: string,
): Pick<MessageProps, "stand" | "state" | "more"> {
  const { to, deliveredAt, duringTurn, inTurn: taken } = message;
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
      more: ": the task ended first",
    };
  if (taken)
    return {
      stand: "arrived",
      state: "received",
      more: ", in the turn under way",
    };
  return {
    stand: "waits",
    state: "waiting",
    more: inTurn(task, to)
      ? " for the turn to take it, else for its next prompt"
      : " for its next prompt",
  };
}

/** The rows of the messages, each at the time it was sent. */
export const messageRows =
  ({ messages }: MessagesData): Source =>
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
          to: message.to,
          ...standOf(task, message, now),
        } as const,
      ],
    }));

/** A message no completed turn has carried yet, while the task goes on. */
export const isOnItsWay = (entry: Entry) =>
  entry.kind === "message" && entry.onItsWay;

/** When a message sent now reaches the worker, by where the task stands. */
export function deliveryWords(task: TaskData, to: string): string {
  if (!task.runtimeAlive)
    return "No runner is alive: it waits for one, and goes with the worker's next prompt.";
  return inTurn(task, to)
    ? "Goes into the turn under way where the agent can take it, else with the worker's next prompt."
    : "Goes with the worker's next prompt, if the task gives it one.";
}
