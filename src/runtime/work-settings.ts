/**
 * The settings and the learned size of the work pool as `runtime.db` keeps them
 * (docs/design/work-pool.md): `limits.work` of the machine's config, written there by the
 * commands that read the config for those that do not, and the state of the size's learner.
 */
import { availableParallelism } from "node:os";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { readState, writeState, type RunRow } from "./work-db.js";
import type { SeenRuns, SizeState } from "./work-size.js";

/** `limits.work` of the machine's config, with its defaults filled in. */
export interface WorkSettings {
  units: number;
  size: "fixed" | "learn";
  weights: "learn" | "declared";
}

const settingsSchema = z.object({
  units: z.number().int().min(1),
  size: z.enum(["fixed", "learn"]),
  weights: z.enum(["learn", "declared"]),
});

const measuredSchema = z.object({
  size: z.number(),
  progress: z.number(),
  samples: z.number(),
});

/** The learner's state as kept, with the configured size it started from. */
const learnerSchema = z.object({
  from: z.number(),
  size: z.number().int().min(1),
  best: z.number().int().min(1),
  phase: z.enum(["base", "up", "down", "rest"]),
  bestMeasured: measuredSchema.optional(),
  compared: measuredSchema.optional(),
  sinceRun: z.number(),
});

/** The settings of a machine that set none: one unit a core, a fixed size, learned weights. */
export function defaultWorkSettings(): WorkSettings {
  return { units: availableParallelism(), size: "fixed", weights: "learn" };
}

/** The settings and the size in force, as the database has them. */
export interface InForce {
  settings: WorkSettings;
  size: number;
  learner?: SizeState;
}

/** What is in force: the kept settings (else the defaults), and the learned size under `learn`. */
export function inForce(db: DatabaseSync): InForce {
  const settings =
    readState(db, "settings", settingsSchema) ?? defaultWorkSettings();
  if (settings.size !== "learn") return { settings, size: settings.units };
  const learner = readState(db, "learner", learnerSchema);
  if (learner === undefined || learner.from !== settings.units)
    return { settings, size: settings.units };
  const { from: _from, ...state } = learner;
  return { settings, size: state.size, learner: withoutUndefined(state) };
}

/** A parsed learner state as a `SizeState`: optional fields that are undefined are left out. */
function withoutUndefined(
  state: Omit<z.infer<typeof learnerSchema>, "from">,
): SizeState {
  const out: SizeState = {
    size: state.size,
    best: state.best,
    phase: state.phase,
    sinceRun: state.sinceRun,
  };
  if (state.bestMeasured !== undefined) out.bestMeasured = state.bestMeasured;
  if (state.compared !== undefined) out.compared = state.compared;
  return out;
}

function sameSettings(a: WorkSettings, b: WorkSettings): boolean {
  return a.units === b.units && a.size === b.size && a.weights === b.weights;
}

/** Keeps `settings` for the processes that do not read the config. Inside a transaction. */
export function keepSettings(db: DatabaseSync, settings: WorkSettings): void {
  const kept = readState(db, "settings", settingsSchema);
  if (kept === undefined || !sameSettings(kept, settings))
    writeState(db, "settings", settings);
}

/** Keeps the learner's state, with the configured size it started from. */
export function keepLearner(
  db: DatabaseSync,
  state: SizeState,
  from: number,
): void {
  writeState(db, "learner", { ...state, from });
}

/** `limits.work` with its default size: one unit a core. */
export function settingsOf(work: {
  units?: number | undefined;
  size: WorkSettings["size"];
  weights: WorkSettings["weights"];
}): WorkSettings {
  return {
    units: work.units ?? defaultWorkSettings().units,
    size: work.size,
    weights: work.weights,
  };
}

/** A run counts for the size when the pool was at least this full while it ran. */
const FULL = 0.8;

/**
 * What the learner is shown of the runs after `state.sinceRun`: of the successful ones that ran
 * at the size in force with the pool nearly full, the best wall time of their command over
 * their own. `best` is each key's shortest successful run (`bestWalls`).
 */
export function samplesSince(
  all: readonly RunRow[],
  best: ReadonlyMap<string, number>,
  state: SizeState,
): SeenRuns {
  const since = all.filter((run) => run.id > state.sinceRun);
  const samples: number[] = [];
  for (const run of since) {
    const known = best.get(run.key);
    const full = (run.others + run.units) / run.size >= FULL;
    if (run.size !== state.size || !full || run.exitCode !== 0) continue;
    if (known === undefined || run.wallMs <= 0) continue;
    samples.push(Math.min(1, known / run.wallMs));
  }
  return { samples, runs: since.length, lastRun: all.at(-1)?.id ?? 0 };
}
