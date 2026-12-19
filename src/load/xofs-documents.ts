/**
 * Checks of `x-ofs.documents`, the files a leaf stage attaches to its task as documents
 * (docs/execution.md, docs/validation.md). The runtime reads them after the stage's checks pass
 * and with the stage's commit, so only a stage that an agent works can carry them: neither a
 * stage that holds nested stages nor a command stage (`x-ofs.run`) ever reaches that point.
 */
import type { Diagnostic, JsonObject } from "../model/types.js";
import { diag } from "./codes.js";
import { isObject, pointer } from "./json.js";

const KEY = "x-ofs";

/** `x-ofs.documents` on one raw stage object. `stagePointer` points at the stage. */
export function checkStageDocuments(
  stage: JsonObject,
  file: string,
  stagePointer: string,
): Diagnostic[] {
  const x = stage[KEY];
  const documents = isObject(x) ? x["documents"] : undefined;
  if (!Array.isArray(documents) || documents.length === 0) return [];
  const at = pointer(stagePointer, KEY, "documents");
  const out: Diagnostic[] = [];
  if (isObject(stage["stages"])) {
    out.push(
      diag(
        "x-ofs/documents-on-scope-stage",
        "x-ofs.documents on a stage that holds nested stages: the runtime reads the files when a leaf stage's checks pass, which a stage holding a scope never does; declare them on a stage inside the scope",
        { file, pointer: at },
      ),
    );
  }
  if (isObject(x) && x["run"] !== undefined) {
    out.push(
      diag(
        "x-ofs/documents-with-run",
        "x-ofs.documents cannot be combined with x-ofs.run: a document is written by an agent of the stage, and a command stage runs no agent; a command that must leave a document writes it in a stage of its own",
        { file, pointer: at },
      ),
    );
  }
  return out;
}
