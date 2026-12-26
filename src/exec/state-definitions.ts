/**
 * The states a factory names (`x-ofs.states`), read from its file. Apart from `task-states.ts`, so
 * that a command that only reads a log loads nothing that reads a factory.
 */
import { isObject, isString, objectList, stringList } from "../load/json.js";
import type { Json, JsonObject } from "../model/types.js";
import type { StageEntry, StateDefinition } from "./task-states.js";

const MARK_LISTS = ["marks", "personMarks"] as const;

/** The stages of a state, each a name or a `{ stage, to }` in the file; what is neither is passed over. */
export function stageEntries(value: Json | undefined): StageEntry[] {
  return (Array.isArray(value) ? value : []).flatMap((entry): StageEntry[] => {
    if (isString(entry)) return [{ stage: entry }];
    if (!isObject(entry) || !isString(entry["stage"])) return [];
    return [{ stage: entry["stage"], to: stringList(entry["to"]) }];
  });
}

/** The states in the factory's order; empty when it names none. */
export function statesOf(ext: JsonObject): StateDefinition[] {
  const settings = ext["x-ofs"];
  if (!isObject(settings)) return [];
  return objectList(settings["states"]).flatMap((entry) => {
    const { name } = entry;
    if (!isString(name)) return [];
    const state: StateDefinition = { name };
    const stages = stageEntries(entry["stages"]);
    if (stages.length > 0) state.stages = stages;
    for (const key of MARK_LISTS) {
      const parts = stringList(entry[key]);
      if (parts.length > 0) state[key] = parts;
    }
    return [state];
  });
}

/** The states as an event records them; undefined for a factory that names none. */
export function recordedStates(ext: JsonObject): StateDefinition[] | undefined {
  const states = statesOf(ext);
  return states.length > 0 ? states : undefined;
}
