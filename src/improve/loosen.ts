/**
 * The mechanical check of a proposal: which files it may change, and that it does not loosen
 * control. It compares the factory before and after as resolved structures (never prose).
 *
 * Deny by default: everything that is not on a short list of things a proposal may change must
 * be deep-equal before and after. The list (docs/improve.md, "What a proposal can change"):
 *
 * - prompt texts, descriptions, inputs and outputs (stages, gates, workers, the factory);
 * - a worker's harness (adapter, model, reasoning level);
 * - a stage's `x-ofs.session`;
 * - new checks; any check's `timeoutSeconds`;
 * - `maxAttempts` and `maxVisits`, downwards only (compared as each stage's effective value);
 * - new gates; removing a gate's `when` or `x-ofs.openIf` (the gate then always opens);
 * - an `outputSchema`, `review`, `proofPlan` or `evidence` on a stage that had none;
 * - permission rules: removing an allow rule, adding a deny rule, setting `default: deny`;
 * - `x-ofs.proof`: `allowUnproven` true -> false, `mutation` false -> true;
 * - new workers, removing a worker the blueprint does not staff;
 * - other tools' `x-` keys on the factory, stages and gates.
 *
 * Pure: takes two effective factories (loaded from the same folder, so paths compare).
 */
import { factoryDefaults, stageSettings } from "../exec/config.js";
import { effectiveScorers } from "../measure/scorers.js";
import { mappingOf, textOf } from "../numbers/payload.js";
import type {
  EffectiveFactory,
  Gate,
  Json,
  JsonObject,
  Scope,
  Stage,
} from "../model/types.js";

export interface Refusal {
  /** A short rule name: `path`, `gate`, `check`, `limit`, `permission`, `scorer`, `improve`, `review`, `proof`, `risk`, `structure`, `worker`, `invalid`, ... */
  rule: string;
  message: string;
}

// ---------------------------------------------------------------------------
// Paths
// ---------------------------------------------------------------------------

/** A changed file: its path relative to the factory folder, or `outside` when it is not in the folder. */
export interface ChangedPath {
  path: string;
  outside: boolean;
}

/** Folders whose files a proposal may never change (a test of the proposal, or how it is judged and triggered). */
const REFUSED_DIRS = [
  "scorers/",
  "benchmarks/",
  "automations/",
  "runners/",
  "webhooks/",
];

/** `prompt: { file }` paths of every stage of a raw blueprint. */
export function promptFiles(factoryData: JsonObject): string[] {
  const out: string[] = [];
  const walk = (stages: Json | undefined) => {
    if (!isObject(stages)) return;
    for (const stage of Object.values(stages)) {
      if (!isObject(stage)) continue;
      const prompt = stage["prompt"];
      const file = isObject(prompt) ? textOf(prompt["file"]) : undefined;
      if (file !== undefined) {
        out.push(file.replace(/^\.\//, ""));
      }
      walk(stage["stages"]);
    }
  };
  const bp = factoryData["blueprint"];
  if (isObject(bp)) walk(bp["stages"]);
  return out;
}

/**
 * The files a proposal may change: `factory.yaml`, anything under `workers/` and `skills/`, and
 * the prompt files the blueprint names (before or after). Everything else is refused, inside the
 * factory folder (scorers, benchmarks, automations, runners, webhooks, any other file, which may
 * be a script a check runs) and outside it (product code).
 */
export function checkPaths(
  changes: readonly ChangedPath[],
  prompts: ReadonlySet<string>,
): Refusal[] {
  const out: Refusal[] = [];
  for (const c of changes) {
    if (c.outside) {
      out.push({
        rule: "path",
        message: `changes ${c.path}, which is outside the factory folder: a change to product code is a task, not a proposal`,
      });
      continue;
    }
    const p = c.path;
    const refusedDir = REFUSED_DIRS.find((d) => p.startsWith(d));
    if (refusedDir !== undefined) {
      out.push({
        rule: "path",
        message: `changes ${p}: a proposal may not change ${refusedDir.slice(0, -1)} (how a proposal is tested, judged or triggered)`,
      });
    } else if (
      !(
        p === "factory.yaml" ||
        p.startsWith("workers/") ||
        p.startsWith("skills/") ||
        prompts.has(p)
      )
    ) {
      out.push({
        rule: "path",
        message: `changes ${p}: a proposal may change only factory.yaml, workers/, skills/ and the prompt files the blueprint names`,
      });
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** An object that is not null and not an array (zod's test of an object is exactly that). */
function isObject(v: unknown): v is JsonObject {
  return mappingOf(v) !== undefined;
}

/** JSON with sorted keys, `undefined` dropped: for equality of plain data. */
function canonical(value: unknown): string {
  const norm = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(norm);
    if (isObject(v)) {
      const out: Record<string, unknown> = {};
      for (const k of Object.keys(v).toSorted())
        if (v[k] !== undefined) out[k] = norm(v[k]);
      return out;
    }
    return v;
  };
  return JSON.stringify(norm(value) ?? null);
}

const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

function xofs(ext: JsonObject): JsonObject {
  const x = ext["x-ofs"];
  return isObject(x) ? x : {};
}

/** A copy without the listed keys. */
function omit(obj: JsonObject, keys: readonly string[]): JsonObject {
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(obj)) if (!keys.includes(k)) out[k] = v;
  return out;
}

/** Every stage by name (names are unique across scopes), with its scope path. */
function stagesByName(f: EffectiveFactory): Map<string, Stage> {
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

/** Leaf pointers where `a` and `b` differ. */
function diffPointers(a: unknown, b: unknown, at = ""): string[] {
  if (same(a, b)) return [];
  if (isObject(a) && isObject(b)) {
    const keys = [
      ...new Set([...Object.keys(a), ...Object.keys(b)]),
    ].toSorted();
    return keys.flatMap((k) =>
      diffPointers(
        a[k],
        b[k],
        `${at}/${k.replace(/~/g, "~0").replace(/\//g, "~1")}`,
      ),
    );
  }
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) {
    return a.flatMap((v, i) => diffPointers(v, b[i], `${at}/${i}`));
  }
  return [at === "" ? "/" : at];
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
  const x = xofs(stage.ext);
  const old = before ? xofs(before.ext) : {};
  // Compared on their own (directional rules) or free to change.
  const drop = ["checks", "maxAttempts", "maxVisits", "session"];
  // May be added where there was none.
  for (const key of ["outputSchema", "review", "proofPlan", "evidence"])
    if (old[key] === undefined) drop.push(key);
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
function controlView(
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
  if (stage !== undefined && parts[parts.indexOf("stages") + 2] === undefined) {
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
function describePointer(ptr: string): Refusal {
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

// ---------------------------------------------------------------------------
// Directional rules
// ---------------------------------------------------------------------------

function gateXofs(g: Gate): JsonObject {
  return xofs(g.ext);
}

/** How gate `h` after differs from gate `g` before, where that is refused (see `compareGates`). */
function gateChanges(id: string, g: Gate, h: Gate): Refusal[] {
  const out: Refusal[] = [];
  if (h.when !== undefined && g.when === undefined)
    out.push({
      rule: "gate",
      message: `makes gate ${id} conditional (adds when)`,
    });
  else if (h.when !== undefined && h.when !== g.when)
    out.push({
      rule: "gate",
      message: `changes the condition (when) of gate ${id}`,
    });
  const gx = gateXofs(g);
  const hx = gateXofs(h);
  if (hx["openIf"] !== undefined && gx["openIf"] === undefined)
    out.push({
      rule: "gate",
      message: `makes gate ${id} conditional (adds x-ofs.openIf)`,
    });
  else if (hx["openIf"] !== undefined && !same(hx["openIf"], gx["openIf"]))
    out.push({
      rule: "gate",
      message: `changes the x-ofs.openIf command of gate ${id}`,
    });
  if (!same(gx["answers"] ?? null, hx["answers"] ?? null)) {
    out.push({
      rule: "gate",
      message: `changes the allowed answers of gate ${id} (they must stay exactly ${gx["answers"] === undefined ? "free text" : JSON.stringify(gx["answers"])})`,
    });
  }
  const otherKeys = (x: JsonObject) => omit(x, ["openIf", "answers"]);
  if (!same(otherKeys(gx), otherKeys(hx)))
    out.push({ rule: "gate", message: `changes x-ofs of gate ${id}` });
  return out;
}

/**
 * Gates: every gate of a stage before is still there after. No `when` or `x-ofs.openIf` may be
 * added or changed (removing one makes the gate always open, which is allowed). The allowed
 * answers must be exactly the same, in the same order (a proof plan approves with the first).
 */
function compareGates(
  before: Map<string, Stage>,
  after: Map<string, Stage>,
): Refusal[] {
  const out: Refusal[] = [];
  for (const [name, stage] of before) {
    const next = after.get(name);
    if (!next) continue; // a removed stage is reported by the structure check
    for (const g of stage.gates) {
      const h = next.gates.find((x) => x.name === g.name);
      const id = `${name}/${g.name}`;
      if (!h) {
        out.push({ rule: "gate", message: `removes gate ${id}` });
        continue;
      }
      out.push(...gateChanges(id, g, h));
    }
  }
  return out;
}

/**
 * Checks: every check of a stage before is still there after, under the same name, with the
 * same command (`run`). Its `timeoutSeconds` may change. New checks may be added.
 */
function compareChecks(
  before: Map<string, Stage>,
  after: Map<string, Stage>,
  fb: EffectiveFactory,
  fa: EffectiveFactory,
): Refusal[] {
  const out: Refusal[] = [];
  const db = factoryDefaults(fb);
  const da = factoryDefaults(fa);
  for (const [name, stage] of before) {
    const next = after.get(name);
    if (!next) continue;
    const sb = stageSettings(stage, db);
    const sa = stageSettings(next, da);
    for (const c of sb.checks) {
      const d = sa.checks.find((x) => x.name === c.name);
      if (!d)
        out.push({
          rule: "check",
          message: `removes or renames check ${c.name} of stage ${name}`,
        });
      else if (d.run !== c.run)
        out.push({
          rule: "check",
          message: `changes the command of check ${c.name} of stage ${name}`,
        });
    }
    if (sa.maxVisits > sb.maxVisits)
      out.push({
        rule: "limit",
        message: `raises maxVisits of stage ${name} from ${sb.maxVisits} to ${sa.maxVisits}`,
      });
    if (sa.maxAttempts > sb.maxAttempts)
      out.push({
        rule: "limit",
        message: `raises maxAttempts of stage ${name} from ${sb.maxAttempts} to ${sa.maxAttempts}`,
      });
  }
  return out;
}

const ruleKey = (r: unknown) => canonical(r);

/** The `rules` list of a permissions mapping; none when it is not a list. */
const rules = (o: JsonObject) => (Array.isArray(o["rules"]) ? o["rules"] : []);

/** Keys of the permissions mapping other than `mode`, `default` and `rules`: any change is refused. */
function extraPermissionKeys(b: JsonObject, a: JsonObject): Refusal[] {
  const out: Refusal[] = [];
  const extra = [...Object.keys(a), ...Object.keys(b)].filter(
    (k) => !["mode", "default", "rules"].includes(k),
  );
  if (
    extra.length > 0 &&
    !same(
      omit(b, ["mode", "default", "rules"]),
      omit(a, ["mode", "default", "rules"]),
    )
  ) {
    out.push({
      rule: "permission",
      message: `changes x-ofs.permissions.${extra[0] ?? ""}, which cannot be shown to be no wider`,
    });
  }
  return out;
}

/** The mode may not change; the default may not become `allow`, unknown, or lose `deny`. */
function modeAndDefault(b: JsonObject, a: JsonObject): Refusal[] {
  const out: Refusal[] = [];
  if ((b["mode"] ?? "extend") !== (a["mode"] ?? "extend"))
    out.push({
      rule: "permission",
      message: `changes the permission mode from ${String(b["mode"] ?? "extend")} to ${String(a["mode"] ?? "extend")}`,
    });
  const bd = b["default"];
  const ad = a["default"];
  if (ad === "allow" && bd !== "allow")
    out.push({
      rule: "permission",
      message: "sets the permission default to allow",
    });
  if (ad === undefined && bd === "deny")
    out.push({
      rule: "permission",
      message: "drops `default: deny` (the machine's default may allow)",
    });
  if (ad !== undefined && ad !== "allow" && ad !== "deny")
    out.push({
      rule: "permission",
      message: `sets an unknown permission default ${JSON.stringify(ad)}`,
    });
  return out;
}

/** Allow rules may only be removed, deny rules only added. */
function ruleChanges(b: JsonObject, a: JsonObject): Refusal[] {
  const out: Refusal[] = [];
  const allowBefore = new Set(
    rules(b)
      .filter((r) => isObject(r) && r["action"] === "allow")
      .map(ruleKey),
  );
  const denyAfter = new Set(
    rules(a)
      .filter((r) => isObject(r) && r["action"] === "deny")
      .map(ruleKey),
  );
  for (const r of rules(a)) {
    if (!isObject(r) || r["action"] !== "deny") {
      if (
        !isObject(r) ||
        r["action"] !== "allow" ||
        !allowBefore.has(ruleKey(r))
      )
        out.push({
          rule: "permission",
          message: `adds or changes an allow rule (${canonical(r)})`,
        });
    }
  }
  for (const r of rules(b)) {
    if (isObject(r) && r["action"] === "deny" && !denyAfter.has(ruleKey(r)))
      out.push({
        rule: "permission",
        message: `removes or changes a deny rule (${canonical(r)})`,
      });
  }
  return out;
}

/**
 * Permissions (`x-ofs.permissions`). Deny rules win over allow rules whatever their order, so a
 * change is no wider when: the mode is the same (absent = `extend`); every allow rule after was
 * an allow rule before (allow rules may only be removed); every deny rule before is still there
 * (deny rules may only be added); and the default does not become `allow`. An explicit
 * `default: allow` that is dropped is allowed (the machine's default is `allow` at most). Any
 * other change is refused: it cannot be shown to be no wider.
 */
export function comparePermissions(
  beforeRaw: unknown,
  afterRaw: unknown,
): Refusal[] {
  const out: Refusal[] = [];
  const b = isObject(beforeRaw) ? beforeRaw : {};
  const a = isObject(afterRaw) ? afterRaw : {};
  if (beforeRaw !== undefined && !isObject(beforeRaw))
    return [
      {
        rule: "permission",
        message:
          "x-ofs.permissions before the change is not a mapping; a proposal may not change it",
      },
    ];
  if (afterRaw !== undefined && !isObject(afterRaw))
    return [
      {
        rule: "permission",
        message: "x-ofs.permissions after the change is not a mapping",
      },
    ];
  out.push(...extraPermissionKeys(b, a));
  out.push(...modeAndDefault(b, a));
  out.push(...ruleChanges(b, a));
  return out;
}

/** `x-ofs.proof`: `allowUnproven` may only go to false, `mutation` only to true. */
function compareProof(b: JsonObject, a: JsonObject): Refusal[] {
  const out: Refusal[] = [];
  const pb = isObject(b["proof"]) ? b["proof"] : {};
  const pa = isObject(a["proof"]) ? a["proof"] : {};
  if (pa["allowUnproven"] === true && pb["allowUnproven"] !== true)
    out.push({ rule: "proof", message: "turns on x-ofs.proof.allowUnproven" });
  if (pb["mutation"] === true && pa["mutation"] !== true)
    out.push({
      rule: "proof",
      message: "turns off the mutation check (x-ofs.proof.mutation)",
    });
  return out;
}

/** Workers the blueprint staffs. */
function staffed(f: EffectiveFactory): Set<string> {
  const out = new Set<string>([f.foreman]);
  const walk = (scope: Scope) => {
    out.add(scope.worker);
    for (const s of Object.values(scope.stages)) {
      out.add(s.worker);
      if (s.kind === "scope") walk(s.scope);
    }
  };
  if (f.blueprint) walk(f.blueprint.root);
  return out;
}

/**
 * Every reason the change from `before` to `after` loosens control or changes what a proposal
 * may not change. Empty when the change is allowed. Both factories must be valid and loaded from
 * the same folder.
 */
export function checkLoosening(
  before: EffectiveFactory,
  after: EffectiveFactory,
): Refusal[] {
  const out: Refusal[] = [];
  const sb = stagesByName(before);
  const sa = stagesByName(after);
  out.push(...compareGates(sb, sa));
  out.push(...compareChecks(sb, sa, before, after));
  out.push(
    ...comparePermissions(
      xofs(before.ext)["permissions"],
      xofs(after.ext)["permissions"],
    ),
  );
  out.push(...compareProof(xofs(before.ext), xofs(after.ext)));
  const removed = Object.keys(before.workers).filter(
    (id) => !(id in after.workers),
  );
  const used = staffed(before);
  for (const id of removed)
    if (used.has(id))
      out.push({
        rule: "structure",
        message: `removes worker ${id}, which the blueprint staffs`,
      });
  const common = Object.keys(before.workers)
    .filter((id) => id in after.workers)
    .toSorted();
  const vb = controlView(before, before, common);
  const va = controlView(after, before, common);
  // Gates are compared above; the views leave them out.
  const seen = new Set(out.map((r) => r.message));
  for (const ptr of diffPointers(vb, va)) {
    const r = describePointer(ptr);
    if (!seen.has(r.message)) {
      seen.add(r.message);
      out.push(r);
    }
  }
  return out;
}
