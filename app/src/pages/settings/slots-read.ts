/** What the Settings page reads of the slots: `GET /api/slots`, every factory with its number and what runs. */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";

/** As `src/ui/server/api/slots-types.ts` gives it. */
const Slots = z.object({
  factories: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      running: z.number(),
      slots: z.number(),
      own: z.boolean(),
      reserved: z.number(),
      version: z.number(),
    }),
  ),
  total: z.number().optional(),
});

export type SlotsData = z.infer<typeof Slots>;

export const SLOTS_PATH = "/api/slots";

/** A task that starts in another factory writes nothing this page follows: asked again by time. */
const EVERY_MS = 10_000;

/** Null for a server that does not say. */
export const slotsQuery = (ask: Ask) =>
  queryOptions({
    queryKey: ["slots"],
    queryFn: async (): Promise<SlotsData | null> => {
      const reply = await ask(SLOTS_PATH);
      if (reply.status === 404) return null;
      if (!reply.ok) throw new Error(`${SLOTS_PATH} answered ${reply.status}`);
      return Slots.parse(await reply.json());
    },
    refetchInterval: EVERY_MS,
  });

/** Whether `limits.parallelRuns` holds for a factory; it does where the server does not say. */
export const isShared = (slots: SlotsData | null | undefined): boolean =>
  !slots ||
  slots.factories.length === 0 ||
  slots.factories.some(({ own }) => !own);
