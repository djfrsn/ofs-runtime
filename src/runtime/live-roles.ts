/**
 * The machine's roles read again while a task runs: an edit of `roles` in the machine config
 * applies to the next turn (docs/config.md). A config that cannot be used at that moment changes
 * nothing: the last roles that could be used stay.
 */
import type { MachineRoles } from "../exec/task-roles.js";
import type { AdapterConfig } from "../harness/adapters.js";
import type { Diagnostic, EffectiveFactory } from "../model/types.js";
import type { MachineConfig, RoleMapping } from "../registry/config.js";
import { reviewPolicyFor } from "../review/policy.js";
import { applyRoles, machineRoles } from "../review/roles.js";

type Roles = Readonly<Record<string, RoleMapping>>;

interface RolesReaderOptions {
  /** The factory as its files resolve, before any role. */
  validated: EffectiveFactory;
  /** The adapters this build's driver knows. */
  adapters: Record<string, AdapterConfig>;
  /** The machine config the build was made with; its roles were checked. */
  built: MachineConfig;
  /** The machine config as it is now, or the last valid one. */
  config: () => MachineConfig;
  /** What this machine cannot run of the factory under these roles. */
  check: (effective: EffectiveFactory, roles: Roles) => Diagnostic[];
  /** Told why the roles in the file cannot be used, and `undefined` when they can. */
  unusable: (why: string | undefined) => void;
}

export function rolesReader(options: RolesReaderOptions): () => MachineRoles {
  const { validated, adapters } = options;
  const under = (roles: Roles, effective: EffectiveFactory): MachineRoles => ({
    workers: effective.workers,
    review: reviewPolicyFor(roles, validated, adapters),
  });
  const first = machineRoles(options.built, validated);
  let last = under(first, applyRoles(validated, first, adapters).effective);
  return () => {
    const roles = machineRoles(options.config(), validated);
    const applied = applyRoles(validated, roles, adapters);
    const errors = [
      ...applied.diagnostics,
      ...options.check(applied.effective, roles),
    ].filter((d) => d.severity === "error");
    if (errors.length > 0) {
      options.unusable(errors.map((d) => d.message).join(" "));
      return last;
    }
    options.unusable(undefined);
    last = under(roles, applied.effective);
    return last;
  };
}
