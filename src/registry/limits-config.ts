/**
 * `limits` of the machine's config (docs/config.md): how many tasks run at once, and
 * `limits.work`, the work pool that heavy commands of every factory on this machine share
 * (docs/design/work-pool.md).
 */
import { z } from "zod";
import { removedKey } from "./removed-keys.js";

const workSchema = z
  .object({
    /** Work units of the pool. Left out: one a core. */
    units: z.number().int().min(1).optional(),
    size: removedKey(
      "limits.work.size",
      "the size of the pool is limits.work.units, or one unit a core",
    ),
    /** `learn`: a command is charged the width it measured. `declared`: what the factory says. */
    weights: z.enum(["learn", "declared"]).default("learn"),
  })
  .strict();

type Work = z.infer<typeof workSchema>;

/** `limits.work` as written to the file. */
type WrittenWork = Partial<Omit<Work, "size">>;

/** `limits.work` as written: only what differs from its defaults; undefined when nothing does. */
function writtenWork(work: Work): WrittenWork | undefined {
  const out: WrittenWork = {};
  if (work.units !== undefined) out.units = work.units;
  if (work.weights !== "learn") out.weights = work.weights;
  return Object.keys(out).length > 0 ? out : undefined;
}

const DEFAULT_PARALLEL_RUNS = 2;

/** A registered factory, as `limits.factories` names it. */
interface Named {
  id: string;
  name: string;
}

export const limitsSchema = z
  .object({
    /** Tasks running at the same time, across the factories that have no number of their own (docs/queue.md). */
    parallelRuns: z.number().int().min(1).default(DEFAULT_PARALLEL_RUNS),
    /** Optional per-factory share of `parallelRuns`, keyed by factory id or name. */
    factories: z.record(z.string().min(1), z.number().int().min(1)).default({}),
    work: workSchema.prefault({}),
  })
  .strict();

type Limits = z.infer<typeof limitsSchema>;

/** How many of the shared slots the factory may have; undefined: all of them. */
export const shareOf = (
  { id, name }: Named,
  { factories }: Limits,
): number | undefined => factories[id] ?? factories[name];

/** The slots the config gives a factory that has no number of its own. */
export const configuredSlots = (entry: Named, limits: Limits): number =>
  Math.min(limits.parallelRuns, shareOf(entry, limits) ?? limits.parallelRuns);

/** The limits as written: an empty per-factory share and an unchanged pool are left out. */
export interface WrittenLimits {
  parallelRuns: number;
  factories?: Limits["factories"];
  work?: WrittenWork;
}

export function writtenLimits(limits: Limits): WrittenLimits {
  const out: WrittenLimits = { parallelRuns: limits.parallelRuns };
  if (Object.keys(limits.factories).length > 0)
    out.factories = limits.factories;
  const work = writtenWork(limits.work);
  if (work !== undefined) out.work = work;
  return out;
}
