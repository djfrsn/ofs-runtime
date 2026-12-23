/**
 * `limits` of the machine's config (docs/config.md): how many tasks run at once, and
 * `limits.work`, the work pool that heavy commands of every factory on this machine share
 * (docs/design/work-pool.md).
 */
import { z } from "zod";

const workSchema = z
  .object({
    /** Work units of the pool. Left out: one a core. */
    units: z.number().int().min(1).optional(),
    /** `fixed`: the size is `units`. `learn`: the runtime moves it by what commands measure. */
    size: z.enum(["fixed", "learn"]).default("fixed"),
    /** `learn`: a command is charged the width it measured. `declared`: what the factory says. */
    weights: z.enum(["learn", "declared"]).default("learn"),
  })
  .strict();

type Work = z.infer<typeof workSchema>;

/** `limits.work` as written to the file. */
type WrittenWork = Partial<Work>;

/** `limits.work` as written: only what differs from its defaults; undefined when nothing does. */
function writtenWork(work: Work): WrittenWork | undefined {
  const out: WrittenWork = {};
  if (work.units !== undefined) out.units = work.units;
  if (work.size !== "fixed") out.size = work.size;
  if (work.weights !== "learn") out.weights = work.weights;
  return Object.keys(out).length > 0 ? out : undefined;
}

const DEFAULT_PARALLEL_RUNS = 2;

export const limitsSchema = z
  .object({
    /** Tasks running at the same time on this machine, across all factories. */
    parallelRuns: z.number().int().min(1).default(DEFAULT_PARALLEL_RUNS),
    /** Optional per-factory share of `parallelRuns`, keyed by factory id or name. */
    factories: z.record(z.string().min(1), z.number().int().min(1)).default({}),
    work: workSchema.prefault({}),
  })
  .strict();

type Limits = z.infer<typeof limitsSchema>;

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
