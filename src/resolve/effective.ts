/**
 * Builds the `EffectiveFactory` of a factory that uses no shared components.
 * Expects schema-valid `factory.yaml` and worker files.
 */
import type { Diagnostic, EffectiveFactory, EffectiveWorker, LoadedFactory } from '../model/types.js';
import { extensionFields, isObject, isString, stringList } from '../load/json.js';
import { repoIndex } from '../load/rules/repos.js';
import { normaliseScope } from './blueprint.js';
import { findUnresolvedReferences } from './extends.js';
import { loadPromptFile } from './prompt-file.js';
import { buildWorker, type CascadeOptions } from './workers.js';

export interface BuildOptions {
  /** Harness type that `model: <id>` shorthand selects. Default `claude-code`. */
  defaultHarnessType?: string;
}

export const DEFAULT_HARNESS_TYPE = 'claude-code';

export interface BuildResult {
  effective?: EffectiveFactory;
  diagnostics: Diagnostic[];
}

export function buildEffective(loaded: LoadedFactory, options: BuildOptions = {}): BuildResult {
  // Shared-component seam: M2 replaces this with a resolver.
  const unresolved = findUnresolvedReferences(loaded);
  if (unresolved.length > 0) return { diagnostics: unresolved };

  const cascade: CascadeOptions = { defaultHarnessType: options.defaultHarnessType ?? DEFAULT_HARNESS_TYPE };
  const diagnostics: Diagnostic[] = [];
  const factory = loaded.factory.data;
  const repos = repoIndex(factory);

  const workers: Record<string, EffectiveWorker> = {};
  for (const id of Object.keys(loaded.workers).sort()) {
    workers[id] = buildWorker(id, loaded.workers[id]!, factory, repos, cascade);
  }
  const foremen = Object.values(workers).filter((w) => w.role === 'foreman');

  const effective: EffectiveFactory = {
    root: loaded.root,
    name: String(factory.name),
    repositories: repos.repos,
    codeForges: stringList(factory.codeForges),
    workers,
    // checkEffective reports zero or several foremen; this is the first one, or ''.
    foreman: foremen[0]?.id ?? '',
    ext: extensionFields(factory),
    loaded,
    components: [],
  };
  if (isString(factory.description)) effective.description = factory.description;

  if (isObject(factory.blueprint)) {
    const file = loaded.factory.file;
    const root = normaliseScope('root', factory.blueprint, '/blueprint', {
      readPromptFile: (path, pointer) => loadPromptFile(loaded.root, path, file, pointer, diagnostics),
    });
    effective.blueprint = { root };
  }
  return { effective, diagnostics };
}
