/**
 * Builds the `EffectiveFactory`: resolves shared components through the configured
 * sources, applies the §4 cascade and expands the blueprint. Expects schema-valid
 * `factory.yaml` and worker files.
 */
import type {
  Diagnostic,
  EffectiveFactory,
  EffectiveWorker,
  LoadedFactory,
} from "../model/types.js";
import { diag } from "../load/codes.js";
import {
  entriesByKey,
  extensionFields,
  isObject,
  isString,
  stringList,
} from "../load/json.js";
import { repoIndex } from "../load/rules/repos.js";
import { loadReviewRules } from "../review/rules.js";
import { normaliseScope } from "./blueprint.js";
import {
  buildExtendingWorker,
  createResolver,
  expandBlueprint,
  markImported,
  ResolutionLog,
  type SharedContext,
  staffSharedWorkers,
} from "./extends.js";
import { loadPromptFile } from "./prompt-file.js";
import type { SourceOptions } from "./sources/index.js";
import { buildWorker, type CascadeOptions } from "./workers.js";

export interface BuildOptions extends SourceOptions {
  /** Harness type that `model: <id>` shorthand selects. Default `claude-code`. */
  defaultHarnessType?: string;
}

export const DEFAULT_HARNESS_TYPE = "claude-code";

export interface BuildResult {
  /** Absent when a shared component could not be resolved. */
  effective?: EffectiveFactory;
  diagnostics: Diagnostic[];
}

export function buildEffective(
  loaded: LoadedFactory,
  options: BuildOptions = {},
): BuildResult {
  const cascade: CascadeOptions = {
    defaultHarnessType: options.defaultHarnessType ?? DEFAULT_HARNESS_TYPE,
  };
  const diagnostics: Diagnostic[] = [];
  const factory = loaded.factory.data;
  const repos = repoIndex(factory);
  const log = new ResolutionLog();
  const ctx: SharedContext = {
    loaded,
    resolver: createResolver(loaded, options),
    repos,
    cascade,
    log,
  };

  const workers: Record<string, EffectiveWorker> = {};
  for (const [id, file] of entriesByKey(loaded.workers)) {
    const ref = file.data["extends"];
    const worker = isString(ref)
      ? buildExtendingWorker(id, ref, file, ctx)
      : buildWorker(id, file, factory, repos, cascade);
    if (worker) workers[id] = worker;
  }

  let blueprint: EffectiveFactory["blueprint"];
  const raw = factory["blueprint"];
  if (isObject(raw)) {
    const expanded = expandBlueprint(raw, ctx);
    if (expanded) {
      const file = loaded.factory.file;
      const root = normaliseScope("root", expanded.root, "/blueprint", {
        readPromptFile: (path, pointer) =>
          loadPromptFile(loaded.root, path, file, pointer, diagnostics),
        readReviewRules: (path, pointer) =>
          loadReviewRules(loaded.root, path, { file, pointer }, diagnostics),
      });
      markImported(root, expanded.origin);
      staffSharedWorkers(root, expanded, workers, ctx);
      // The `x-*` keys of this factory's own `blueprint` object: `x-ofs.finally` is read from
      // there, and a shared blueprint supplies stages, not the task's cleanup.
      blueprint = { root, ext: extensionFields(raw) };
    }
  }

  for (const warning of ctx.resolver.warnings())
    diagnostics.push(diag("extends/source-refresh-failed", warning));
  diagnostics.push(...log.diagnostics);
  if (log.failed) return { diagnostics };

  const sorted: Record<string, EffectiveWorker> = Object.fromEntries(
    entriesByKey(workers),
  );
  const foremen = Object.values(sorted).filter((w) => w.role === "foreman");

  const effective: EffectiveFactory = {
    root: loaded.root,
    name: String(factory["name"]),
    repositories: repos.repos,
    codeForges: stringList(factory["codeForges"]),
    workers: sorted,
    // checkEffective reports zero or several foremen; this is the first one, or ''.
    foreman: foremen[0]?.id ?? "",
    ext: extensionFields(factory),
    loaded,
    components: ctx.resolver.components(),
  };
  if (isString(factory["description"]))
    effective.description = factory["description"];
  if (blueprint) effective.blueprint = blueprint;
  return { effective, diagnostics };
}
