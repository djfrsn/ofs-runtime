/**
 * The shared-component seam (§4.1). Resolves every authored reference through the
 * configured component sources: local workers that `extends` a shared worker, the
 * blueprint's `extends` (root and imported scopes), and shared workers staffed directly.
 * "A runtime MUST report an error if it cannot resolve an authored reference, not
 * silently omit the component."
 */
import type {
  Diagnostic,
  EffectiveWorker,
  JsonObject,
  LoadedFactory,
  LoadedMarkdownFile,
  Scope,
} from "../model/types.js";
import { walkRawStages } from "../load/blueprint-walk.js";
import { CODES, diag } from "../load/codes.js";
import { isObject, isString, pointer } from "../load/json.js";
import type { RepoIndex } from "../load/rules/repos.js";
import { ComponentResolver } from "./components.js";
import { ResolveError } from "./errors.js";
import {
  BlueprintExpander,
  type ExpandedGraph,
  type RefLocation,
} from "./expand.js";
import { isSharedWorkerRef } from "./refs.js";
import { buildSharedWorker } from "./shared-worker.js";
import { openSources, type SourceOptions } from "./sources/index.js";
import type { CascadeOptions } from "./workers.js";

export { isSharedWorkerRef } from "./refs.js";

export interface SharedReference {
  kind:
    | "worker-extends"
    | "blueprint-extends"
    | "stage-extends"
    | "shared-worker";
  ref: string;
  file: string;
  pointer: string;
}

/** Every shared-component reference authored in the factory, in a stable order. */
export function findSharedReferences(loaded: LoadedFactory): SharedReference[] {
  const refs: SharedReference[] = [];
  for (const name of Object.keys(loaded.workers).sort()) {
    const worker = loaded.workers[name]!;
    if (isString(worker.data["extends"]))
      refs.push({
        kind: "worker-extends",
        ref: worker.data["extends"],
        file: worker.file,
        pointer: "/extends",
      });
  }
  const file = loaded.factory.file;
  const blueprint = loaded.factory.data["blueprint"];
  if (isObject(blueprint)) {
    if (isString(blueprint["extends"]))
      refs.push({
        kind: "blueprint-extends",
        ref: blueprint["extends"],
        file,
        pointer: "/blueprint/extends",
      });
    if (isString(blueprint["worker"]) && isSharedWorkerRef(blueprint["worker"]))
      refs.push({
        kind: "shared-worker",
        ref: blueprint["worker"],
        file,
        pointer: "/blueprint/worker",
      });
    walkRawStages(blueprint, "/blueprint", ({ stage, pointer }) => {
      if (isString(stage["extends"]))
        refs.push({
          kind: "stage-extends",
          ref: stage["extends"],
          file,
          pointer: `${pointer}/extends`,
        });
      if (isString(stage["worker"]) && isSharedWorkerRef(stage["worker"]))
        refs.push({
          kind: "shared-worker",
          ref: stage["worker"],
          file,
          pointer: `${pointer}/worker`,
        });
    });
  }
  return refs;
}

/** Collects resolution diagnostics; resolution failed when one of them is an error. */
export class ResolutionLog {
  readonly diagnostics: Diagnostic[] = [];
  failed = false;

  report(err: ResolveError, at: RefLocation): void {
    const p = pointer(at.pointer, ...err.at);
    this.diagnostics.push(
      diag(
        err.code,
        err.message,
        p === "" ? { file: at.file } : { file: at.file, pointer: p },
      ),
    );
    if (CODES[err.code].severity === "error") this.failed = true;
  }

  /** Runs `fn`, reporting a `ResolveError` at `at`. */
  attempt<T>(at: RefLocation, fn: () => T): T | undefined {
    try {
      return fn();
    } catch (err) {
      if (!(err instanceof ResolveError)) throw err;
      this.report(err, at);
      return undefined;
    }
  }
}

/** Runs `fn`, adding `tokens` in front of the pointer of a `ResolveError` it throws. */
function below<T>(tokens: string[], fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof ResolveError && err.at.length === 0)
      throw new ResolveError(err.code, err.message, tokens);
    throw err;
  }
}

export interface SharedContext {
  loaded: LoadedFactory;
  resolver: ComponentResolver;
  repos: RepoIndex;
  cascade: CascadeOptions;
  log: ResolutionLog;
}

export function createResolver(
  loaded: LoadedFactory,
  options: SourceOptions,
): ComponentResolver {
  return new ComponentResolver(openSources(loaded, options));
}

/** A local worker that declares `extends`: its effective worker, or `undefined` after an error. */
export function buildExtendingWorker(
  id: string,
  file: LoadedMarkdownFile,
  ctx: SharedContext,
): EffectiveWorker | undefined {
  const ref = file.data["extends"] as string;
  return ctx.log.attempt({ file: file.file, pointer: "" }, () => {
    const def = below(["extends"], () => ctx.resolver.worker(ref));
    return buildSharedWorker(
      id,
      def,
      file,
      ctx.loaded.factory.data,
      ctx.repos,
      ctx.cascade,
    );
  });
}

/** Expands the factory blueprint's imports into a fully inline raw graph. */
export function expandBlueprint(
  blueprint: JsonObject,
  ctx: SharedContext,
): ExpandedGraph | undefined {
  const localWorkers: Record<string, { extends?: string }> = {};
  for (const [name, worker] of Object.entries(ctx.loaded.workers)) {
    localWorkers[name] = isString(worker.data["extends"])
      ? { extends: worker.data["extends"] }
      : {};
  }
  const expander = new BlueprintExpander({
    resolver: ctx.resolver,
    localWorkers,
    report: (err, at) => ctx.log.report(err, at),
  });
  return expander.expandFactory(blueprint, ctx.loaded.factory.file);
}

/**
 * Replaces shared worker references (`warp/<roster>/<name>@<selector>`) in the expanded
 * graph by the versionless id of an effective shared worker, creating it on first use.
 * A shared foreman that does not drive the root scope acts as an ordinary worker.
 */
export function staffSharedWorkers(
  root: Scope,
  expanded: ExpandedGraph,
  workers: Record<string, EffectiveWorker>,
  ctx: SharedContext,
): void {
  const file = ctx.loaded.factory.file;
  const rootExtends =
    isObject(ctx.loaded.factory.data["blueprint"]) &&
    isString(ctx.loaded.factory.data["blueprint"]["extends"]);
  const versions = new Map<string, string>();

  const staff = (value: string, at: RefLocation): string => {
    if (!isSharedWorkerRef(value)) return value;
    const id = ctx.log.attempt(at, () => {
      const def = ctx.resolver.worker(value);
      const seen = versions.get(def.id);
      if (seen !== undefined && seen !== def.resolved) {
        throw new ResolveError(
          "extends/version-conflict",
          `${value} resolves to ${def.resolved}, but ${def.id} is already used as ${seen}; effective worker ids are versionless, so one factory uses one version of a shared worker`,
        );
      }
      versions.set(def.id, def.resolved);
      if (!workers[def.id])
        workers[def.id] = buildSharedWorker(
          def.id,
          def,
          undefined,
          ctx.loaded.factory.data,
          ctx.repos,
          ctx.cascade,
        );
      return def.id;
    });
    return id ?? value;
  };

  const locate = (name: string, localPointer: string): RefLocation =>
    expanded.importedAt.get(name) ?? { file, pointer: localPointer };
  const walk = (scope: Scope, scopePointer: string): void => {
    for (const stage of Object.values(scope.stages)) {
      const stagePointer = pointer(scopePointer, "stages", stage.name);
      const at = expanded.importedAt.has(stage.name)
        ? locate(stage.name, stagePointer)
        : { file, pointer: pointer(stagePointer, "worker") };
      stage.worker = staff(stage.worker, at);
      if (stage.kind === "scope") {
        stage.scope.worker = stage.worker;
        walk(stage.scope, stagePointer);
      }
    }
  };
  root.worker = staff(root.worker, {
    file,
    pointer: rootExtends ? "/blueprint" : "/blueprint/worker",
  });
  walk(root, "/blueprint");

  // "A Warp hosted foreman used only to drive imported scopes acts as an ordinary worker in
  // those scopes": a foreman role that comes from a shared base (directly staffed, or
  // inherited by a local extension that does not set workerRole) counts only at the root.
  for (const worker of Object.values(workers)) {
    if (
      worker.role !== "foreman" ||
      worker.id === root.worker ||
      worker.sharedBase === undefined
    )
      continue;
    const file = ctx.loaded.workers[worker.id];
    if (!worker.local || (file !== undefined && !("workerRole" in file.data)))
      worker.role = "custom";
  }
}

/** Marks stages supplied by imports with the resolved reference they came from. */
export function markImported(
  scope: Scope,
  origin: ReadonlyMap<string, string>,
): void {
  for (const stage of Object.values(scope.stages)) {
    const from = origin.get(stage.name);
    if (from !== undefined) stage.importedFrom = from;
    if (stage.kind === "scope") markImported(stage.scope, origin);
  }
}
