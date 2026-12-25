/** What `ofs validate` says of improve settings that no longer do anything (docs/improve.md). */
import { diag } from "../load/codes.js";
import type { Diagnostic, EffectiveFactory } from "../model/types.js";
import { fieldsOf } from "../numbers/payload.js";

export function checkImproveRules(factory: EffectiveFactory): Diagnostic[] {
  const improve = fieldsOf(fieldsOf(factory.ext["x-ofs"])["improve"]);
  return ["worker", "maxTurns"]
    .filter((key) => improve[key] !== undefined)
    .map((key) =>
      diag(
        "x-ofs/unused-improve-setting",
        `x-ofs.improve.${key} does nothing any more: the stage with x-ofs.proposeChange names its worker and its limits; remove it`,
        { file: "factory.yaml", pointer: `/x-ofs/improve/${key}` },
      ),
    );
}
