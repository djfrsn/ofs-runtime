/**
 * The control view of a factory: what a proposal must not change, as plain data, so the factory
 * before and after compare by deep equality; and a readable reason for each place where they
 * differ. Part of the loosening check (`loosen.ts`), which reads it.
 */
import { effectiveScorers } from "../measure/scorers.js";
import type {
  EffectiveFactory,
  JsonObject,
  Scope,
  Stage,
} from "../model/types.js";
import { mappingOf } from "../numbers/payload.js";
import type { Refusal } from "./loosen.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** An object that is not null and not an array (zod's test of an object is exactly that). */
export function isObject(v: unknown): v is JsonObject {
  return mappingOf(v) !== undefined;
}

export function xofs(ext: JsonObject): JsonObject {
  const x = ext["x-ofs"];
  return isObject(x) ? x : {};
}

/** A copy without the listed keys. */
export function omit(obj: JsonObject, keys: readonly string[]): JsonObject {
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(obj)) if (!keys.includes(k)) out[k] = v;
  return out;
}

/** Every stage by name (names are unique across scopes), with its scope path. */
export function stagesByName(f: EffectiveFactory): Map<string, Stage> {
  const out = new Map<string, Stage>();
  const walk = (scope: Scope) => {
    for (const stage of Object.values(scope.stages)) {
      out.set(stage.name, stage);
      if (stage.kind === "scope") walk(stage.scope);
    }
  };
  if (f.blueprint) walk(f.blueprint.root);
  return out;
}

// ---------------------------------------------------------------------------
// The control view: what must not change
// ---------------------------------------------------------------------------

const edgeView = (e: {
  to: string;
  when?: string;
  ext: JsonObject;
}): JsonObject => ({ to: e.to, when: e.when ?? null, ext: e.ext });

function stageView(stage: Stage, before: Stage | undefined): JsonObject {
  const x = { ...xofs(stage.ext) };
  const old = before ? xofs(before.ext) : {};
  // Compared on their own (directional rules) or free to change.
  const drop = ["checks", "maxAttempts", "maxVisits", "session"];
  // May be added where there was none.
  for (const key of ["outputSchema", "review", "proofPlan", "evidence"])
    if (old[key] === undefined) drop.push(key);
  // The rules of a review are its settings, also where only the text of their file changed.
  if (old["review"] !== undefined && stage.kind === "leaf")
    x["review"] = [x["review"] ?? null, stage.reviewRules ?? null];
  const view: JsonObject = {
    kind: stage.kind,
    worker: stage.worker,
    importedFrom: stage.importedFrom ?? null,
    to: stage.to.map(edgeView),
    "x-ofs": omit(x, drop),
  };
  if (stage.kind === "scope")
    view["scope"] = scopeView(
      stage.scope,
      before?.kind === "scope" ? before.scope : undefined,
    );
  return view;
}

function scopeView(scope: Scope, before: Scope | undefined): JsonObject {
  const stages: JsonObject = {};
  for (const [name, stage] of Object.entries(scope.stages))
    stages[name] = stageView(stage, before?.stages[name]);
  return {
    name: scope.name,
    worker: scope.worker,
    start: scope.start.map(edgeView),
    stages,
  };
}

/** What a worker must keep: everything but its prompt, description and harness adapter, model and reasoning level. */
function workerView(w: EffectiveFactory["workers"][string]) {
  return {
    harnessAuth: w.harness.auth ?? null,
    local: w.local,
    role: w.role,
    runner: w.runner ?? null,
    secrets: w.secrets,
    mcpServers: w.mcpServers,
    requiredRepos: w.requiredRepos,
    hooks: w.hooks,
    networkPolicy: w.networkPolicy ?? null,
    sharedBase: w.sharedBase ?? null,
    ext: w.ext,
  };
}

/** Loaded documents by name: each one's data and body. */
function docs(r: Record<string, { data: JsonObject; body?: string }>) {
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(r))
    out[k] = { data: v.data, body: v.body ?? null };
  return out;
}

function loadedView(f: EffectiveFactory): JsonObject {
  const benchmarks: JsonObject = {};
  for (const [slug, b] of Object.entries(f.loaded.benchmarks)) {
    const tasks: JsonObject = {};
    for (const [t, file] of Object.entries(b.tasks)) tasks[t] = file.data;
    benchmarks[slug] = { suite: b.suite.data, tasks };
  }
  return {
    scorers: docs(f.loaded.scorers),
    scorerDefaults: f.loaded.factory.data["scorerDefaults"] ?? null,
    benchmarks,
    automations: docs(f.loaded.automations),
    runners: docs(f.loaded.runners),
    webhooks: docs(f.loaded.webhooks),
  };
}

function factoryXofsView(x: JsonObject): JsonObject {
  const view = omit(x, ["permissions", "proof", "defaults"]);
  const defaults = isObject(x["defaults"]) ? x["defaults"] : {};
  view["defaults"] = omit(defaults, ["maxAttempts", "maxVisits"]);
  const proof = isObject(x["proof"]) ? x["proof"] : {};
  view["proof"] = omit(proof, ["allowUnproven", "mutation"]);
  return view;
}

/** `before`: the factory before the change (pass the same factory for the before view). */
export function controlView(
  f: EffectiveFactory,
  before: EffectiveFactory,
  workerIds: readonly string[],
) {
  const workers: Record<string, ReturnType<typeof workerView>> = {};
  for (const id of workerIds) {
    const w = f.workers[id];
    if (w) workers[id] = workerView(w);
  }
  return {
    name: f.name,
    repositories: f.repositories,
    codeForges: f.codeForges,
    foreman: f.foreman,
    components: f.components,
    "x-ofs": factoryXofsView(xofs(f.ext)),
    workers,
    blueprint: f.blueprint
      ? scopeView(f.blueprint.root, before.blueprint?.root)
      : null,
    // Every field of each scorer but its file.
    scorers: effectiveScorers(f).map(({ file: _file, ...scorer }) => scorer),
    loaded: loadedView(f),
  };
}

/** The stage a pointer of the blueprint view is in: the name after its last `stages`. */
function stageIn(parts: readonly string[]): string | undefined {
  const i = parts.lastIndexOf("stages");
  return i >= 0 ? parts[i + 1] : undefined;
}

/** A pointer under the factory's `x-ofs`. */
function describeFactoryXofs(
  parts: readonly string[],
  second: string | undefined,
  third: string | undefined,
): Refusal {
  if (second === "improve")
    return {
      rule: "improve",
      message:
        "changes the improve settings (x-ofs.improve): a proposal may not change its own thresholds",
    };
  if (second === "risk")
    return {
      rule: "risk",
      message:
        "changes the risk tier settings (x-ofs.risk): a proposal may not change how a review's risk is computed",
    };
  if (second === "sources")
    return {
      rule: "structure",
      message: "changes the component sources (x-ofs.sources)",
    };
  if (second === "proof")
    return {
      rule: "proof",
      message: `changes x-ofs.proof${third ? `.${third}` : ""}: a proposal may only turn allowUnproven off and mutation on`,
    };
  if (second === "defaults")
    return {
      rule: "structure",
      message: `changes x-ofs.defaults${third ? `.${third}` : ""}`,
    };
  return {
    rule: "structure",
    message: `changes x-ofs.${parts.slice(1).join(".")} of the factory`,
  };
}

/** A pointer under `loaded`: scorers, benchmarks and the other loaded documents. */
function describeLoaded(
  second: string | undefined,
  third: string | undefined,
): Refusal {
  if (second === "scorers" || second === "scorerDefaults")
    return {
      rule: "scorer",
      message: `changes ${second === "scorers" ? `scorers/${third ?? ""}` : "scorerDefaults"}: a proposal may not change how runs are judged`,
    };
  if (second === "benchmarks")
    return {
      rule: "benchmark",
      message: `changes the benchmark suite ${third ?? ""}: a proposal may not change its own test`,
    };
  return {
    rule: "structure",
    message: `changes ${second ?? ""}/${third ?? ""}`,
  };
}

/** Whether a worker field can widen what the worker can reach. */
function widensReach(field: string | undefined): boolean {
  return (
    field === "mcpServers" ||
    field === "secrets" ||
    field === "hooks" ||
    field === "networkPolicy" ||
    field === "runner" ||
    field === "requiredRepos" ||
    field === "harnessAuth"
  );
}

/** A pointer under `workers`. */
function describeWorker(
  parts: readonly string[],
  second: string | undefined,
): Refusal {
  const field = parts[2];
  if (
    field === "ext" &&
    (parts[3] === "x-role" || (parts[3] === "x-ofs" && parts[4] === "role"))
  ) {
    return {
      rule: "review",
      message: `changes the role of worker ${second ?? ""}: roles decide who reviews`,
    };
  }
  if (widensReach(field)) {
    return {
      rule: "permission",
      message: `changes ${field} of worker ${second ?? ""}: that can widen what the worker can reach`,
    };
  }
  return {
    rule: "worker",
    message: `changes ${field ?? "a field"} of worker ${second ?? ""}, which a proposal may not change`,
  };
}

/** A pointer under a stage's `x-ofs` in the blueprint view. */
function describeStageXofs(
  parts: readonly string[],
  stage: string | undefined,
): Refusal {
  const key = parts[parts.indexOf("x-ofs") + 1];
  if (key === "review")
    return {
      rule: "review",
      message: `removes or changes the review settings of stage ${stage ?? ""}`,
    };
  if (key === "proofPlan" || key === "evidence")
    return {
      rule: "proof",
      message: `removes or changes x-ofs.${key} of stage ${stage ?? ""}`,
    };
  if (key === "outputSchema")
    return {
      rule: "structure",
      message: `changes the output schema of stage ${stage ?? ""}: an existing schema may not change`,
    };
  return {
    rule: "structure",
    message: `changes x-ofs.${key ?? ""} of stage ${stage ?? ""}`,
  };
}

/** A pointer under `blueprint`. */
function describeBlueprint(parts: readonly string[]): Refusal {
  const stage = stageIn(parts);
  const last = parts[parts.length - 1];
  if (parts.includes("x-ofs")) {
    return describeStageXofs(parts, stage);
  }
  if (
    stage !== undefined &&
    parts[parts.lastIndexOf("stages") + 2] === undefined
  ) {
    return {
      rule: "structure",
      message: `adds or removes stage ${stage}: a proposal may change prompts and settings, not the blueprint's graph`,
    };
  }
  return {
    rule: "structure",
    message: `changes the blueprint's graph (${stage !== undefined ? `stage ${stage}, ` : ""}${last ?? ""}): a proposal may change prompts and settings, not the graph`,
  };
}

/** A readable reason for a pointer of the control view that changed. */
export function describePointer(ptr: string): Refusal {
  const parts = ptr
    .split("/")
    .slice(1)
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"));
  const [top, second, third] = parts;
  switch (top) {
    case "x-ofs":
      return describeFactoryXofs(parts, second, third);
    case "scorers":
      return {
        rule: "scorer",
        message:
          "changes a scorer or its threshold: a proposal may not change how runs are judged",
      };
    case "loaded":
      return describeLoaded(second, third);
    case "workers":
      return describeWorker(parts, second);
    case "blueprint":
      return describeBlueprint(parts);
    default:
      return {
        rule: "structure",
        message: `changes ${parts.join(".")}, which a proposal may not change`,
      };
  }
}
