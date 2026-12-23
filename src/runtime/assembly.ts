/** Dependencies loaded when the runtime assembles a validated factory. */
export { factoryDefaults } from "../exec/config.js";
export { checkRunShells } from "../exec/shells.js";
export { checkCapabilities } from "../harness/capabilities.js";
export { AcpAgentDriver } from "../harness/driver.js";
export { factoryPermissionPolicy } from "../harness/factory-policy.js";
export { previousCostIn } from "../harness/turn-usage.js";
export { machineIdentities } from "../identity/machine.js";
export { GitWorktreeWorkspaces } from "../registry/worktrees.js";
export { reviewPolicyFor } from "../review/policy.js";
export { machineRoles } from "../review/roles.js";
export { rolesReader } from "./live-roles.js";
export { configuredWork as work } from "./work-lazy.js";
