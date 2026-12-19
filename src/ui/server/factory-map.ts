/**
 * The blueprint of one registered factory, read for the control room's map view.
 *
 * It loads and resolves the factory with the very functions a run uses — `validateFactory` (load,
 * schema, invariants, `extends`, the §4 cascade, the post-expansion checks), `applyRoles` for the
 * machine's role mapping, `checkCapabilities` for its adapters and `applyPolicyOverride` for the
 * permission policy — and then reads the stage and gate settings with the executor's own readers
 * (`exec/config.ts`, `proof/settings.ts`). Nothing here runs anything: component sources are opened
 * **offline**, so a git source is read from its cache or reported as unavailable; no fetch, no file
 * written (decision 95).
 *
 * A factory that does not load or does not validate has no `blueprint`: the view shows the
 * diagnostics instead of a graph.
 */
import { existsSync } from "node:fs";
import {
  ConfigError,
  factoryDefaults,
  gateCondition,
  gateSettings,
  stageSettings,
  type CheckSpec,
  type Defaults,
} from "../../exec/config.js";
import { checkCapabilities } from "../../harness/capabilities.js";
import { resolveAdapters } from "../../harness/adapters.js";
import {
  applyPolicyOverride,
  defaultPermissionPolicy,
  type PermissionPolicy,
  type PermissionRule,
} from "../../harness/permissions.js";
import { validateFactory } from "../../load/index.js";
import { sortDiagnostics } from "../../load/diagnostics.js";
import type {
  Diagnostic,
  EffectiveFactory,
  EffectiveWorker,
  Json,
  JsonObject,
  RepoRef,
  Scope,
  Stage,
} from "../../model/types.js";
import { collectsEvidence, proofPlanSettings } from "../../proof/settings.js";
import {
  componentSourceOptions,
  type MachineConfig,
  type RegisteredFactory,
} from "../../registry/config.js";
import { checkoutFor, repoLabel } from "../../registry/remote.js";
import { applyRoles, workerRole } from "../../review/roles.js";
import {
  reviewerCandidates,
  type ReviewerCandidate,
} from "../../review/select.js";
import type {
  DiagnosticView,
  FactoryMapResponse,
  MapBlueprintView,
  MapCheckView,
  MapEdgeView,
  MapGateView,
  MapPermissionRuleView,
  MapPermissionsView,
  MapReadinessView,
  MapReviewerCandidateView,
  MapReviewerPlanView,
  MapScopeView,
  MapStageView,
  MapWorkerView,
} from "../web/api-types.js";
import type { UiContext } from "./context.js";
import { isJsonObject } from "./json.js";

/** The factory folder is gone: nothing can be loaded from it. */
function missingRoot(entry: RegisteredFactory): DiagnosticView {
  return {
    code: "factory/folder-missing",
    severity: "error",
    message: `the factory folder of ${entry.name} is gone; register it again from its new place, or remove it: ofs unregister ${entry.name}`,
  };
}

function diagnosticView(d: Diagnostic): DiagnosticView {
  const out: DiagnosticView = {
    code: d.code,
    severity: d.severity,
    message: d.message,
  };
  if (d.file !== undefined) out.file = d.file;
  if (d.pointer !== undefined) out.pointer = d.pointer;
  return out;
}

function edgeViews(
  edges: readonly { to: string; when?: string }[],
): MapEdgeView[] {
  return edges.map((e) =>
    e.when !== undefined && e.when.trim() !== ""
      ? { to: e.to, when: e.when }
      : { to: e.to },
  );
}

function gateViews(stage: Stage): MapGateView[] {
  return stage.gates.map((gate) => {
    const settings = gateSettings(stage, gate);
    const when = gateCondition(gate);
    const view: MapGateView = {
      name: gate.name,
      opens:
        when !== undefined ? "when" : settings.openIf ? "openIf" : "always",
      prompt: gate.prompt,
      outputs: gate.outputs,
    };
    if (when !== undefined) view.when = when;
    if (settings.openIf) view.openIf = settings.openIf.run;
    if (settings.answers) view.answers = settings.answers;
    return view;
  });
}

function checkViews(checks: readonly CheckSpec[]): MapCheckView[] {
  return checks.map((c) => ({
    name: c.name,
    run: c.run,
    timeoutSeconds: c.timeoutSeconds,
  }));
}

function candidateView(c: ReviewerCandidate): MapReviewerCandidateView {
  const view: MapReviewerCandidateView = {
    adapter: c.adapter,
    model: c.model,
    family: c.family,
  };
  if (c.reasoningLevel !== undefined) view.reasoningLevel = c.reasoningLevel;
  return view;
}

/**
 * Who reviews, for the worker of a review stage: the candidates the review policy picks from, in
 * the order it ranks them on this machine (the role's own mapping, then its `candidates`; ties go
 * to the first). The map must not show the first of them as if that model reviewed every task: the
 * policy chooses per task, by independence from the author's model (decision 191).
 */
function reviewerPlan(
  worker: EffectiveWorker | undefined,
  config: MachineConfig,
): MapReviewerPlanView | undefined {
  if (!worker) return undefined;
  const role = workerRole(worker);
  const mapping = role !== undefined ? (config.roles ?? {})[role] : undefined;
  const plan: MapReviewerPlanView = {
    candidates: reviewerCandidates(mapping, worker.harness, "medium").map(
      candidateView,
    ),
  };
  if (role !== undefined) plan.role = role;
  if (mapping === undefined) plan.unmapped = true;
  const high = reviewerCandidates(mapping, worker.harness, "high");
  if (high.some((c) => c.escalated)) plan.escalation = high.map(candidateView);
  else if (high.some((c) => c.escalationMissing)) plan.escalationMissing = true;
  return plan;
}

function stageView(
  stage: Stage,
  scope: Scope,
  factory: EffectiveFactory,
  defaults: Defaults,
  config: MachineConfig,
): MapStageView {
  const settings = stageSettings(stage, defaults);
  const harness = factory.workers[stage.worker]?.harness;
  const view: MapStageView = {
    name: stage.name,
    scope: scope.name,
    kind: stage.kind,
    worker: stage.worker,
    adapter: harness?.type ?? "unknown",
    model: harness?.model ?? "unknown",
    // The executor runs a stage inline when its worker already drives the scope, else as a child run.
    session: stage.worker === scope.worker ? "inline" : "child",
    conversation: settings.session,
    maxVisits: settings.maxVisits,
    maxAttempts: settings.maxAttempts,
    gates: gateViews(stage),
    checks: checkViews(settings.checks),
    to: edgeViews(stage.to),
    prompt: stage.kind === "leaf" ? stage.prompt : "",
  };
  if (harness?.reasoningLevel !== undefined)
    view.reasoningLevel = harness.reasoningLevel;
  if (stage.displayName !== undefined) view.displayName = stage.displayName;
  if (stage.description !== undefined) view.description = stage.description;
  if (stage.inputs !== undefined) view.inputs = stage.inputs;
  if (stage.outputs !== undefined) view.outputs = stage.outputs;
  if (settings.outputSchema !== undefined)
    view.outputSchema = settings.outputSchema;
  if (settings.review) {
    const review: NonNullable<MapStageView["review"]> = {
      maxDiffBytes: settings.review.maxDiffBytes,
    };
    if (settings.review.author !== undefined)
      review.author = settings.review.author;
    view.review = review;
    const plan = reviewerPlan(factory.workers[stage.worker], config);
    if (plan) view.reviewers = plan;
  }
  const plan = proofPlanSettings(stage);
  if (plan) view.proofPlan = { gate: plan.gate, approve: plan.approve };
  if (collectsEvidence(stage)) view.collectsEvidence = true;
  if (stage.importedFrom !== undefined) view.importedFrom = stage.importedFrom;
  return view;
}

/** The blueprint as scopes and stages, in declaration order, root scope first. */
function blueprintView(
  factory: EffectiveFactory,
  config: MachineConfig,
): MapBlueprintView | undefined {
  if (!factory.blueprint) return undefined;
  const defaults = factoryDefaults(factory);
  const scopes: MapScopeView[] = [];
  const stages: MapStageView[] = [];
  const walk = (scope: Scope, depth: number): void => {
    scopes.push({
      name: scope.name,
      worker: scope.worker,
      start: edgeViews(scope.start),
      stages: Object.keys(scope.stages),
      depth,
    });
    for (const stage of Object.values(scope.stages)) {
      stages.push(stageView(stage, scope, factory, defaults, config));
      if (stage.kind === "scope") walk(stage.scope, depth + 1);
    }
  };
  walk(factory.blueprint.root, 0);
  return { scopes, stages };
}

function workerViews(
  factory: EffectiveFactory,
  blueprint: MapBlueprintView | undefined,
  mappedRoles: ReadonlySet<string>,
): MapWorkerView[] {
  // A worker that runs a review stage reviews on whichever candidate the policy picks per task.
  const reviewPlans = new Map<string, MapReviewerPlanView>();
  for (const stage of blueprint?.stages ?? []) {
    if (stage.reviewers !== undefined)
      reviewPlans.set(stage.worker, stage.reviewers);
  }
  const runs = new Map<string, string[]>();
  for (const scope of blueprint?.scopes ?? []) {
    const list = runs.get(scope.worker) ?? [];
    list.push(scope.name === "root" ? "the blueprint" : `scope ${scope.name}`);
    runs.set(scope.worker, list);
  }
  for (const stage of blueprint?.stages ?? []) {
    // A scope stage is the scope: it is already listed as `scope <name>`.
    if (stage.kind === "scope") continue;
    const list = runs.get(stage.worker) ?? [];
    list.push(stage.name);
    runs.set(stage.worker, list);
  }
  return Object.values(factory.workers).map((worker) => {
    const view: MapWorkerView = {
      id: worker.id,
      local: worker.local,
      role: worker.role,
      adapter: worker.harness.type,
      model: worker.harness.model,
      runs: runs.get(worker.id) ?? [],
    };
    if (worker.description !== undefined) view.description = worker.description;
    if (worker.harness.reasoningLevel !== undefined)
      view.reasoningLevel = worker.harness.reasoningLevel;
    if (worker.sharedBase !== undefined) view.sharedBase = worker.sharedBase;
    const plan = reviewPlans.get(worker.id);
    if (plan !== undefined) view.reviewers = plan;
    const declared = workerRole(worker);
    if (declared !== undefined) {
      view.declaredRole = declared;
      view.roleMapped = mappedRoles.has(declared);
    }
    return view;
  });
}

/** The empty policy shown for a factory whose files could not be read at all. */
function noPermissions(): MapPermissionsView {
  return {
    default: "deny",
    rules: [],
    machineReplaced: false,
    factoryReplaced: false,
  };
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
interface PermissionsWithDiagnostics {
  permissions: MapPermissionsView;
  diagnostics: Diagnostic[];
}

/**
 * The policy an agent of this factory runs under, built exactly as a run builds it: the runtime's
 * own policy, then the machine config's override, then the factory's `x-ofs.permissions`. Each
 * rule is tagged with the layer it came from; `applyPolicyOverride` keeps the rule objects of the
 * layer below, so identity says where each one is from.
 */
function permissionsView(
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

/**
 * The map of one registered factory. Never throws for a broken factory: everything that stops it
 * loading, validating or running on this machine comes back as a diagnostic.
 */
export async function factoryMap(
  ctx: UiContext,
  entry: RegisteredFactory,
): Promise<FactoryMapResponse> {
  const config = ctx.home.config();
  const factories = ctx.home
    .registered()
    .map((e) => ({ id: e.id, name: e.name }));
  const base: Omit<FactoryMapResponse, "blueprint"> = {
    now: ctx.nowIso(),
    factory: {
      id: entry.id,
      name: entry.name,
      repositories: ctx.home.repositories(entry),
    },
    factories,
    workers: [],
    components: [],
    permissions: noPermissions(),
    diagnostics: [],
    readiness: {
      canRun: false,
      unmappedRoles: [],
      missingAdapters: [],
      missingCheckouts: [],
      other: [],
    },
  };
  if (!existsSync(entry.path)) {
    const gone = missingRoot(entry);
    return {
      ...base,
      diagnostics: [gone],
      readiness: { ...base.readiness, other: [gone.message] },
    };
  }

  const { effective, diagnostics } = await validateFactory(entry.path, {
    defaultHarnessType: config.defaultHarness,
    ...componentSourceOptions(config, ctx.home.env),
    // A viewer never fetches: a git component source is read from its cache or reported.
    offline: true,
  });
  if (!effective)
    return {
      ...base,
      diagnostics: sortDiagnostics(diagnostics).map(diagnosticView),
    };

  const { adapters } = resolveAdapters(config.adapters);
  const roles = applyRoles(effective, config.roles ?? {}, adapters);
  const mapped = roles.effective;
  const capabilities = checkCapabilities(mapped, adapters, {
    acknowledgeLocalRunner: config.acknowledgeLocalRunners,
  });
  const policy = permissionsView(mapped, config);
  const machineDiagnostics = [
    ...roles.diagnostics,
    ...capabilities,
    ...policy.diagnostics,
  ];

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

  // factory.yaml was renamed after the factory was registered: a run refuses until it is
  // registered again, so the map says so too.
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

  const mappedRoles = new Set(Object.keys(config.roles ?? {}));
  let blueprint: MapBlueprintView | undefined;
  const settingDiagnostics: Diagnostic[] = [];
  try {
    blueprint = blueprintView(mapped, config);
  } catch (error) {
    // A setting the schema allows but the executor's reader refuses: say so instead of a blank page.
    if (!(error instanceof ConfigError)) throw error;
    settingDiagnostics.push({
      code: "x-ofs/unreadable-setting",
      severity: "error",
      message: error.message,
      file: "factory.yaml",
    });
    readiness.other.push(error.message);
  }
  // Last, so that everything a run would refuse on is counted: the roles, the adapters, the
  // checkouts, the policy, the rename, and a setting the executor's readers cannot read.
  readiness.canRun =
    readiness.unmappedRoles.length === 0 &&
    readiness.missingAdapters.length === 0 &&
    readiness.missingCheckouts.length === 0 &&
    readiness.other.length === 0 &&
    readiness.renamed === undefined;

  const all = sortDiagnostics([
    ...diagnostics,
    ...machineDiagnostics,
    ...renameDiagnostics,
    ...settingDiagnostics,
  ]).map(diagnosticView);
  const factoryView: FactoryMapResponse["factory"] = { ...base.factory };
  if (mapped.description !== undefined)
    factoryView.description = mapped.description;
  factoryView.repositories = mapped.repositories.map(repoLabel);
  const response: FactoryMapResponse = {
    ...base,
    factory: factoryView,
    workers: workerViews(mapped, blueprint, mappedRoles),
    components: mapped.components.map((c) => ({
      kind: c.kind,
      ref: c.ref,
      version: c.version,
      source: c.source,
    })),
    permissions: policy.permissions,
    diagnostics: all,
    readiness,
  };
  if (blueprint) response.blueprint = blueprint;
  return response;
}
