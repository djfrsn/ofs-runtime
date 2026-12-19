/** Whether this machine can run a factory, and what stops it, as the map shows it. */
import { existsSync } from "node:fs";
import type { AdapterConfig } from "../../harness/adapters.js";
import type {
  Diagnostic,
  EffectiveFactory,
  RepoRef,
} from "../../model/types.js";
import type {
  MachineConfig,
  RegisteredFactory,
} from "../../registry/config.js";
import { checkoutFor, repoLabel } from "../../registry/remote.js";
import { workerRole } from "../../review/roles.js";
import type { MapReadinessView } from "../web/api-types.js";

/**
 * Every repository the factory declares that a task could not get a worktree of: one with no
 * checkout on this machine, and one whose checkout folder is gone. A run refuses on both
 * (`GitWorktreeWorkspaces.create`), so the map must not call either of them ready.
 */
function missingCheckouts(
  repositories: readonly RepoRef[],
  config: MachineConfig,
): MapReadinessView["missingCheckouts"] {
  const out: MapReadinessView["missingCheckouts"] = [];
  for (const repo of repositories) {
    // A deferred repository is cloned when a task needs it, so it needs no checkout up front.
    if (repo.deferred) continue;
    const label = repoLabel(repo);
    const checkout = checkoutFor(config.checkouts, repo);
    // Only whether there is a usable checkout is shown: the directory is this machine's business.
    if (checkout === undefined)
      out.push({
        repository: label,
        reason: "unmapped",
        command: `ofs checkout ${label} <directory>`,
      });
    else if (!existsSync(checkout))
      out.push({
        repository: label,
        reason: "gone",
        command: `ofs checkout ${label} <directory>`,
      });
  }
  return out;
}

/** What stops a run on this machine: roles with no mapping, adapters it lacks, checkouts, errors. */
export function readinessOf(
  mapped: EffectiveFactory,
  config: MachineConfig,
  adapters: Readonly<Record<string, AdapterConfig>>,
  machineDiagnostics: readonly Diagnostic[],
): MapReadinessView {
  const readiness: MapReadinessView = {
    canRun: false,
    unmappedRoles: [],
    missingAdapters: [],
    missingCheckouts: missingCheckouts(mapped.repositories, config),
    other: [],
  };
  const byRole = new Map<string, string[]>();
  const byAdapter = new Map<string, string[]>();
  for (const worker of Object.values(mapped.workers)) {
    const declared = workerRole(worker);
    if (declared !== undefined && !(config.roles ?? {})[declared])
      byRole.set(declared, [...(byRole.get(declared) ?? []), worker.id]);
    if (!adapters[worker.harness.type])
      byAdapter.set(worker.harness.type, [
        ...(byAdapter.get(worker.harness.type) ?? []),
        worker.id,
      ]);
  }
  readiness.unmappedRoles = [...byRole].map(([role, workers]) => ({
    role,
    workers,
  }));
  readiness.missingAdapters = [...byAdapter].map(([adapter, workers]) => ({
    adapter,
    workers,
  }));
  readiness.other = machineDiagnostics
    .filter(
      (d) =>
        d.severity === "error" &&
        d.code !== "roles/unmapped" &&
        d.code !== "harness/unknown-type",
    )
    .map((d) => d.message);
  return readiness;
}

/**
 * factory.yaml was renamed after the factory was registered: a run refuses until it is
 * registered again, so the map says so too.
 */
export function renamed(
  mapped: EffectiveFactory,
  entry: RegisteredFactory,
  readiness: MapReadinessView,
): Diagnostic[] {
  const renameDiagnostics: Diagnostic[] = [];
  if (mapped.name !== entry.name) {
    readiness.renamed = { registeredAs: entry.name, nowNamed: mapped.name };
    renameDiagnostics.push({
      code: "factory/renamed",
      severity: "error",
      message: `factory.yaml now names the factory \`${mapped.name}\`, but it is registered as \`${entry.name}\`; register it again`,
      file: "factory.yaml",
      pointer: "/name",
    });
  }
  return renameDiagnostics;
}
