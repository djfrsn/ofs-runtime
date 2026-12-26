/**
 * The ways a task can leave a stage, for the states a factory names (docs/execution.md, "States of
 * a task"): the targets of its edges, and where a person can let the work go on instead when one of
 * those has reached its visit limit (`x-ofs.atVisitLimit.accept`).
 */
import { z } from "zod";
import type { Scope, Stage } from "../model/types.js";

export interface StageWays {
  to: string[];
  /** Only by the answer `accept` at the visit limit of a target. */
  atLimit: string[];
}

/** Settings of another form have a diagnostic of their own; here they lead nowhere. */
const Limited = z.looseObject({
  "x-ofs": z.looseObject({
    atVisitLimit: z.looseObject({ accept: z.string() }),
  }),
});

function acceptOf(stage: Stage | undefined): string[] {
  const read = Limited.safeParse(stage?.ext);
  return read.success ? [read.data["x-ofs"].atVisitLimit.accept] : [];
}

/** The ways out of `stage`, a stage of `scope`. */
export function waysOut(scope: Scope, stage: Stage): StageWays {
  const to = [...new Set(stage.to.map((edge) => edge.to))];
  const accepted = to.flatMap((name) => acceptOf(scope.stages[name]));
  return {
    to,
    atLimit: [...new Set(accepted)].filter((name) => !to.includes(name)),
  };
}
