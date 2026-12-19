import type { JsonObject } from "../model/types.js";
import { isObject, pointer } from "./json.js";

export interface RawStageVisit {
  name: string;
  stage: JsonObject;
  /** Pointer of the stage object inside its document. */
  pointer: string;
  /** Names of the enclosing scope stages, outermost first (empty for root stages). */
  path: string[];
}

/**
 * Visits every stage object of a raw (unvalidated) blueprint, depth first in declaration
 * order. Non-object values are skipped.
 */
export function walkRawStages(
  blueprint: unknown,
  blueprintPointer: string,
  visit: (v: RawStageVisit) => void,
): void {
  const walk = (
    scope: JsonObject,
    scopePointer: string,
    path: string[],
  ): void => {
    const stages = scope["stages"];
    if (!isObject(stages)) return;
    for (const [name, stage] of Object.entries(stages)) {
      if (!isObject(stage)) continue;
      const at = pointer(scopePointer, "stages", name);
      visit({ name, stage, pointer: at, path });
      walk(stage, at, [...path, name]);
    }
  };
  if (isObject(blueprint)) walk(blueprint, blueprintPointer, []);
}
