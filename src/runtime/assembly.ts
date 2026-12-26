/** Dependencies loaded when the runtime assembles a validated factory. */
import type { BranchAsk, ExecutorOptions } from "../exec/executor.js";
import type { WorkGate } from "../exec/work.js";
import type { ForgeFetch } from "../identity/forge.js";
import type { Identities } from "../identity/tokens.js";
import { machineIdentities } from "../identity/machine.js";
import {
  componentSourceOptions,
  type MachineConfig,
  type RegisteredFactory,
} from "../registry/config.js";
import type { AdapterConfig } from "../harness/adapters.js";
import { keepingOut } from "../harness/factory-policy.js";
import type { PermissionPolicy } from "../harness/permissions.js";
import { launchedBy } from "../harness/sandbox.js";
import type { DriverApart, FactoryRuntime } from "./factory-runtime.js";
import type { Runtime } from "./runtime.js";
import type { WorkTiming } from "./work-pool.js";

export { factoryDefaults } from "../exec/config.js";
export { onKeptFolder } from "../exec/factory-folder.js";
export { AcpAgentDriver } from "../harness/driver.js";
export { previousCostIn } from "../harness/turn-usage.js";
export { GitWorktreeWorkspaces } from "../registry/worktrees.js";
export { reviewPolicyFor } from "../review/policy.js";
export { rolesReader } from "./live-roles.js";
export { checkOnMachine } from "./machine-check.js";

/** What a driver is built from, for agents that are kept from folders of the machine. */
export function keptApart<
  T extends {
    adapters: Record<string, AdapterConfig>;
    policy: PermissionPolicy;
  },
>(context: T, apart: DriverApart | undefined): T {
  if (apart === undefined) return context;
  return {
    ...context,
    adapters: launchedBy(context.adapters, apart.launch),
    policy: keepingOut(context.policy, apart.keepOut, apart.except),
  };
}

/** `limits.work` as the machine's config has it; `units` left out is one a core. */
interface ConfiguredWork {
  limits: {
    work: {
      units?: number | undefined;
      weights: "learn" | "declared";
    };
  };
}

/**
 * The machine's work pool as a runtime hands it to its executors, loaded when it is first used:
 * a command that assembles a factory and runs nothing (`ofs doctor`) loads none of the pool.
 */
function work(
  env: NodeJS.ProcessEnv,
  config: ConfiguredWork,
  timing: WorkTiming = {},
): WorkGate {
  let loaded: WorkGate | undefined;
  const load = async (): Promise<WorkGate> => {
    const { machineWork } = await import("./work-gate.js");
    const { settingsOf } = await import("./work-settings.js");
    loaded ??= machineWork(env, settingsOf(config.limits.work), timing);
    return loaded;
  };
  return {
    enter: async (ask, signal) => (await load()).enter(ask, signal),
    // Before the pool is loaded the first call starts loading it and reports no wait: the
    // executor makes that call when a turn starts, long before a limit of the turn is read.
    waitedSince(taskId, since) {
      if (loaded !== undefined) return loaded.waitedSince(taskId, since);
      void load().catch(() => undefined);
      return 0;
    },
    waits: async (taskId) => (await load()).waits(taskId),
  };
}

/** What a factory's runtime takes from the machine itself: its identities, work pool and harness. */
interface MachineParts {
  identities: Identities;
  work: WorkGate;
  defaultHarnessType: string;
}

export function ofMachine(
  config: MachineConfig,
  env: NodeJS.ProcessEnv,
  forge: ForgeFetch | undefined,
  timing: WorkTiming | undefined,
): MachineParts {
  return {
    identities: machineIdentities(config, env, forge),
    work: work(env, config, timing),
    defaultHarnessType: config.defaultHarness,
  };
}

/** Chooses a task's branch, loaded with the first task that asks for it. */
export async function chooseBranch(
  runtime: Runtime,
  prepared: FactoryRuntime,
  ask: BranchAsk,
): Promise<void> {
  const choice = await import("./branch-choice.js");
  await choice.chooseBranch(runtime, prepared, ask);
}

/** What the task of an approved proposal may not change, loaded when such a task is checked. */
export function changeLimitsOf(
  entry: RegisteredFactory,
  config: MachineConfig,
  env: NodeJS.ProcessEnv,
): NonNullable<ExecutorOptions["changeLimits"]> {
  return async (events, workspace) => {
    const { changeRefused } = await import("../improve/limits.js");
    const { validateFactory } = await import("../load/index.js");
    const validate = (root: string) =>
      validateFactory(root, {
        defaultHarnessType: config.defaultHarness,
        ...componentSourceOptions(config, env),
        offline: false,
      });
    return changeRefused({ entry, validate }, events, workspace);
  };
}
