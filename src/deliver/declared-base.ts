/** The branch a factory's own files say its tasks land on (`x-ofs.deliver.base`). */
import type { Scope } from "../model/types.js";
import { deliverSettings, rawDeliver } from "./settings.js";

/** The target branches the stages of a scope declare. */
function declaredBases(scope: Scope): string[] {
  return Object.values(scope.stages).flatMap((stage) => {
    const base = deliverSettings(rawDeliver(stage.ext), stage.name)?.base;
    const inside = stage.kind === "scope" ? declaredBases(stage.scope) : [];
    return base === undefined ? inside : [base, ...inside];
  });
}

/** The one branch the stages declare; undefined when they declare none, or do not agree on it. */
export function declaredBase(root: Scope | undefined): string | undefined {
  const declared = new Set(root === undefined ? [] : declaredBases(root));
  // Stages that name different branches do not say which one a task is for.
  return declared.size === 1 ? [...declared][0] : undefined;
}
