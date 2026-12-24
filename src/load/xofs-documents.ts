/**
 * Checks of `x-ofs.documents`, the files a leaf stage attaches to its task as documents
 * (docs/execution.md, docs/validation.md). The runtime reads them when a leaf stage
 * completes, whether an agent or a command (`x-ofs.run`) worked it; a stage that holds nested
 * stages never reaches that point.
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
  if (!isObject(stage["stages"])) return [];
  return [
    diag(
      "x-ofs/documents-on-scope-stage",
      "x-ofs.documents on a stage that holds nested stages: the runtime reads the files when a leaf stage's checks pass, which a stage holding a scope never does; declare them on a stage inside the scope",
      { file, pointer: pointer(stagePointer, KEY, "documents") },
    ),
  ];
}
