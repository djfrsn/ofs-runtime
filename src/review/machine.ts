/**
 * The role checks against this machine's config, for `ofs validate`, `ofs register`, `ofs doctor`
 * and the check before a run (the last two go through the runtime assembly).
 */
import { existsSync } from "node:fs";
import { resolveAdapters } from "../harness/adapters.js";
import type { Diagnostic, EffectiveFactory } from "../model/types.js";
import {
  configPath,
  readConfig,
  type MachineConfig,
} from "../registry/config.js";
import { applyRoles } from "./roles.js";

/** `roles/unmapped` and `roles/unknown-adapter` errors of a factory on a machine. */
export function roleDiagnostics(
  effective: EffectiveFactory,
  config: MachineConfig,
): Diagnostic[] {
  const { adapters } = resolveAdapters(config.adapters);
  return applyRoles(effective, config.roles ?? {}, adapters).diagnostics;
}

/**
 * The role diagnostics for `ofs validate`: only when this machine has a config file. Without one
 * the factory files are validated alone (as in CI); `ofs register` and every run still check.
 */
export function validateRolesOnMachine(
  effective: EffectiveFactory,
  env: NodeJS.ProcessEnv = process.env,
): Diagnostic[] {
  if (!existsSync(configPath(env))) return [];
  return roleDiagnostics(effective, readConfig(env));
}
