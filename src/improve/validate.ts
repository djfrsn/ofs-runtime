/** Factory-file rules of the improve settings, on the expanded factory (shared workers count). */
import { diag } from "../load/codes.js";
import type { Diagnostic, EffectiveFactory } from "../model/types.js";
import { improveSettings } from "./settings.js";

export function checkImproveRules(factory: EffectiveFactory): Diagnostic[] {
  const worker = improveSettings(factory.ext).worker;
  if (worker === undefined || worker in factory.workers) return [];
  return [
    diag(
      "x-ofs/unknown-improve-worker",
      `x-ofs.improve.worker names ${JSON.stringify(worker)}, which is not a worker of this factory`,
      {
        file: "factory.yaml",
        pointer: "/x-ofs/improve/worker",
      },
    ),
  ];
}
