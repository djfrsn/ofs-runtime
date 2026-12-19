/**
 * `x-ofs.improve` in factory.yaml: when a pattern of signals becomes a candidate, which worker's
 * harness runs the proposal session, and how many turns it gets. Read from the raw factory.yaml
 * mapping (so the report needs no resolution) or from an effective factory's `ext`.
 */
import type { JsonObject } from "../model/types.js";
import { fieldsOf, numberOf, textOf } from "../numbers/payload.js";

export interface ImproveSettings {
  /** A pattern is a candidate with at least this many signals ... */
  minSignals: number;
  /** ... from at least this many different tasks. */
  minTasks: number;
  /** The worker whose harness (adapter and model) runs the proposal session. Default: the foreman. */
  worker?: string;
  /** Turns of the proposal session: the first answer plus re-asks after a refusal. */
  maxTurns: number;
}

export const DEFAULT_IMPROVE: Readonly<Omit<ImproveSettings, "worker">> = {
  minSignals: 3,
  minTasks: 2,
  maxTurns: 3,
};

/** `v` when it is a whole number of at least 1; `fallback` otherwise. */
function positive(v: unknown, fallback: number): number {
  const n = numberOf(v);
  return n !== undefined && Number.isInteger(n) && n >= 1 ? n : fallback;
}

/** The improve settings of a factory, from factory.yaml's top-level mapping (or an effective factory's `ext`). */
export function improveSettings(factoryData: JsonObject): ImproveSettings {
  const raw = fieldsOf(fieldsOf(factoryData["x-ofs"])["improve"]);
  const out: ImproveSettings = {
    minSignals: positive(raw["minSignals"], DEFAULT_IMPROVE.minSignals),
    minTasks: positive(raw["minTasks"], DEFAULT_IMPROVE.minTasks),
    maxTurns: positive(raw["maxTurns"], DEFAULT_IMPROVE.maxTurns),
  };
  const worker = textOf(raw["worker"]);
  if (worker !== undefined && worker.trim() !== "") out.worker = worker;
  return out;
}

/** Whether a scorer's frontmatter opts in to the improve loop (`x-improve: true`). */
export function scorerOptsIn(scorerData: JsonObject): boolean {
  return scorerData["x-improve"] === true;
}
