/**
 * §4 inheritance cascade for local workers: `factory.yaml` (`workerDefaults`, plus the
 * factory-level `hooks` and `networkPolicy`) -> `workers/<name>/worker.md`.
 */
import type {
  EffectiveHarness,
  EffectiveWorker,
  Json,
  JsonObject,
  LoadedMarkdownFile,
  RepoRef,
} from "../model/types.js";
import {
  extensionFields,
  isObject,
  isString,
  objectList,
  stringList,
} from "../load/json.js";
import { matchRepo, type RepoIndex } from "../load/rules/repos.js";

export interface CascadeOptions {
  /** Harness type that `model: <id>` shorthand selects. */
  defaultHarnessType: string;
}

/** The harness from `workerDefaults` (exactly one of `model` or `harness`, per schema). */
export function defaultHarness(
  workerDefaults: JsonObject,
  options: CascadeOptions,
): EffectiveHarness {
  if (isString(workerDefaults["model"]))
    return { type: options.defaultHarnessType, model: workerDefaults["model"] };
  const h = isObject(workerDefaults["harness"])
    ? workerDefaults["harness"]
    : {};
  return applyHarnessOverride(
    { type: options.defaultHarnessType, model: "" },
    h,
  );
}

/**
 * Sparse harness override: omitted fields inherit; `null` on `type`/`model` inherits;
 * `null` or `""` on `reasoningLevel` and `null` on `auth` clear the inherited value.
 */
export function applyHarnessOverride(
  base: EffectiveHarness,
  override: JsonObject,
): EffectiveHarness {
  const next: EffectiveHarness = { ...base };
  if (isString(override["type"])) next.type = override["type"];
  if (isString(override["model"])) next.model = override["model"];
  if ("reasoningLevel" in override) {
    const level: Json | undefined = override["reasoningLevel"];
    if (isString(level) && level !== "") next.reasoningLevel = level;
    else delete next.reasoningLevel;
  }
  if ("auth" in override) {
    if (isObject(override["auth"])) next.auth = override["auth"];
    else delete next.auth;
  }
  return next;
}

/** Applies a worker's `model` / `harness` to the inherited harness. */
export function workerHarness(
  inherited: EffectiveHarness,
  worker: JsonObject,
  options: CascadeOptions,
): EffectiveHarness {
  // `model: <id>` selects <id> on the runtime's default harness; it replaces the inherited harness.
  if (isString(worker["model"]))
    return { type: options.defaultHarnessType, model: worker["model"] };
  if (isObject(worker["harness"]))
    return applyHarnessOverride(inherited, worker["harness"]);
  return { ...inherited };
}

export function resolveRequiredRepos(
  worker: JsonObject,
  repos: RepoIndex,
): RepoRef[] {
  return objectList(worker["requiredRepos"]).map((entry) => {
    const match = matchRepo(repos, entry);
    if (match.kind === "ok") return { ...match.repo };
    const ref: RepoRef = {
      owner: String(entry["owner"]),
      name: String(entry["name"]),
    };
    if (isString(entry["codeForge"])) ref.codeForge = entry["codeForge"];
    return ref;
  });
}

export function buildWorker(
  id: string,
  file: LoadedMarkdownFile,
  factory: JsonObject,
  repos: RepoIndex,
  options: CascadeOptions,
): EffectiveWorker {
  const defaults = isObject(factory["workerDefaults"])
    ? factory["workerDefaults"]
    : {};
  const w = file.data;

  const runner = isString(w["runner"])
    ? w["runner"]
    : isString(defaults["runner"])
      ? defaults["runner"]
      : undefined;
  const secrets = Array.isArray(w["secrets"])
    ? stringList(w["secrets"])
    : stringList(defaults["secrets"]);
  const mcpServers = isObject(w["mcpServers"])
    ? w["mcpServers"]
    : isObject(defaults["mcpServers"])
      ? defaults["mcpServers"]
      : {};
  // Hooks: the worker's list (or the workerDefaults list), then the factory-level list.
  const ownHooks = Array.isArray(w["hooks"])
    ? objectList(w["hooks"])
    : objectList(defaults["hooks"]);
  const hooks = [...ownHooks, ...objectList(factory["hooks"])];
  // networkPolicy: an object overrides; null or omitted inherits the factory-level policy.
  const networkPolicy = isObject(w["networkPolicy"])
    ? w["networkPolicy"]
    : isObject(factory["networkPolicy"])
      ? factory["networkPolicy"]
      : undefined;

  const worker: EffectiveWorker = {
    id,
    local: true,
    role: isString(w["workerRole"]) ? w["workerRole"] : "custom",
    prompt: file.body,
    harness: workerHarness(defaultHarness(defaults, options), w, options),
    secrets,
    mcpServers,
    requiredRepos: resolveRequiredRepos(w, repos),
    hooks,
    ext: extensionFields(w),
  };
  if (isString(w["description"])) worker.description = w["description"];
  if (runner !== undefined) worker.runner = runner;
  if (networkPolicy !== undefined) worker.networkPolicy = networkPolicy;
  return worker;
}
