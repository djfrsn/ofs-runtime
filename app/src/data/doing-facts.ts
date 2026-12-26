/**
 * What the server says of the moment a task is at (`src/ui/server/api/doing-types.ts`), as the page
 * reads it, and what else is needed of a task to say its state in words (`doing.ts`).
 */
import { z } from "zod";
import type { PauseData } from "./held-words.ts";
import type { NamedPullData } from "./pulls.ts";
import type { Who } from "./who.ts";

const Call = z.object({
  kind: z.string(),
  what: z.string(),
  at: z.string().optional(),
  endedAt: z.string().optional(),
});

const Again = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("check"),
    name: z.string(),
    attempt: z.number(),
    of: z.number().optional(),
  }),
  z.object({ kind: z.literal("review"), points: z.number().optional() }),
  z.object({ kind: z.literal("stage"), from: z.string() }),
]);

const since = z.string();

const Facts = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("agent"),
    since,
    worker: z.string().optional(),
    adapter: z.string().optional(),
    model: z.string().optional(),
    call: Call.optional(),
    again: Again.optional().catch(undefined),
    round: z.number().optional(),
  }),
  z.object({
    kind: z.literal("checks"),
    since,
    name: z.string().optional(),
    done: z.number(),
    of: z.number().optional(),
  }),
  z.object({ kind: z.literal("machine"), since, next: z.string() }),
  z.object({
    kind: z.literal("command"),
    since,
    note: z.string().optional(),
  }),
  z.object({
    kind: z.literal("pull-checks"),
    since,
    again: z.string().optional(),
  }),
  z.object({
    kind: z.literal("land-wait"),
    since,
    after: z.string().optional(),
    note: z.string().optional(),
  }),
  z.object({
    kind: z.literal("landing"),
    since,
    checking: z.literal(true).optional(),
  }),
  z.object({ kind: z.literal("landed"), since }),
  z.object({ kind: z.literal("merge"), since }),
  z.object({
    kind: z.literal("limit"),
    since,
    adapter: z.string(),
    what: z.string(),
    resetsAt: z.string().optional(),
  }),
  z.object({ kind: z.literal("gate"), since, question: z.string() }),
  z.object({ kind: z.literal("offline"), since: since.optional() }),
  z.object({
    kind: z.literal("check-failed"),
    name: z.string(),
    attempts: z.number(),
  }),
  z.object({
    kind: z.literal("cancelled"),
    reason: z.string().optional(),
    by: z.string().optional(),
    agent: z.literal(true).optional(),
  }),
]);

/** A field of a task; none where the server says nothing of the moment, or in a way this page does not know. */
export const Doing = Facts.optional().catch(undefined);

export type DoingData = z.infer<typeof Facts>;
export type DoingOf<Kind extends DoingData["kind"]> = Extract<
  DoingData,
  { kind: Kind }
>;

/** What is needed of a task to say its state; the list and the page of a task both have it. */
export interface StandingTask {
  readonly status: string;
  readonly statusSince?: string | undefined;
  readonly finishedAt?: string | undefined;
  readonly stage?: string | undefined;
  readonly retryDueAt?: string | undefined;
  readonly waiting?: string | undefined;
  readonly failureReason?: string | undefined;
  readonly holds?:
    | readonly {
        readonly message: string;
        readonly pause?: PauseData | undefined;
      }[]
    | undefined;
  /** Its worker asked for the gate it waits at. */
  readonly blocked?: true | undefined;
  readonly resolved?: (Who & { readonly note: string }) | undefined;
  readonly finishedByHand?: { readonly at?: string | undefined } | undefined;
  readonly pull?: NamedPullData | undefined;
  readonly doing?: DoingData | undefined;
}
