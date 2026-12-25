/**
 * The settings of the work pool as `runtime.db` keeps them (docs/design/work-pool.md):
 * `limits.work` of the machine's config, written there by the commands that read the config for
 * those that do not.
 */
import { availableParallelism } from "node:os";
import type { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { readState, writeState } from "./work-db.js";

/** `limits.work` of the machine's config, with its defaults filled in. */
export interface WorkSettings {
  units: number;
  weights: "learn" | "declared";
}

const settingsSchema = z.object({
  units: z.number().int().min(1),
  weights: z.enum(["learn", "declared"]),
});

/** The settings of a machine that set none: one unit a core, learned weights. */
export function defaultWorkSettings(): WorkSettings {
  return { units: availableParallelism(), weights: "learn" };
}

/** The settings and the size in force, as the database has them. */
export interface InForce {
  settings: WorkSettings;
  size: number;
}

/** What is in force: the kept settings, else the defaults. */
export function inForce(db: DatabaseSync): InForce {
  const settings =
    readState(db, "settings", settingsSchema) ?? defaultWorkSettings();
  return { settings, size: settings.units };
}

function sameSettings(a: WorkSettings, b: WorkSettings): boolean {
  return a.units === b.units && a.weights === b.weights;
}

/** Keeps `settings` for the processes that do not read the config. Inside a transaction. */
export function keepSettings(db: DatabaseSync, settings: WorkSettings): void {
  const kept = readState(db, "settings", settingsSchema);
  if (kept === undefined || !sameSettings(kept, settings))
    writeState(db, "settings", settings);
}

/** `limits.work` with its default size: one unit a core. */
export function settingsOf(work: {
  units?: number | undefined;
  weights: WorkSettings["weights"];
}): WorkSettings {
  return {
    units: work.units ?? defaultWorkSettings().units,
    weights: work.weights,
  };
}
