/**
 * Whether a validated factory can run on this machine: its workers under the machine's roles, and
 * what the adapters, the shells and the permission policy refuse. `Runtime.prepare` builds a
 * factory from it, and the control room's read of `ofs doctor` asks it the same question without
 * building anything, so this module reaches nothing that runs a task.
 */
import { checkRunShells } from "../exec/shells.js";
import { resolveAdapters } from "../harness/adapters.js";
import { checkCapabilities } from "../harness/capabilities.js";
import { factoryPermissionPolicy } from "../harness/factory-policy.js";
import type { Diagnostic, EffectiveFactory } from "../model/types.js";
import type { MachineConfig } from "../registry/config.js";
import { attendedDiagnostics } from "../review/attended.js";
import { escalationDiagnostics } from "../review/escalation.js";
import {
  applyRoles,
  machineRoles,
  workerRoleAdapters,
} from "../review/roles.js";

export function checkOnMachine(
  validated: EffectiveFactory,
  config: MachineConfig,
  env: NodeJS.ProcessEnv,
) {
  const { adapters, diagnostics: adapterDiagnostics } = resolveAdapters(
    config.adapters,
  );
  // Workers with a role (`x-role`) get the adapter and model this machine maps the role to.
  const mappings = machineRoles(config, validated);
  const roles = applyRoles(validated, mappings, adapters);
  const checkUnder = (
    mapped: EffectiveFactory,
    mapping: NonNullable<MachineConfig["roles"]>,
  ) =>
    checkCapabilities(mapped, adapters, {
      acknowledgeLocalRunner: config.acknowledgeLocalRunners,
      // A review picks one of the role's candidates per task: warn about all of their adapters.
      alsoRunsOn: workerRoleAdapters(mapped, mapping),
    });
  const { policy, diagnostics: policyDiagnostics } = factoryPermissionPolicy({
    factory: roles.effective,
    machine: config.permissions,
    env,
  });
  const problems: Diagnostic[] = [
    ...adapterDiagnostics,
    ...roles.diagnostics,
    ...checkUnder(roles.effective, mappings),
    // A command stage whose shell this machine lacks fails every visit, and there is nobody to
    // ask again: the factory is refused before a task starts (docs/execution.md).
    ...checkRunShells(roles.effective, env),
    ...policyDiagnostics,
    ...attendedDiagnostics(
      { validated, roles: mappings, adapters, env },
      roles.effective,
    ),
    ...escalationDiagnostics(validated, config),
  ];
  return {
    adapters,
    mappings,
    effective: roles.effective,
    checkUnder,
    policy,
    problems,
  };
}
