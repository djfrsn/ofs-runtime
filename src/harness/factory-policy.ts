/**
 * The permission policy one factory runs under on this machine: the runtime's own default, then
 * the machine config's `permissions`, then the factory's `x-ofs.permissions`, each applied with
 * `applyPolicyOverride` (docs/config.md, docs/harness.md).
 *
 * An invalid override is a diagnostic and refuses the factory rather than dropping a rule, so the
 * caller pushes the diagnostics with its other problems.
 */
import { z } from "zod";
import type { Diagnostic, EffectiveFactory } from "../model/types.js";
import {
  applyPolicyOverride,
  defaultPermissionPolicy,
  type PermissionPolicy,
  type PermissionRule,
} from "./permissions.js";

/** The `permissions` of a factory's `x-ofs` block (checked by `applyPolicyOverride`). */
const xofsPermissionsSchema = z.object({ permissions: z.unknown() });

/** The policy a factory runs under here, with what was wrong with either override. */
export interface FactoryPolicy {
  policy: PermissionPolicy;
  /** What `applyPolicyOverride` found in the machine's override and in the factory's. */
  diagnostics: Diagnostic[];
}

/**
 * The policy with a last rule that refuses every request naming a path inside one of `folders`, and
 * not in one of `except`.
 */
export function keepingOut(
  policy: PermissionPolicy,
  folders: readonly string[],
  except: readonly string[] = [],
): PermissionPolicy {
  if (folders.length === 0) return policy;
  const rule: PermissionRule = {
    action: "deny",
    under: [...folders],
    except: [...except],
    wholeLine: true,
    reason:
      "a benchmark's agent works from its own copy: this folder of the machine is not part of its task",
  };
  return { ...policy, rules: [...policy.rules, rule] };
}

/** The policy of a factory on this machine, with what was wrong with either override. */
export function factoryPermissionPolicy(input: {
  factory: EffectiveFactory;
  /** `permissions` of the machine config. */
  machine: unknown;
  /** The runtime's environment: the default policy reads it. */
  env: NodeJS.ProcessEnv;
}): FactoryPolicy {
  const machinePolicy = applyPolicyOverride(
    defaultPermissionPolicy(input.env),
    input.machine,
    "config.yaml permissions",
    "machine",
  );
  const xofs = xofsPermissionsSchema.safeParse(input.factory.ext["x-ofs"]);
  const factoryPolicy = applyPolicyOverride(
    machinePolicy.policy,
    xofs.success ? xofs.data.permissions : undefined,
    "x-ofs.permissions",
    "factory",
  );
  return {
    policy: factoryPolicy.policy,
    diagnostics: [...machinePolicy.diagnostics, ...factoryPolicy.diagnostics],
  };
}
