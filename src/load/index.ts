/**
 * Public API of the load layer:
 *   loadFactory      parse the tree (SPEC §2–3)
 *   validateFactory  load -> schema -> invariants -> buildEffective -> checkEffective
 */
import type {
  Diagnostic,
  EffectiveFactory,
  LoadedFactory,
} from "../model/types.js";
import { checkEffective } from "../resolve/check.js";
import { type BuildOptions, buildEffective } from "../resolve/effective.js";
import { checkWorkerIcons } from "../resolve/worker-icon.js";
import { sortDiagnostics } from "./diagnostics.js";
import { type FactoryTree, readFactoryTree } from "./loader.js";
import { checkInvariants } from "./rules/index.js";
import { checkSchemas } from "./schema-check.js";
import { hasErrors } from "./codes.js";
import { checkReviewRules } from "../review/validate.js";
import { checkImproveRules } from "../improve/validate.js";
import { checkRemovedSettings } from "./xofs-removed.js";

export interface LoadFactoryResult {
  /** Present when `factory.yaml` was read and parsed. Documents are not yet schema-checked. */
  loaded?: LoadedFactory;
  diagnostics: Diagnostic[];
}

export type ValidateOptions = BuildOptions;

export interface ValidateResult {
  loaded?: LoadedFactory;
  /** Present only when the factory is valid (no error diagnostics). */
  effective?: EffectiveFactory;
  /** Sorted; the factory is valid when none has severity `error`. */
  diagnostics: Diagnostic[];
}

/** Reads and parses a factory tree. Never throws for a malformed factory. */
export async function loadFactory(root: string): Promise<LoadFactoryResult> {
  const { loaded, diagnostics } = readFactoryTree(root);
  const result: LoadFactoryResult = {
    diagnostics: sortDiagnostics(diagnostics),
  };
  if (loaded) result.loaded = loaded;
  return result;
}

/** The effective factory needs a valid factory.yaml and every worker file parsed and valid. */
function canBuildEffective(
  tree: FactoryTree,
  invalid: ReadonlySet<string>,
): boolean {
  if (!tree.factory || invalid.has(tree.factory.file)) return false;
  for (const name of tree.present.workers) {
    const worker = tree.workers[name];
    if (!worker || invalid.has(worker.file)) return false;
  }
  return true;
}

/** Validates a factory directory and, when possible, builds its effective factory. */
export async function validateFactory(
  root: string,
  options: ValidateOptions = {},
): Promise<ValidateResult> {
  const { loaded, tree, diagnostics } = readFactoryTree(root);
  const schema = checkSchemas(tree);
  diagnostics.push(...schema.diagnostics);
  if (tree.factory)
    diagnostics.push(...checkInvariants(tree, schema.invalidFiles));

  const result: ValidateResult = { diagnostics: [] };
  if (loaded) {
    result.loaded = loaded;
    if (canBuildEffective(tree, schema.invalidFiles)) {
      const built = buildEffective(loaded, options);
      diagnostics.push(...built.diagnostics);
      if (built.effective) {
        diagnostics.push(...checkEffective(built.effective));
        diagnostics.push(...checkReviewRules(built.effective));
        diagnostics.push(...checkWorkerIcons(built.effective));
        diagnostics.push(...checkImproveRules(built.effective));
        diagnostics.push(...checkRemovedSettings(built.effective));
        // Hand out an effective factory only for a valid factory, so no caller runs a broken one.
        if (!hasErrors(diagnostics)) result.effective = built.effective;
      }
    }
  }
  result.diagnostics = sortDiagnostics(diagnostics);
  return result;
}
