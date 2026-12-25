/**
 * What the Automations page reads: the automations of the factory's files
 * (`/api/factory/<id>/automations`), and of one of them its last polls (`…/<name>?limit=`). Both
 * are asked for again when a poll is recorded in the factory or a task of it writes an event, and
 * once a minute, because the ages they show grow while nothing happens and a runner that stops
 * writes no event.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { CALLED } from "../../data/title.ts";

const Started = z.object({
  key: z.string(),
  taskId: z.string(),
  ...CALLED,
  title: z.string().optional(),
  status: z.string().optional(),
});

const Asker = z.object({ kind: z.string(), name: z.string(), via: z.string() });

const Said = z.object({ key: z.string(), reason: z.string() });

const Poll = z.object({
  at: z.string(),
  /** `task`: no poll, but the start of the automation's one task. */
  ran: z.literal("task").optional(),
  /** Who asked for it; nobody where its schedule fired it. */
  asked: Asker.optional(),
  result: z.enum(["ok", "failed"]),
  reason: z.string().optional(),
  exitCode: z.number().nullable(),
  items: z.number(),
  new: z.number(),
  started: z.array(Started),
  held: z.array(z.string()),
  refused: z.array(Said),
  skipped: z.array(
    z.object({ key: z.string(), by: z.string(), since: z.string().optional() }),
  ),
  claims: z
    .object({
      renewed: z.number(),
      ended: z.number(),
      lost: z.number(),
      problems: z.array(Said),
    })
    .optional(),
  output: z.string().optional(),
});

const Watch = z.object({
  problems: z.string().optional(),
  grades: z.string().optional(),
  at: z.string().optional(),
  min: z.number(),
  tasks: z.number(),
  days: z.number(),
});

const Automation = z.object({
  name: z.string(),
  title: z.string().optional(),
  about: z.string(),
  file: z.string(),
  // A kind this page does not know is one that only a request runs.
  kind: z.enum(["poll", "schedule", "hook", "none"]).catch("none"),
  enabled: z.boolean(),
  /** The runner fires it by itself. */
  fires: z.boolean(),
  /** A request to run it now that no runner has taken yet. */
  asked: z.object({ at: z.string(), by: Asker.optional() }).optional(),
  schedule: z.array(z.string()),
  hooks: z.array(z.string()),
  armedAt: z.string().optional(),
  run: z.string().optional(),
  claim: z.string().optional(),
  leaseSeconds: z.number().optional(),
  maxItems: z.number().optional(),
  timeoutSeconds: z.number().optional(),
  stage: z.string().optional(),
  /** The kind of loop its file says it is. */
  loop: z.string().optional(),
  /** In place of a command: what it looks for in the factory's log. */
  watch: Watch.optional(),
  /** Why the watch starts nothing now. */
  waiting: z.string().optional(),
  maxOpen: z.number().optional(),
  /** Its tasks propose an improvement, and change nothing. */
  proposes: z.boolean().optional(),
  lastPoll: Poll.optional(),
  lastTask: Poll.optional(),
  nextDue: z.string().optional(),
  failedInRow: z.number(),
  failedInRowAtLeast: z.boolean(),
});

const Head = z.object({
  /** The server's clock when it answered. */
  now: z.string(),
  polling: z.boolean(),
  claimant: z.string().optional(),
});

const List = Head.extend({
  automations: z.array(Automation),
  /** Whether the factory's agents are asked what slowed them down. */
  complaints: z.boolean().optional(),
  problem: z.string().optional(),
});

const One = Head.extend({
  automation: Automation,
  polls: z.array(Poll),
  total: z.number(),
  limit: z.number(),
  day: z.object({ polls: z.number(), failed: z.number() }),
});

export type AutomationData = z.infer<typeof Automation>;
export type PollData = z.infer<typeof Poll>;
export type ListData = z.infer<typeof List>;
export type OneData = z.infer<typeof One>;

/** The ages grow while nothing happens, and a runner that stops tells nobody. */
const AGES_MS = 60_000;

/** How many polls are asked for at first, how many more each time, and the most the server gives. */
export const FIRST_POLLS = 20;
export const MOST_POLLS = 200;

export const automationsPath = (factory: string) =>
  `/api/factory/${encodeURIComponent(factory)}/automations`;

export const automationPath = (
  factory: string,
  name: string,
  limit = FIRST_POLLS,
) => `${automationsPath(factory)}/${encodeURIComponent(name)}?limit=${limit}`;

const follows = (factory: string) => ({
  follows: [
    { factory, kind: "polls" as const },
    { factory, kind: "tasks" as const },
  ],
});

export const automationsQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["automations", factory],
    queryFn: async (): Promise<ListData> => {
      const path = automationsPath(factory);
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return List.parse(await reply.json());
    },
    meta: follows(factory),
    refetchInterval: AGES_MS,
  });

/** Null for an automation the factory does not have. */
export const automationQuery = (
  ask: Ask,
  factory: string,
  name: string,
  limit: number,
) =>
  queryOptions({
    queryKey: ["automations", factory, name, limit],
    queryFn: async (): Promise<OneData | null> => {
      const path = automationPath(factory, name, limit);
      const reply = await ask(path);
      if (reply.status === 404 || reply.status === 400) return null;
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return One.parse(await reply.json());
    },
    meta: follows(factory),
    refetchInterval: AGES_MS,
    // More polls of the same automation: what was shown stays while they are read.
    placeholderData: (before: OneData | null | undefined) => before,
  });
