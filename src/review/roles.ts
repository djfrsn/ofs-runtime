/**
 * Roles: a worker declares a role in the factory (`x-role: reviewer`), and the
 * machine config maps each role to an adapter and a model (`roles:` in `$OFS_HOME/config.yaml`).
 * Factory files never name the machine's models for a role; the machine does. See docs/review.md.
 */
import type { AdapterConfig } from "../harness/adapters.js";
import { defaultRole } from "../harness/env.js";
import type { AdaptersByWorker } from "../harness/capabilities.js";
import type {
  Diagnostic,
  EffectiveFactory,
  EffectiveHarness,
  EffectiveWorker,
  Json,
  JsonObject,
} from "../model/types.js";
import type { MachineConfig, RoleMapping } from "../registry/config.js";

export type { RoleMapping };

/** Role names: what workers declare with `x-role`, and the keys of the machine config's `roles`. */
export const ROLE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;

/** The role that makes the change, and its older name, which means the same for one version. */
export const IMPLEMENTER = "implementer";
export const OLD_IMPLEMENTER = "worker";

/** The name to write for a role. */
export const roleToWrite = (role: string): string =>
  role === OLD_IMPLEMENTER ? IMPLEMENTER : role;

/** The role of the agent that checks a change after it was merged (docs/review.md). */
const QA_ROLE = "qa";

function isObject(v: Json | undefined): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * The role a worker declares: `x-role` in its frontmatter, else its old spelling `x-ofs.role`. One canonical
 * value; the loader reports a worker whose two forms disagree.
 */
export function workerRole(
  worker: Pick<EffectiveWorker, "ext">,
): string | undefined {
  const direct = worker.ext["x-role"];
  if (typeof direct === "string" && direct !== "") return direct;
  const x = worker.ext["x-ofs"];
  if (isObject(x) && typeof x["role"] === "string" && x["role"] !== "")
    return x["role"];
  return undefined;
}

/**
 * The model family (provider) of an adapter and model: `claude-code` is `anthropic`, `codex` is
 * `openai`, `opencode` is the provider prefix of `provider/model`; `antigravity` runs the models of
 * two companies, so its family is `anthropic` for a Claude model and `google` for a Gemini model or
 * none (its own default is one). Any other adapter is its own family. A mapping's `family`
 * overrides this.
 */
export function deriveFamily(adapter: string, model: string): string {
  if (adapter === "claude-code") return "anthropic";
  if (adapter === "codex") return "openai";
  if (adapter === "opencode") {
    const slash = model.indexOf("/");
    return slash > 0 ? model.slice(0, slash) : "opencode";
  }
  if (adapter === "antigravity") {
    if (model.startsWith("claude-")) return "anthropic";
    if (model === "" || model.startsWith("gemini-")) return "google";
  }
  return adapter;
}

/** A model id without the `provider/` prefix opencode uses, so the same model compares equal across adapters. */
export function modelId(adapter: string, model: string): string {
  if (adapter === "opencode") {
    const slash = model.indexOf("/");
    return slash > 0 ? model.slice(slash + 1) : model;
  }
  return model;
}

function workerFile(worker: EffectiveWorker): { file?: string } {
  return worker.local ? { file: `workers/${worker.id}/worker.md` } : {};
}

function rolePointer(worker: EffectiveWorker): string {
  return typeof worker.ext["x-role"] === "string" ? "/x-role" : "/x-ofs/role";
}

/** Every adapter a role mapping names, with the config key that names it. */
function mappingAdapters(
  role: string,
  mapping: RoleMapping,
): Array<{ key: string; adapter: string }> {
  const out = [{ key: `roles.${role}.adapter`, adapter: mapping.adapter }];
  if (mapping.escalation)
    out.push({
      key: `roles.${role}.escalation.adapter`,
      adapter: mapping.escalation.adapter ?? mapping.adapter,
    });
  (mapping.candidates ?? []).forEach((c, i) => {
    out.push({
      key: `roles.${role}.candidates[${i}].adapter`,
      adapter: c.adapter,
    });
    if (c.escalation)
      out.push({
        key: `roles.${role}.candidates[${i}].escalation.adapter`,
        adapter: c.escalation.adapter ?? c.adapter,
      });
  });
  return out;
}

/** Every adapter the machine's role mappings would use (role, escalation and candidates), sorted. */
export function roleAdapters(
  roles: Readonly<Record<string, RoleMapping>>,
): string[] {
  const out = new Set<string>();
  for (const [role, mapping] of Object.entries(roles))
    for (const named of mappingAdapters(role, mapping)) out.add(named.adapter);
  return [...out].toSorted((a, b) => a.localeCompare(b));
}

/**
 * The adapters this machine's role mapping reaches for each worker that declares a role, by
 * worker id: the role's own adapter, its escalation's, and every candidate's. `applyRoles` puts
 * only the role's own adapter in the worker's harness, but a review stage picks one candidate per
 * task (`chooseReviewer`), so a worker can really run on any of them — which is what the
 * permission warning has to cover (`permissionDiagnostics`).
 */
export function workerRoleAdapters(
  effective: Pick<EffectiveFactory, "workers">,
  roles: Readonly<Record<string, RoleMapping>>,
): AdaptersByWorker {
  const out: Record<string, string[]> = {};
  for (const [id, worker] of Object.entries(effective.workers)) {
    const role = workerRole(worker);
    const mapping = role === undefined ? undefined : roles[role];
    if (role === undefined || mapping === undefined) continue;
    out[id] = [
      ...new Set(mappingAdapters(role, mapping).map((named) => named.adapter)),
    ];
  }
  return out;
}

/** The harness a role mapping gives a worker. The worker's reasoning level is kept when the mapped adapter can select one. */
export function mappedHarness(
  worker: EffectiveWorker,
  mapping: RoleMapping,
  adapters: Record<string, AdapterConfig>,
): EffectiveHarness {
  const harness: EffectiveHarness = {
    type: mapping.adapter,
    model: mapping.model,
  };
  const level = mapping.reasoningLevel ?? worker.harness.reasoningLevel;
  if (
    level !== undefined &&
    (mapping.reasoningLevel !== undefined ||
      adapters[mapping.adapter]?.capabilities.reasoningLevel === true)
  ) {
    harness.reasoningLevel = level;
  }
  if (worker.harness.auth !== undefined) harness.auth = worker.harness.auth;
  return harness;
}

/**
 * The machine's role mappings for one factory: the ones the config holds, and for every role a
 * worker declares that it does not hold, a default from the harness this machine chose
 * (773, `defaultRole`): the chosen harness and its model for that kind of role,
 * and for `reviewer` another harness than the `implementer`'s when one is set up. The role `qa`
 * gets the reviewer's mapping, with its candidates. A mapping a person wrote always wins.
 */
export function machineRoles(
  config: Pick<MachineConfig, "roles" | "harness">,
  effective: Pick<EffectiveFactory, "workers">,
) {
  const roles = { ...config.roles };
  // The agent the change is made on, wherever a person put it.
  const author = roles["implementer"]?.adapter ?? config.harness.type;
  for (const worker of Object.values(effective.workers)) {
    const role = workerRole(worker);
    if (role === undefined || roles[role] !== undefined) continue;
    // Whoever checks a merged change is chosen among the reviewers where nobody else is named.
    roles[role] =
      role === QA_ROLE
        ? (roles["reviewer"] ?? defaultRole(config.harness, "reviewer", author))
        : defaultRole(config.harness, role, author);
  }
  return roles;
}

export interface AppliedRoles {
  /** The factory with each role worker's harness replaced by the machine's mapping. */
  effective: EffectiveFactory;
  /** `roles/unmapped` and `roles/unknown-adapter` errors. */
  diagnostics: Diagnostic[];
}

/**
 * Applies the machine's role mappings to a factory. A worker without a role is left exactly as
 * it is. The input is not changed.
 */
export function applyRoles(
  effective: EffectiveFactory,
  roles: Readonly<Record<string, RoleMapping>>,
  adapters: Record<string, AdapterConfig>,
): AppliedRoles {
  const diagnostics: Diagnostic[] = [];
  const workers: Record<string, EffectiveWorker> = {};
  const checked = new Set<string>();
  const known = Object.keys(adapters).toSorted().join(", ");
  for (const [id, worker] of Object.entries(effective.workers)) {
    const role = workerRole(worker);
    if (role === undefined) {
      workers[id] = worker;
      continue;
    }
    const mapping = roles[role];
    if (!mapping) {
      diagnostics.push({
        code: "roles/unmapped",
        severity: "error",
        message: `Worker \`${id}\` declares role \`${role}\`, which this machine does not map. Add \`roles.${role}: { adapter: <adapter>, model: <model> }\` to the machine config ($OFS_HOME/config.yaml); see docs/review.md.`,
        ...workerFile(worker),
        pointer: rolePointer(worker),
      });
      workers[id] = worker;
      continue;
    }
    if (!checked.has(role)) {
      checked.add(role);
      for (const { key, adapter } of mappingAdapters(role, mapping)) {
        if (adapters[adapter]) continue;
        diagnostics.push({
          code: "roles/unknown-adapter",
          severity: "error",
          message: `The machine config's \`${key}\` is \`${adapter}\`, which has no adapter (role \`${role}\` of worker \`${id}\`). Known adapters: ${known}. Fix \`${key}\`, or add the adapter under \`adapters\`.`,
          ...workerFile(worker),
          pointer: rolePointer(worker),
        });
      }
    }
    workers[id] = {
      ...worker,
      harness: mappedHarness(worker, mapping, adapters),
    };
  }
  return { effective: { ...effective, workers }, diagnostics };
}
