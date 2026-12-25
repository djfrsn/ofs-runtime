/**
 * What a page and the server say to each other about a benchmark run (docs/ui.md): starting one,
 * putting it first and cancelling it, as `ofs bench`, `ofs bench now` and `ofs bench cancel` do.
 * The server only writes down what was asked; `ofs start` runs the trials. This module imports zod
 * alone (`app/` may build it into the page), as `act.ts` does.
 */
import { z } from "zod";

export const BENCH_START_PATH = "/api/act/bench/start";
export const BENCH_NOW_PATH = "/api/act/bench/now";
export const BENCH_CANCEL_PATH = "/api/act/bench/cancel";

const name = z.string().trim().min(1).max(200);

export const BenchStartBody = z.strictObject({
  /** The factory's id. */
  factory: name,
  /** The suite's folder name. */
  suite: name,
  /** What the run is called; the suite's name without it. */
  name: name.optional(),
  /** Every configuration of the suite without it. */
  configurations: z.array(name).min(1).max(100).optional(),
  /** Every task of the suite without it. */
  tasks: z.array(name).min(1).max(1000).optional(),
  /** Trials for each configuration and task: 3 without it. */
  trials: z.number().int().min(1).max(100).optional(),
  /** The branch whose head the factory is read from; its present commit without it. */
  branch: name.optional(),
  /** Its trials go ahead of the tasks that wait. */
  now: z.boolean().optional(),
});
export type BenchStartBody = z.infer<typeof BenchStartBody>;

/** The run an act is on. */
export const BenchRunBody = z.strictObject({
  run: z.string().regex(/^b-[a-z0-9]{1,40}$/, "not a benchmark run id"),
});
export type BenchRunBody = z.infer<typeof BenchRunBody>;

/** How the run stands after the act; `GET /api/bench-run` says the rest. */
export const BenchActed = z.object({
  run: z.object({ id: z.string(), state: z.string(), now: z.boolean() }),
  /** Whether a runner is on; without one no trial starts until there is. */
  runnerAlive: z.boolean(),
});
export type BenchActed = z.infer<typeof BenchActed>;
