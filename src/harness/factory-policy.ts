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
} from "./permissions.js";

/** The `permissions` of a factory's `x-ofs` block (checked by `applyPolicyOverride`). */
const xofsPermissionsSchema = z.object({ permissions: z.unknown() });

/** The policy a factory runs under here, with what was wrong with either override. */
export interface FactoryPolicy {
  policy: PermissionPolicy;
  /** What `applyPolicyOverride` found in the machine's override and in the factory's. */
  diagnostics: Diagnostic[];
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
  );
  const xofs = xofsPermissionsSchema.safeParse(input.factory.ext["x-ofs"]);
  const factoryPolicy = applyPolicyOverride(
    machinePolicy.policy,
    xofs.success ? xofs.data.permissions : undefined,
    "x-ofs.permissions",
  );
  return {
    policy: factoryPolicy.policy,
    diagnostics: [...machinePolicy.diagnostics, ...factoryPolicy.diagnostics],
  };
}
