/**
 * The three numbers of the last 30 days (`/api/headlines`): of all factories together and of each,
 * in one answer that every place which shows any of them shares.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { afterPage } from "./after-page.ts";
import type { Ask } from "./reads.ts";

const Headline = z.object({
  shipped: z.number(),
  mergedCost: z.object({
    each: z.number().nullable(),
    cost: z.object({ estimated: z.number(), notReported: z.number() }),
  }),
  medianMs: z.number().nullable(),
  completed: z.number(),
  days: z.array(
    z.object({
      shipped: z.number(),
      mergedCost: z.number().nullable(),
      medianMs: z.number().nullable(),
    }),
  ),
});

const Headlines = z.object({
  /** Over every factory that can be read; null when none can. */
  total: Headline.nullable(),
  factories: z.array(Headline.extend({ id: z.string() })),
  notRead: z.number(),
  definitions: z.record(z.string(), z.string()),
});

export type HeadlineData = z.infer<typeof Headline>;
export type HeadlinesData = z.infer<typeof Headlines>;

/** For what changes them with no task ending: a cost that is corrected later, and the day. */
const AGAIN_MS = 60_000;

/**
 * They hold no page up: what the page waits for is answered first. Every page asks for them, so
 * not at every event, as a page asks for its tasks: only a task that ended changes them, and what
 * else may is found within a minute.
 */
export const headlinesQuery = (ask: Ask) =>
  queryOptions({
    queryKey: ["headlines"],
    queryFn: async ({ client, queryKey }) => {
      await afterPage(client, queryKey);
      const reply = await ask("/api/headlines");
      if (!reply.ok) throw new Error(`/api/headlines answered ${reply.status}`);
      return Headlines.parse(await reply.json());
    },
    meta: {
      follows: [
        { factory: "*", kind: "ends" },
        { factory: "*", kind: "factories" },
      ],
    },
    refetchInterval: AGAIN_MS,
  });
