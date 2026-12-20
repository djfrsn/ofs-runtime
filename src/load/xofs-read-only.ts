/**
 * Checks of `x-ofs.readOnly`, a leaf stage whose turn may not change files (docs/execution.md,
 * docs/validation.md). The setting is held by the permission rules of the turn's kind and by the
 * guard by result, both of which need a turn: a stage that holds nested stages and a command stage
 * run none, so the setting there would be a silence rather than a rule.
 */
import type { Diagnostic, JsonObject } from "../model/types.js";
import { diag } from "./codes.js";
import { isObject, pointer } from "./json.js";

const KEY = "x-ofs";

/** `x-ofs.readOnly` on one raw stage object. `stagePointer` points at the stage. */
export function checkStageReadOnly(
  stage: JsonObject,
  file: string,
  stagePointer: string,
): Diagnostic[] {
  const x = isObject(stage[KEY]) ? stage[KEY] : {};
  if (x["readOnly"] !== true) return [];
  const at = pointer(stagePointer, KEY, "readOnly");
  const out: Diagnostic[] = [];
  if (isObject(stage["stages"])) {
    out.push(
      diag(
        "x-ofs/read-only-on-scope-stage",
        "x-ofs.readOnly on a stage that holds nested stages: only a leaf stage runs a turn of its own, so nothing would be held back; declare it on a stage inside the scope",
        { file, pointer: at },
      ),
    );
  }
  if (x["run"] !== undefined) {
    out.push(
      diag(
        "x-ofs/read-only-with-run",
        "x-ofs.readOnly cannot be combined with x-ofs.run: a command stage runs no agent turn, and its command is the factory author's own, not an agent's",
        { file, pointer: at },
      ),
    );
  }
  return out;
}
