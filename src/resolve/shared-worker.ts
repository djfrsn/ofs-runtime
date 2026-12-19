/**
 * Effective workers built on a shared worker (§5.2 "Extending a shared worker").
 *
 * Cascade: `workerDefaults` -> shared base -> local frontmatter. Local fields replace base
 * fields; `harness` merges by field, and a changed `type` discards the base's harness
 * settings; `model` replaces the base's `harness` and `harness` replaces the base's
 * `model`. `params` fill the base prompt's parameters; a non-empty body fills its
 * `additional_instructions` slot.
 *
 * "Using components or setting parameters does not grant access to repositories,
 * credentials, or integrations. Effective workers run under the consuming Factory's
 * permissions." (§4.1) So the base supplies only the prompt, description, role, model and
 * harness selection (without `auth`) and `x-` fields. Access and environment come from the
 * consuming factory alone: `runner`, `secrets`, `mcpServers`, `requiredRepos`,
 * `networkPolicy`, `hooks` and `harness.auth` are never inherited from the base.
 */
import type {
  EffectiveHarness,
  EffectiveWorker,
  JsonObject,
  LoadedMarkdownFile,
} from "../model/types.js";
import {
  extensionFields,
  isObject,
  isString,
  objectList,
  stringList,
} from "../load/json.js";
import type { RepoIndex } from "../load/rules/repos.js";
import type { SharedWorkerDef } from "./components.js";
import { ResolveError } from "./errors.js";
import {
  checkParam,
  ParamError,
  type ParamValue,
  renderPrompt,
} from "./params.js";
import {
  applyHarnessOverride,
  type CascadeOptions,
  defaultHarness,
  resolveRequiredRepos,
  workerHarness,
} from "./workers.js";

/** The slot a local worker's Markdown body fills. */
const BODY_SLOT = "additional_instructions";

/** `workerRole` when the component declares one, else `agentType` (`FOREMAN` -> `foreman`), else `custom`. */
function sharedRole(data: JsonObject): string {
  if (isString(data["workerRole"]) && data["workerRole"] !== "")
    return data["workerRole"];
  if (isString(data["agentType"]) && data["agentType"].trim() !== "")
    return data["agentType"].trim().toLowerCase();
  return "custom";
}

/** The base's model selection, without credentials (`harness.auth`). */
function baseSelection(base: JsonObject): JsonObject {
  const out: JsonObject = {};
  if (isString(base["model"])) out["model"] = base["model"];
  else if (isObject(base["harness"])) {
    const { auth: _auth, ...harness } = base["harness"];
    out["harness"] = harness;
  }
  return out;
}

function harnessFor(
  defaults: JsonObject,
  rawBase: JsonObject,
  local: JsonObject,
  options: CascadeOptions,
): EffectiveHarness {
  const base = baseSelection(rawBase);
  const fromDefaults = defaultHarness(defaults, options);
  const fromBase = workerHarness(fromDefaults, base, options);
  if (isString(local["model"]))
    return { type: options.defaultHarnessType, model: local["model"] };
  if (isObject(local["harness"])) {
    // `harness` replaces the base's `model`; a changed `type` discards the base's harness settings.
    const baseHarness = isObject(base["harness"]) && !isString(base["model"]);
    const typeChanged =
      isString(local["harness"]["type"]) &&
      local["harness"]["type"] !== fromBase.type;
    return applyHarnessOverride(
      baseHarness && !typeChanged ? fromBase : fromDefaults,
      local["harness"],
    );
  }
  return fromBase;
}

/** Fills the base prompt: `params` first, then the body (which wins for its slot). */
function promptFor(
  def: SharedWorkerDef,
  local: LoadedMarkdownFile | undefined,
): string {
  const values = new Map<string, ParamValue>();
  const params =
    local && isObject(local.data["params"]) ? local.data["params"] : {};
  for (const [name, value] of Object.entries(params)) {
    try {
      values.set(name, checkParam(def.prompt, name, value));
    } catch (err) {
      if (err instanceof ParamError)
        throw new ResolveError(err.code, `${def.resolved}: ${err.message}`, [
          "params",
          name,
        ]);
      throw err;
    }
  }
  const body = local?.body.trim() ?? "";
  if (body !== "") {
    const slot = def.prompt.params.get(BODY_SLOT);
    if (slot?.kind !== "slot") {
      throw new ResolveError(
        "extends/unknown-parameter",
        `${def.resolved} exposes no \`${BODY_SLOT}\` text slot, so the Markdown body cannot be used; remove the body (it does not replace the shared prompt)`,
      );
    }
    values.set(BODY_SLOT, { text: body });
  }
  return renderPrompt(def.prompt, values);
}

/** What the factory gives every worker built from it. */
interface FactorySettings {
  /** The factory document (`workerDefaults`, `hooks`, `networkPolicy`). */
  factory: JsonObject;
  repos: RepoIndex;
  options: CascadeOptions;
}

/**
 * Builds an effective worker from a shared base: a local worker that `extends` it (`local`
 * given), or the shared worker itself staffed by a blueprint (`local` omitted).
 */
export function buildSharedWorker(
  id: string,
  def: SharedWorkerDef,
  local: LoadedMarkdownFile | undefined,
  { factory, repos, options }: FactorySettings,
): EffectiveWorker {
  const defaults = isObject(factory["workerDefaults"])
    ? factory["workerDefaults"]
    : {};
  const base = def.data;
  const w = local?.data ?? {};

  // Access and environment: the local file, then the factory; never the base (§4.1, §5.2).
  const runner = [w["runner"], defaults["runner"]].find(isString);
  const secrets = Array.isArray(w["secrets"])
    ? stringList(w["secrets"])
    : stringList(defaults["secrets"]);
  const mcpServers = isObject(w["mcpServers"])
    ? w["mcpServers"]
    : isObject(defaults["mcpServers"])
      ? defaults["mcpServers"]
      : {};
  const ownHooks = Array.isArray(w["hooks"])
    ? objectList(w["hooks"])
    : objectList(defaults["hooks"]);
  const hooks = [...ownHooks, ...objectList(factory["hooks"])];
  const networkPolicy = [w["networkPolicy"], factory["networkPolicy"]].find(
    isObject,
  );
  const role =
    "workerRole" in w
      ? isString(w["workerRole"])
        ? w["workerRole"]
        : "custom"
      : sharedRole(base);
  const description = [w["description"], base["description"]].find(
    (d): d is string => isString(d) && d.trim() !== "",
  );

  const worker: EffectiveWorker = {
    id,
    local: local !== undefined,
    role,
    prompt: promptFor(def, local),
    harness: harnessFor(defaults, base, w, options),
    secrets,
    mcpServers,
    requiredRepos: resolveRequiredRepos(w, repos),
    hooks,
    sharedBase: def.resolved,
    ext: { ...extensionFields(base), ...extensionFields(w) },
  };
  if (description !== undefined) worker.description = description;
  if (runner !== undefined) worker.runner = runner;
  if (networkPolicy !== undefined) worker.networkPolicy = networkPolicy;
  return worker;
}
