/**
 * `x-ofs.improve` in factory.yaml: when a pattern of signals becomes a candidate, which worker's
 * harness runs the proposal session, and how many turns it gets. Read from the raw factory.yaml
 * mapping (so the report needs no resolution) or from an effective factory's `ext`.
 */
import type { Json, JsonObject } from "../model/types.js";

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

function isObject(v: Json | undefined): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

const positive = (v: Json | undefined, fallback: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= 1 ? v : fallback;

/** The improve settings of a factory, from factory.yaml's top-level mapping (or an effective factory's `ext`). */
export function improveSettings(factoryData: JsonObject): ImproveSettings {
  const x = factoryData["x-ofs"];
  const raw = isObject(x) && isObject(x["improve"]) ? x["improve"] : {};
  const out: ImproveSettings = {
    minSignals: positive(raw["minSignals"], DEFAULT_IMPROVE.minSignals),
    minTasks: positive(raw["minTasks"], DEFAULT_IMPROVE.minTasks),
    maxTurns: positive(raw["maxTurns"], DEFAULT_IMPROVE.maxTurns),
  };
  if (typeof raw["worker"] === "string" && raw["worker"].trim() !== "")
    out.worker = raw["worker"];
  return out;
}

/** Whether a scorer's frontmatter opts in to the improve loop (`x-improve: true`). */
export function scorerOptsIn(scorerData: JsonObject): boolean {
  return scorerData["x-improve"] === true;
}
