/**
 * The runner of this machine, as the page that starts and stops it reads it (`GET /api/runner`,
 * `src/ui/server/api/runner-types.ts`): whether one is alive, its process, what it was asked to
 * stop by, when a task it runs last did something, the name of the home's folder, and whether it is
 * the one that serves this control room.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { RUNNER_PATH } from "../../../src/app/act.ts";
import type { Ask } from "./reads.ts";

const Runner = z.object({
  now: z.string(),
  /** The name of the home's folder, and when a task it runs last did something: an older server says neither. */
  home: z.string().optional(),
  lastActivity: z.string().optional(),
  alive: z.boolean(),
  pid: z.number().optional(),
  startedAt: z.string().optional(),
  stopping: z.enum(["after-steps", "now"]).optional(),
  running: z.number(),
  limit: z.number().optional(),
  serves: z.boolean(),
});
export type RunnerData = z.infer<typeof Runner>;
/** How often the page asks: a runner that is stopping is asked about every second. */
const EVERY = { resting: 10_000, stopping: 1000 };

/**
 * Null for a server that does not say (an older one): the page then shows the command, as before.
 * No event of a task says that a runner started or stopped, so the page asks again by the clock.
 */
export const runnerQuery = (ask: Ask) =>
  queryOptions({
    queryKey: ["runner"],
    queryFn: async (): Promise<RunnerData | null> => {
      const reply = await ask(RUNNER_PATH);
      if (reply.status === 404) return null;
      if (!reply.ok) throw new Error(`${RUNNER_PATH} answered ${reply.status}`);
      return Runner.parse(await reply.json());
    },
    refetchInterval: ({ state }) =>
      state.data?.stopping === undefined ? EVERY.resting : EVERY.stopping,
  });
