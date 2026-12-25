/**
 * `x-ofs.improve` in factory.yaml: when a pattern of signals becomes a candidate. Read from the raw factory.yaml
 * mapping (so the report needs no resolution) or from an effective factory's `ext`.
 */
import type { JsonObject } from "../model/types.js";
import { fieldsOf, numberOf } from "../numbers/payload.js";

export interface ImproveSettings {
  /** A pattern is a candidate with at least this many signals ... */
  minSignals: number;
  /** ... from at least this many different tasks. */
  minTasks: number;
}

export const DEFAULT_IMPROVE: Readonly<ImproveSettings> = {
  minSignals: 3,
  minTasks: 2,
};

/** `v` when it is a whole number of at least 1; `fallback` otherwise. */
function positive(v: unknown, fallback: number): number {
  const n = numberOf(v);
  return n !== undefined && Number.isInteger(n) && n >= 1 ? n : fallback;
}

/** The improve settings of a factory, from factory.yaml's top-level mapping (or an effective factory's `ext`). */
export function improveSettings(factoryData: JsonObject): ImproveSettings {
  const raw = fieldsOf(fieldsOf(factoryData["x-ofs"])["improve"]);
  return {
    minSignals: positive(raw["minSignals"], DEFAULT_IMPROVE.minSignals),
    minTasks: positive(raw["minTasks"], DEFAULT_IMPROVE.minTasks),
  };
}

/** Whether a scorer's frontmatter opts in to the improve loop (`x-improve: true`). */
export function scorerOptsIn(scorerData: JsonObject): boolean {
  return scorerData["x-improve"] === true;
}
