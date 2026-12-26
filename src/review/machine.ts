/**
 * The checks against this machine's config: the roles, for `ofs validate`, `ofs register`,
 * `ofs doctor` and the check before a run (the last two go through the runtime assembly), and
 * `ofs validate`'s three checks of the agents (`validateOnMachine`).
 */
import { existsSync } from "node:fs";
import { withEnvFile } from "../exec/home.js";
import { resolveAdapters } from "../harness/adapters.js";
import {
  permissionDiagnostics,
  programDiagnostics,
} from "../harness/capabilities.js";
import { identityDiagnostics } from "../identity/uses.js";
import type { Diagnostic, EffectiveFactory } from "../model/types.js";
import {
  configPath,
  readConfig,
  type MachineConfig,
} from "../registry/config.js";
import { attendedDiagnostics } from "./attended.js";
import { escalationDiagnostics } from "./escalation.js";
import { applyRoles, machineRoles, workerRoleAdapters } from "./roles.js";

/** `roles/unmapped` and `roles/unknown-adapter` errors of a factory on a machine. */
export function roleDiagnostics(
  effective: EffectiveFactory,
  config: MachineConfig,
): Diagnostic[] {
  const { adapters } = resolveAdapters(config.adapters);
  return applyRoles(effective, machineRoles(config, effective), adapters)
    .diagnostics;
}

/** A warning for each name in the machine config that works for one version. */
const oldNameDiagnostics = ({ oldNames = [] }: MachineConfig): Diagnostic[] =>
  oldNames.map(({ name, instead }) => ({
    code: "roles/old-name",
    severity: "warning",
    message: `\`${name}\` in the machine config ($OFS_HOME/config.yaml) works for one version; ${instead}.`,
  }));

/**
 * What `ofs validate` checks against this machine (step 6 of docs/validation.md):
 *
 * - the role diagnostics and the identity diagnostics, only when this machine has a config file.
 *   Without one the factory files are validated alone (as in CI); `ofs register` and every run
 *   still check the roles, and `ofs doctor` and the delivery itself check the identities
 *   (docs/delivery.md).
 * - `roles/old-name`, by the same rule: a warning for `roles.worker`, the older name of
 *   `roles.implementer`. `ofs doctor` has a line of its own for it.
 * - `roles/no-escalation`, by the same rule: a warning for a factory with a rule for high risk whose
 *   reviewer has no `escalation` here (`escalation.ts`). `ofs doctor` gives it without a config too.
 * - `harness/permissions-not-enforced` for every worker that can run on an adapter which never
 *   asks. This one needs no config file: the presets are part of this runtime, so a worker on
 *   `codex` is silent wherever the factory is validated. A config is still read when there is
 *   one, so an adapter override that says Codex asks, and the adapters a role's candidates name,
 *   both count.
 *
 * - `harness/program-missing` for every worker that can run on an adapter whose program is not on
 *   this machine, by the same rule. A warning, as the one before.
 * - `harness/attended-only` for every worker with no agent for the tasks that the factory's
 *   automations start by themselves (`attended.ts`). A warning too.
 *
 * Only these three checks of the agents run here. The others are errors about what the runtime refuses
 * to run, and `ofs validate` answers "are these files a valid factory" — an error that depends on
 * the machine would make the same files valid here and invalid there (289).
 */
export function validateOnMachine(
  effective: EffectiveFactory,
  env: NodeJS.ProcessEnv = process.env,
): Diagnostic[] {
  const config = existsSync(configPath(env)) ? readConfig(env) : undefined;
  const { adapters } = resolveAdapters(config?.adapters);
  const roles = config ? machineRoles(config, effective) : {};
  const mapped = applyRoles(effective, roles, adapters);
  const alsoRunsOn = workerRoleAdapters(effective, roles);
  return [
    ...(config
      ? [
          ...mapped.diagnostics,
          ...identityDiagnostics(effective, config.identities, configPath(env)),
          ...escalationDiagnostics(effective, config),
          ...oldNameDiagnostics(config),
        ]
      : []),
    ...permissionDiagnostics(mapped.effective, adapters, { alsoRunsOn }),
    ...programDiagnostics(mapped.effective, adapters, env, alsoRunsOn),
    ...attendedDiagnostics(
      { validated: effective, roles, adapters, env: withEnvFile(env) },
      mapped.effective,
    ),
  ];
}
