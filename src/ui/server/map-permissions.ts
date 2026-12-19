/** The permission policy of a factory as the map shows it, layer by layer. */
import { homedir } from "node:os";
import { join } from "node:path";
import { ofsHome } from "../../exec/home.js";
import {
  applyPolicyOverride,
  defaultPermissionPolicy,
  type PermissionPolicy,
  type PermissionRule,
} from "../../harness/permissions.js";
import type {
  Diagnostic,
  EffectiveFactory,
  Json,
  JsonObject,
} from "../../model/types.js";
import type { MachineConfig } from "../../registry/config.js";
import type { MapPermissionRuleView, MapPermissionsView } from "./api-types.js";
import { isJsonObject } from "./json.js";

/** The empty policy shown for a factory whose files could not be read at all. */
export function noPermissions(): MapPermissionsView {
  return {
    default: "deny",
    rules: [],
    machineReplaced: false,
    factoryReplaced: false,
  };
}

/**
 * A folder of a rule's `under`, as the page may show it: the map never sends a path of this
 * machine. Only the default policy has such folders (`$OFS_HOME` and `~/.ofs`).
 */
function folderLabel(folder: string): string {
  if (folder === ofsHome()) return "$OFS_HOME";
  if (folder === join(homedir(), ".ofs")) return "~/.ofs";
  return "a folder of this machine";
}

function ruleView(
  rule: PermissionRule,
  from: MapPermissionRuleView["from"],
): MapPermissionRuleView {
  const view: MapPermissionRuleView = { action: rule.action, from };
  if (rule.kinds !== undefined) view.kinds = [...rule.kinds];
  if (rule.location !== undefined) view.location = rule.location;
  if (rule.commands !== undefined) view.commands = [...rule.commands];
  if (rule.tools !== undefined) view.tools = [...rule.tools];
  if (rule.paths !== undefined) view.paths = [...rule.paths];
  if (rule.under !== undefined) view.under = rule.under.map(folderLabel);
  if (rule.reason !== undefined) view.reason = rule.reason;
  return view;
}

/** The factory's `x-ofs.permissions`, or undefined. */
function factoryPermissionOverride(ext: JsonObject): Json | undefined {
  const xofs = ext["x-ofs"];
  return xofs !== undefined && isJsonObject(xofs)
    ? xofs["permissions"]
    : undefined;
}

/** The permissions of the map, and what building them found wrong. */
export interface PermissionsWithDiagnostics {
  permissions: MapPermissionsView;
  diagnostics: Diagnostic[];
}

/**
 * The policy an agent of this factory runs under, built exactly as a run builds it: the runtime's
 * own policy, then the machine config's override, then the factory's `x-ofs.permissions`. Each
 * rule is tagged with the layer it came from; `applyPolicyOverride` keeps the rule objects of the
 * layer below, so identity says where each one is from.
 */
export function permissionsView(
  factory: EffectiveFactory,
  config: MachineConfig,
): PermissionsWithDiagnostics {
  const base = defaultPermissionPolicy();
  const machine = applyPolicyOverride(
    base,
    config.permissions,
    "config.yaml permissions",
  );
  const result = applyPolicyOverride(
    machine.policy,
    factoryPermissionOverride(factory.ext),
    "x-ofs.permissions",
  );
  const policy: PermissionPolicy = result.policy;
  const fromBase = new Set<PermissionRule>(base.rules);
  const fromMachine = new Set<PermissionRule>(machine.policy.rules);
  const permissions: MapPermissionsView = {
    default: policy.default,
    rules: policy.rules.map((rule) =>
      ruleView(
        rule,
        fromBase.has(rule)
          ? "runtime"
          : fromMachine.has(rule)
            ? "machine"
            : "factory",
      ),
    ),
    machineReplaced:
      base.rules.length > 0 &&
      !machine.policy.rules.some((rule) => fromBase.has(rule)),
    factoryReplaced:
      machine.policy.rules.length > 0 &&
      !policy.rules.some((rule) => fromMachine.has(rule)),
  };
  return {
    permissions,
    diagnostics: [...machine.diagnostics, ...result.diagnostics],
  };
}
