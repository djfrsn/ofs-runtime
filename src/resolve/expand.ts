/**
 * Expands shared blueprints (§5.3 "Extending a shared blueprint") at the level of raw
 * graphs: every `extends` (the blueprint root or an imported scope stage) is replaced by
 * an inline scope holding the imported graph, with the import's customisations applied.
 * The result is an ordinary inline graph that `normaliseScope` turns into a `Scope`.
 *
 * Imported leaf prompts are rendered last, so a customisation of an outer import can fill
 * the parameters of a stage supplied by a nested import.
 */
import type { Json, JsonObject } from "../model/types.js";
import { checkGateXOfs, checkStageXOfs } from "../load/xofs.js";
import { isObject, isString, pointer } from "../load/json.js";
import {
  type ComponentResolver,
  parseComponentPrompt,
  type SharedBlueprintDef,
} from "./components.js";
import { ResolveError } from "./errors.js";
import {
  checkParam,
  ParamError,
  type ParamValue,
  type ParsedPrompt,
  renderPrompt,
} from "./params.js";
import {
  parseSharedWorkerName,
  parseRef,
  sharedId,
  isSharedWorkerRef,
} from "./refs.js";
import { admits } from "./versions.js";

/** Keys of an import wrapper (or of `blueprint` with `extends`) that are consumed by expansion. */
const IMPORT_KEYS: ReadonlySet<string> = new Set([
  "extends",
  "params",
  "staffing",
  "workers",
  "gateOverrides",
]);

/** Where an authored reference lives in the factory, for diagnostics. */
export interface RefLocation {
  file: string;
  pointer: string;
}

interface ImportedLeaf {
  stage: JsonObject;
  template: ParsedPrompt;
  values: Map<string, ParamValue>;
}

/** A raw scope object whose shape `checkImportedScope` has checked. */
type ScopeGraph = JsonObject & {
  worker: string;
  start: JsonObject;
  stages: JsonObject;
};

/** The expanded graph of one import. */
interface Expansion {
  /** A raw scope object: `worker`, `start`, `stages`. */
  graph: ScopeGraph;
  /** Imported leaf stages by name (rendered at the end). */
  leaves: Map<string, ImportedLeaf>;
  /** Resolved reference (`warp/<name>@<version>`) of every stage the import supplies, by stage name. */
  origin: Map<string, string>;
}

export interface ExpandedGraph {
  /** The fully inline raw root scope. */
  root: JsonObject;
  /** Stage name -> resolved reference of the import that supplied it. */
  origin: Map<string, string>;
  /** Stage name -> location of the import that supplied it (for diagnostics on imported stages). */
  importedAt: Map<string, RefLocation>;
}

/** A local worker file, as far as `workers` replacements need it. */
interface LocalWorkerInfo {
  extends?: string;
}

export interface ExpandContext {
  resolver: ComponentResolver;
  /** Local workers by directory name. */
  localWorkers: Readonly<Record<string, LocalWorkerInfo>>;
  /** Reports an error at a location and continues. */
  report(error: ResolveError, at: RefLocation): void;
}

function fail(message: string): never {
  throw new ResolveError("extends/invalid-component", message);
}

/** Every stage object of a raw graph, depth first, with its scope. */
function stagesOf(
  scope: JsonObject,
): { name: string; stage: JsonObject; scope: JsonObject }[] {
  const out: { name: string; stage: JsonObject; scope: JsonObject }[] = [];
  const stages = scope["stages"];
  if (!isObject(stages)) return out;
  for (const [name, stage] of Object.entries(stages)) {
    if (!isObject(stage)) continue;
    out.push({ name, stage, scope });
    out.push(...stagesOf(stage));
  }
  return out;
}

/** Lenient shape check of an imported scope (the component is not an OFS document). */
function checkImportedScope(
  scope: JsonObject,
  where: string,
  isRoot: boolean,
): asserts scope is ScopeGraph {
  if (!isString(scope["worker"]) || scope["worker"].trim() === "")
    fail(
      `${where}: ${isRoot ? "the blueprint root" : "the scope"} needs a \`worker\``,
    );
  if (
    !isObject(scope["start"]) ||
    (!isString(scope["start"]["to"]) && !Array.isArray(scope["start"]["to"]))
  )
    fail(`${where}: needs \`start.to\``);
  if (!isObject(scope["stages"]) || Object.keys(scope["stages"]).length === 0)
    fail(`${where}: needs \`stages\``);
}

function checkImportedStage(
  name: string,
  stage: Json,
  where: string,
): asserts stage is JsonObject {
  if (!isObject(stage))
    fail(`${where}: stage ${JSON.stringify(name)} is not a mapping`);
  if (!isString(stage["to"]) && !Array.isArray(stage["to"]))
    fail(`${where}: stage ${JSON.stringify(name)} needs \`to\``);
  if (stage["gates"] !== undefined && !isObject(stage["gates"]))
    fail(
      `${where}: stage ${JSON.stringify(name)}: \`gates\` must be a mapping`,
    );
  if (isObject(stage["gates"])) {
    for (const [gate, value] of Object.entries(stage["gates"])) {
      if (
        !isObject(value) ||
        !isString(value["prompt"]) ||
        !isString(value["outputs"])
      )
        fail(
          `${where}: gate ${JSON.stringify(gate)} of stage ${JSON.stringify(name)} needs \`prompt\` and \`outputs\``,
        );
    }
  }
  if (isString(stage["extends"])) return;
  if (isObject(stage["stages"]))
    return checkImportedScope(
      stage,
      `${where}: stage ${JSON.stringify(name)}`,
      false,
    );
  if (!isString(stage["worker"]) || stage["worker"].trim() === "")
    fail(`${where}: stage ${JSON.stringify(name)} needs a \`worker\``);
  const prompt = stage["prompt"];
  if (!isString(prompt) && !(isObject(prompt) && isString(prompt["file"])))
    fail(
      `${where}: leaf stage ${JSON.stringify(name)} needs \`prompt\` (text or { file })`,
    );
}

/** Runs this runtime's `x-ofs` checks on an imported stage and its gates. */
function checkImportedXOfs(
  name: string,
  stage: JsonObject,
  where: string,
): void {
  const problems = checkStageXOfs(stage, "component", `/${name}`);
  if (isObject(stage["gates"])) {
    for (const [gate, value] of Object.entries(stage["gates"]))
      if (isObject(value))
        problems.push(
          ...checkGateXOfs(value, "component", `/${name}/gates/${gate}`),
        );
  }
  const first = problems.find((d) => d.severity === "error");
  if (first)
    fail(
      `${where}: stage ${JSON.stringify(name)}: x-ofs${first.pointer ? ` at ${first.pointer}` : ""}: ${first.message}`,
    );
}

/**
 * Runs the expansion of a reference that sits inside a component. Its errors are reported
 * at the factory's outermost reference, so pointer tokens below it are dropped and the
 * message names the component.
 */
function insideComponent<T>(component: string, fn: () => T): T {
  try {
    return fn();
  } catch (err) {
    if (err instanceof ResolveError && err.at.length > 0)
      throw new ResolveError(err.code, `${component}: ${err.message}`);
    throw err;
  }
}

function withoutImportKeys(stage: JsonObject): JsonObject {
  const out: JsonObject = {};
  for (const [key, value] of Object.entries(stage))
    if (!IMPORT_KEYS.has(key)) out[key] = value;
  return out;
}

export class BlueprintExpander {
  private readonly ctx: ExpandContext;

  constructor(ctx: ExpandContext) {
    this.ctx = ctx;
  }

  /**
   * Expands an inline or extending factory blueprint into a fully inline raw root scope.
   * Returns `undefined` when an error was reported.
   */
  expandFactory(
    blueprint: JsonObject,
    file: string,
  ): ExpandedGraph | undefined {
    const origin = new Map<string, string>();
    const importedAt = new Map<string, RefLocation>();
    const leaves = new Map<string, ImportedLeaf>();
    let failed = false;
    const run = <T>(at: RefLocation, fn: () => T): T | undefined => {
      try {
        return fn();
      } catch (err) {
        if (!(err instanceof ResolveError)) throw err;
        this.ctx.report(err, at);
        failed = true;
        return undefined;
      }
    };

    let root: JsonObject;
    const rootRef = blueprint["extends"];
    if (isString(rootRef)) {
      const at: RefLocation = { file, pointer: "/blueprint" };
      const exp = run(at, () => this.expandImport(rootRef, blueprint, []));
      if (!exp) return undefined;
      root = exp.graph;
      for (const [k, v] of exp.origin) {
        origin.set(k, v);
        importedAt.set(k, at);
      }
      for (const [k, v] of exp.leaves) leaves.set(k, v);
    } else {
      root = structuredClone(blueprint);
      // Local stage names (wrappers included), for collision checks against imports.
      const localNames = new Set(stagesOf(root).map((s) => s.name));
      const walk = (scope: JsonObject, scopePointer: string): void => {
        if (!isObject(scope["stages"])) return;
        for (const [name, stage] of Object.entries(scope["stages"])) {
          if (!isObject(stage)) continue;
          const stagePointer = pointer(scopePointer, "stages", name);
          const ref = stage["extends"];
          if (!isString(ref)) {
            walk(stage, stagePointer);
            continue;
          }
          const at: RefLocation = { file, pointer: stagePointer };
          const exp = run(at, () => this.expandImport(ref, stage, []));
          if (!exp) continue;
          const clean = run(at, () => {
            for (const imported of exp.origin.keys()) {
              if (localNames.has(imported))
                throw new ResolveError(
                  "extends/name-collision",
                  `stage ${JSON.stringify(imported)} supplied by ${exp.origin.get(imported)} collides with a local stage of the same name`,
                );
              // `origin` and `importedAt` are filled together, so both know the same stages.
              const earlier = importedAt.get(imported);
              if (earlier !== undefined)
                throw new ResolveError(
                  "extends/name-collision",
                  `stage ${JSON.stringify(imported)} supplied by ${exp.origin.get(imported)} is also supplied by ${origin.get(imported)} (imported at ${earlier.pointer})`,
                );
            }
            return true;
          });
          if (!clean) continue;
          scope["stages"][name] = {
            ...withoutImportKeys(stage),
            worker: exp.graph["worker"],
            start: exp.graph["start"],
            stages: exp.graph["stages"],
          };
          for (const [k, v] of exp.origin) {
            origin.set(k, v);
            importedAt.set(k, at);
          }
          for (const [k, v] of exp.leaves) leaves.set(k, v);
        }
      };
      walk(root, "/blueprint");
    }
    if (failed) return undefined;
    for (const leaf of leaves.values())
      leaf.stage["prompt"] = renderPrompt(leaf.template, leaf.values);
    return { root, origin, importedAt };
  }

  /**
   * Expands one `extends` (a blueprint reference plus the customisations on `customs`).
   * `stack` holds the versionless names of blueprints being expanded, for cycle detection.
   */
  private expandImport(
    ref: string,
    customs: JsonObject,
    stack: string[],
  ): Expansion {
    let def: SharedBlueprintDef;
    try {
      def = this.ctx.resolver.blueprint(ref);
    } catch (err) {
      if (err instanceof ResolveError && err.at.length === 0)
        throw new ResolveError(err.code, err.message, ["extends"]);
      throw err;
    }
    const name = sharedId(def.ref);
    if (stack.includes(name)) {
      throw new ResolveError(
        "extends/cycle",
        `cyclic extends chain: ${[...stack, name].join(" -> ")}`,
      );
    }
    const chain = [...stack, name];
    const where = `${def.resolved} (${def.source.description}: ${def.version.dir})`;
    const graph = structuredClone(def.graph);
    let exp: Expansion;
    if (isString(graph["extends"])) {
      // The component itself extends another blueprint at its root.
      const base = graph["extends"];
      exp = insideComponent(def.resolved, () =>
        this.expandImport(base, graph, chain),
      );
    } else {
      exp = this.expandComponentGraph(def, graph, chain, where);
    }
    this.customise(exp, customs, ref);
    return exp;
  }

  /** Expands a component's inline graph, including its own nested imports. */
  private expandComponentGraph(
    def: SharedBlueprintDef,
    graph: JsonObject,
    chain: string[],
    where: string,
  ): Expansion {
    checkImportedScope(graph, where, true);
    const leaves = new Map<string, ImportedLeaf>();
    const origin = new Map<string, string>();
    for (const { name } of stagesOf(graph)) origin.set(name, def.resolved);
    const visit = (stages: JsonObject, scopeWhere: string): void => {
      for (const [name, stage] of Object.entries(stages)) {
        checkImportedStage(name, stage, scopeWhere);
        checkImportedXOfs(name, stage, where);
        if (isString(stage["extends"])) {
          const nestedRef = stage["extends"];
          const nested = insideComponent(def.resolved, () =>
            this.expandImport(nestedRef, stage, chain),
          );
          for (const imported of nested.origin.keys()) {
            if (origin.has(imported) && origin.get(imported) === def.resolved) {
              throw new ResolveError(
                "extends/name-collision",
                `${def.resolved}: stage ${JSON.stringify(imported)} supplied by ${nested.origin.get(imported)} collides with a stage of ${def.resolved}`,
              );
            }
            if (origin.has(imported))
              throw new ResolveError(
                "extends/name-collision",
                `${def.resolved}: stage ${JSON.stringify(imported)} is supplied by two imports`,
              );
          }
          stages[name] = {
            ...withoutImportKeys(stage),
            worker: nested.graph["worker"],
            start: nested.graph["start"],
            stages: nested.graph["stages"],
          };
          for (const [k, v] of nested.origin) origin.set(k, v);
          for (const [k, v] of nested.leaves) leaves.set(k, v);
          continue;
        }
        if (isObject(stage["stages"])) {
          visit(
            stage["stages"],
            `${scopeWhere}: stage ${JSON.stringify(name)}`,
          );
          continue;
        }
        // checkImportedStage accepted only prompt text or `{ file: <path> }`.
        const prompt = stage["prompt"];
        const file = isObject(prompt) ? prompt["file"] : undefined;
        const text = isString(file) ? def.readFile(file) : String(prompt);
        const template = parseComponentPrompt(
          text,
          `${where}: stage ${JSON.stringify(name)}${isString(file) ? ` (${file})` : ""}`,
        );
        stage["prompt"] = "";
        leaves.set(name, { stage, template, values: new Map() });
      }
    };
    visit(graph["stages"], where);
    return {
      graph: {
        worker: graph["worker"],
        start: graph["start"],
        stages: graph["stages"],
      },
      leaves,
      origin,
    };
  }

  /** Applies `params`, `staffing`, `workers`, then `gateOverrides` to one import's graph. */
  private customise(exp: Expansion, customs: JsonObject, ref: string): void {
    const index = new Map(stagesOf(exp.graph).map((s) => [s.name, s.stage]));
    const unknownStage = (key: string, stage: string): ResolveError =>
      new ResolveError(
        "extends/unknown-stage",
        `${ref} supplies no stage named ${JSON.stringify(stage)}; its stages: ${[...index.keys()].join(", ")}`,
        [key, stage],
      );

    if (isObject(customs["params"])) {
      for (const [stage, params] of Object.entries(customs["params"])) {
        if (!index.has(stage)) throw unknownStage("params", stage);
        const leaf = exp.leaves.get(stage);
        if (!leaf)
          throw new ResolveError(
            "extends/unknown-stage",
            `stage ${JSON.stringify(stage)} of ${ref} has no prompt, so it has no parameters`,
            ["params", stage],
          );
        if (!isObject(params)) continue;
        for (const [param, value] of Object.entries(params)) {
          try {
            leaf.values.set(param, checkParam(leaf.template, param, value));
          } catch (err) {
            if (err instanceof ParamError)
              throw new ResolveError(
                err.code,
                `stage ${JSON.stringify(stage)} of ${ref}: ${err.message}`,
                ["params", stage, param],
              );
            throw err;
          }
        }
      }
    }

    if (isObject(customs["staffing"])) {
      for (const [stage, worker] of Object.entries(customs["staffing"])) {
        if (!isString(worker)) continue;
        if (stage === "foreman") {
          exp.graph["worker"] = worker;
          continue;
        }
        const target = index.get(stage);
        if (!target) throw unknownStage("staffing", stage);
        target["worker"] = worker;
      }
    }

    if (isObject(customs["workers"])) {
      for (const [sharedName, local] of Object.entries(customs["workers"])) {
        if (isString(local)) this.replaceWorker(exp, sharedName, local, ref);
      }
    }

    if (isObject(customs["gateOverrides"])) {
      for (const [stage, gates] of Object.entries(customs["gateOverrides"])) {
        const target = index.get(stage);
        if (!target) throw unknownStage("gateOverrides", stage);
        if (isObject(gates)) applyGateOverrides(target, stage, gates, ref);
      }
    }
  }

  /** `workers.<shared-worker-name>: <local>`: replaces every use of the shared worker in this import. */
  private replaceWorker(
    exp: Expansion,
    key: string,
    local: string,
    ref: string,
  ): void {
    const at = ["workers", key];
    const name = parseSharedWorkerName(key);
    if (name === undefined)
      throw new ResolveError(
        "extends/unknown-worker",
        `${JSON.stringify(key)} is not a shared worker name (warp/<roster>/<name>)`,
        at,
      );
    const holders: JsonObject[] = [
      exp.graph,
      ...stagesOf(exp.graph).map((s) => s.stage),
    ];
    const uses = holders.flatMap((holder) => {
      const worker = holder["worker"];
      return isString(worker) &&
        isSharedWorkerRef(worker) &&
        parseRef(worker, "worker").name === name
        ? [{ holder, worker }]
        : [];
    });
    if (uses.length === 0)
      throw new ResolveError(
        "extends/unknown-worker",
        `${ref} does not use the shared worker ${key}`,
        at,
      );
    const info = this.ctx.localWorkers[local];
    if (!info)
      throw new ResolveError(
        "extends/unknown-worker",
        `no local worker workers/${local}/worker.md to replace ${key}`,
        at,
      );
    if (
      info.extends === undefined ||
      parseRef(info.extends, "worker").name !== name
    ) {
      throw new ResolveError(
        "extends/replacement-mismatch",
        `local worker ${JSON.stringify(local)} must extend ${key} to replace it${info.extends ? ` (it extends ${info.extends})` : ""}`,
        at,
      );
    }
    const selector = parseRef(info.extends, "worker").selector;
    for (const raw of new Set(uses.map((use) => use.worker))) {
      const selected = this.ctx.resolver.resolve(raw, "worker");
      if (!admits(selector, selected.version.version, selected.available)) {
        throw new ResolveError(
          "extends/replacement-version",
          `${ref} selects ${selected.resolved} (from ${raw}), which local worker ${JSON.stringify(local)} does not accept (extends ${info.extends})`,
          at,
        );
      }
    }
    for (const { holder } of uses) holder["worker"] = local;
  }
}

/** `gateOverrides.<stage>`: patch, remove (`null`) or add gates. */
function applyGateOverrides(
  stage: JsonObject,
  stageName: string,
  overrides: JsonObject,
  ref: string,
): void {
  const gates: JsonObject = isObject(stage["gates"]) ? stage["gates"] : {};
  for (const [gate, patch] of Object.entries(overrides)) {
    const at = ["gateOverrides", stageName, gate];
    const existing = gates[gate];
    if (patch === null) {
      if (!isObject(existing))
        throw new ResolveError(
          "extends/unknown-gate",
          `stage ${JSON.stringify(stageName)} of ${ref} has no gate ${JSON.stringify(gate)} to remove`,
          at,
        );
      delete gates[gate];
      continue;
    }
    if (!isObject(patch)) continue;
    let target: JsonObject;
    if (isObject(existing)) {
      target = existing;
    } else {
      if (!isString(patch["prompt"]) || !isString(patch["outputs"])) {
        throw new ResolveError(
          "extends/invalid-gate-override",
          `stage ${JSON.stringify(stageName)} of ${ref} has no gate ${JSON.stringify(gate)}; to add one, supply both \`prompt\` and \`outputs\``,
          at,
        );
      }
      target = {};
      gates[gate] = target;
    }
    if ("when" in patch) {
      if (isString(patch["when"]) && patch["when"].trim() !== "")
        target["when"] = patch["when"];
      else delete target["when"];
    }
    if (isString(patch["prompt"])) target["prompt"] = patch["prompt"];
    if (isString(patch["outputs"])) target["outputs"] = patch["outputs"];
  }
  if (Object.keys(gates).length > 0) stage["gates"] = gates;
  else delete stage["gates"];
}
