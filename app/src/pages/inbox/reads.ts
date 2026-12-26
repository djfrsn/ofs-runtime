/**
 * What the Inbox reads: the open gates of one factory and its answered ones, a page of twenty at a
 * time, narrowed by the server (`/api/inbox?factory=<id>&…`). Both lists come in one answer, so a
 * gate that is answered leaves the one and enters the other in the same drawing.
 */
import { infiniteQueryOptions, keepPreviousData } from "@tanstack/react-query";
import { z } from "zod";
import { NamedPull } from "../../data/pulls.ts";
import { StartedBy } from "../../data/start.ts";
import type { Ask } from "../../data/reads.ts";
import { CALLED } from "../../data/title.ts";
import type { Filters } from "./filters.ts";

/** What every gate has, open or answered. */
const Gate = z.object({
  id: z.string(),
  factory: z.object({ id: z.string(), name: z.string() }),
  taskId: z.string(),
  ...CALLED,
  /** The first line of the task's request. */
  taskTitle: z.string(),
  stage: z.string(),
  gate: z.string(),
  question: z.string(),
  openedAt: z.string(),
  startedBy: StartedBy,
  pull: NamedPull,
  /** The answers the gate takes, where it restricts them; a gate without them takes any words. */
  answers: z.array(z.string()).optional(),
  /** `ofs answer` for each of them in their order, or the one for a gate that takes any words. */
  answerCommands: z.array(z.string()).optional(),
});

/** Who answered, in one word of the server's (`AnswererKind`); one this page does not know is drawn as not known. */
const Who = z.object({
  kind: z.string(),
  name: z.string().optional(),
  via: z.string().optional(),
});

const Answered = Gate.extend({
  answeredAt: z.string().optional(),
  choice: z.string().optional(),
  text: z.string().optional(),
  // Absent where the server is of a version that does not say.
  who: Who.optional(),
  /** Where the answer sent the task; a word this page does not know is read as none. */
  direction: z.enum(["on", "back"]).optional().catch(undefined),
});

/** A released version that waits for a person to try its tasks. */
const Version = z.object({
  factory: z.object({ id: z.string(), name: z.string() }),
  version: z.string(),
  commit: z.string(),
  /** When it was released. */
  at: z.string(),
  /** The last state every one of its tasks has reached; absent when there is none. */
  state: z.string().optional(),
  tasks: z.array(
    z.object({
      id: z.string(),
      ...CALLED,
      /** The first line of its request. */
      title: z.string(),
      /** One line of what to open or do. */
      try: z.string().optional(),
    }),
  ),
});

const Inbox = z.object({
  /** The server's clock when it answered. */
  now: z.string(),
  open: z.array(Gate),
  answered: z.array(Answered),
  /** How many answered gates the filters leave, on every page together. */
  answeredTotal: z.number(),
  /** Where the next page begins; absent at the end. */
  answeredNext: z.number().optional(),
  /** Every gate and every automation there is to narrow by; absent on a server that does not say. */
  answeredGates: z.array(z.string()).optional(),
  answeredStarts: z.array(z.string()).optional(),
  /** Absent when none waits, and on a server that does not say. */
  versions: z.array(Version).optional(),
});

export type InboxData = z.infer<typeof Inbox>;
export type OpenGateData = z.infer<typeof Gate>;
export type VersionData = z.infer<typeof Version>;
export type AnsweredGateData = z.infer<typeof Answered>;
export type WhoData = z.infer<typeof Who>;

/** Answered gates in one page: what "Show 20 more" brings. */
export const PAGE_SIZE = 20;

/** What the answered gates are narrowed by: the filters without the tab, which asks for nothing. */
export type Asked = Pick<Filters, "gate" | "by" | "started" | "range">;

/** Where a page of a factory's gates is asked for. Only what is set is in it, in one order. */
export function inboxPath(factory: string, asked: Asked, offset = 0): string {
  const query = new URLSearchParams({ factory, answered: String(PAGE_SIZE) });
  if (offset > 0) query.set("offset", String(offset));
  if (asked.gate !== "") query.set("gate", asked.gate);
  if (asked.by !== "") query.set("by", asked.by);
  if (asked.started !== "") query.set("started", asked.started);
  if (asked.range !== "all") query.set("days", asked.range);
  return `/api/inbox?${query.toString()}`;
}

/**
 * The pages that were asked for, each read again when a gate of the factory changes. While another
 * filter is being read the last list stays, so nothing jumps to empty and back.
 */
export const inboxQuery = (ask: Ask, factory: string, asked: Asked) =>
  infiniteQueryOptions({
    queryKey: [
      "inbox",
      factory,
      asked.gate,
      asked.by,
      asked.started,
      asked.range,
    ],
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      const path = inboxPath(factory, asked, pageParam);
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return Inbox.parse(await reply.json());
    },
    getNextPageParam: (last) => last.answeredNext,
    placeholderData: keepPreviousData,
    // A task that is cancelled or that ends takes its open gates with it.
    meta: {
      follows: [
        { factory, kind: "gates" },
        { factory, kind: "tasks" },
      ],
    },
  });
