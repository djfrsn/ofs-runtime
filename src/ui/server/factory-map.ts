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
  type StageSettings,
} from "../../exec/config.js";
import { onlyOnRequest } from "../../exec/edge-gate.js";
import { checkCapabilities } from "../../harness/capabilities.js";
import { resolveAdapters } from "../../harness/adapters.js";
import { validateFactory } from "../../load/index.js";
import { sortDiagnostics } from "../../load/diagnostics.js";
import type {
  Diagnostic,
  EffectiveFactory,
  EffectiveHarness,
  EffectiveWorker,
  Gate,
  Scope,
  Stage,
} from "../../model/types.js";
import { collectsEvidence, proofPlanSettings } from "../../proof/settings.js";
import {
  componentSourceOptions,
  type MachineConfig,
  type RegisteredFactory,
} from "../../registry/config.js";
import { workerIcon } from "../../resolve/worker-icon.js";
import { addGroup, addLook } from "./map-looks.js";
import { repoLabel } from "../../registry/remote.js";
import {
  applyRoles,
  machineRoles,
  workerRole,
  workerRoleAdapters,
} from "../../review/roles.js";
import {
  reviewerCandidates,
  type ReviewerCandidate,
} from "../../review/select.js";
import type {
  DiagnosticView,
  FactoryMapResponse,
  MapBlueprintView,
  MapCheckView,
  MapGateView,
  MapReadinessView,
  MapReviewerCandidateView,
  MapReviewerPlanView,
  MapScopeView,
  MapStageView,
  MapWorkerView,
} from "./api-types.js";
import { usualBranch } from "../../runtime/usual-branch.js";
import type { UiContext } from "./context.js";
import { noPermissions, permissionsView } from "./map-permissions.js";
import { edgeViews, otherRoutes, picksRoute } from "./map-routes.js";
import { readinessOf, renamed } from "./map-readiness.js";

/** The factory folder is gone: nothing can be loaded from it. */
function missingRoot(entry: RegisteredFactory): DiagnosticView {
  return {
    code: "factory/folder-missing",
    severity: "error",
    message: `the factory folder of ${entry.name} is gone; register it again from its new place, or remove it: ofs unregister ${entry.name}`,
  };
}

/**
 * The folder the map reads the factory from: its working tree, or the commit its source branch
 * names as last fetched, from the copy a task or `ofs register` wrote (a viewer neither fetches
 * nor writes a copy; 417). A source that cannot be read, or a commit not copied yet, is a
 * diagnostic that names the setting.
 */
export async function mapRoot(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
): Promise<{ root: string } | { problem: DiagnosticView }> {
  // A branch is read from git, also when the checkout is on a branch without the folder.
  if (entry.source === undefined)
    return existsSync(entry.path)
      ? { root: entry.path }
      : { problem: missingRoot(entry) };
  const sources = await import("../../registry/factory-source.js");
  try {
    const read = await sources.readSource(entry, env, {
      withState: false,
      fetch: false,
      copy: false,
    });
    return { root: read.root };
  } catch (error) {
    if (!(error instanceof sources.FactorySourceError)) throw error;
    return {
      problem: {
        code: "factory/source",
        severity: "error",
        message: error.message,
      },
    };
  }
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

function opensBy(stage: Stage, gate: Gate): MapGateView["opens"] {
  if (onlyOnRequest(gate)) return "requested";
  if (gateCondition(gate) !== undefined) return "when";
  return gateSettings(stage, gate).openIf ? "openIf" : "always";
}

function gateViews(stage: Stage): MapGateView[] {
  return stage.gates.map((gate) => {
    const settings = gateSettings(stage, gate);
    const when = gateCondition(gate);
    const view: MapGateView = {
      name: gate.name,
      opens: opensBy(stage, gate),
      prompt: gate.prompt,
      outputs: gate.outputs,
    };
    if (when !== undefined) view.when = when;
    if (settings.openIf) view.openIf = settings.openIf.run;
    if (settings.answers) view.answers = settings.answers;
    if (picksRoute(stage, gate, settings.answers)) view.picksRoute = true;
    addLook(view, gate.ext);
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
 * the order the config lists them (the role's own mapping, then its `candidates`). The map must not show the first of them as if that model reviewed every task: the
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

/** The parts of a stage its declaration may leave out, in the order the view lists them. */
function addDeclared(
  view: MapStageView,
  stage: Stage,
  settings: StageSettings,
  harness: EffectiveHarness | undefined,
): void {
  if (harness?.reasoningLevel !== undefined)
    view.reasoningLevel = harness.reasoningLevel;
  if (stage.displayName !== undefined) view.displayName = stage.displayName;
  if (stage.description !== undefined) view.description = stage.description;
  if (stage.inputs !== undefined) view.inputs = stage.inputs;
  if (stage.outputs !== undefined) view.outputs = stage.outputs;
  if (settings.outputSchema !== undefined)
    view.outputSchema = settings.outputSchema;
}

/** A review stage's limits and the reviewers the policy would pick for its worker. */
function addReview(
  view: MapStageView,
  settings: NonNullable<StageSettings["review"]>,
  worker: EffectiveWorker | undefined,
  config: MachineConfig,
): void {
  const review: NonNullable<MapStageView["review"]> = {
    maxDiffBytes: settings.maxDiffBytes,
  };
  if (settings.author !== undefined) review.author = settings.author;
  view.review = review;
  const plan = reviewerPlan(worker, config);
  if (plan) view.reviewers = plan;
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
  const others = otherRoutes(stage, scope, settings);
  if (others.length > 0) view.otherRoutes = others;
  addDeclared(view, stage, settings, harness);
  if (settings.review)
    addReview(view, settings.review, factory.workers[stage.worker], config);
  const plan = proofPlanSettings(stage);
  if (plan) view.proofPlan = { gate: plan.gate, approve: plan.approve };
  if (collectsEvidence(stage)) view.collectsEvidence = true;
  if (stage.importedFrom !== undefined) view.importedFrom = stage.importedFrom;
  addLook(view, stage.ext);
  addGroup(view, stage.ext);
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
      icon: workerIcon(factory.root, worker),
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

/** The blueprint, and what made a setting in it unreadable. */
interface BlueprintRead {
  blueprint: MapBlueprintView | undefined;
  settingDiagnostics: Diagnostic[];
}

/** The blueprint, or why a setting in it cannot be read (also counted against running it). */
function readBlueprint(
  mapped: EffectiveFactory,
  config: MachineConfig,
  readiness: MapReadinessView,
): BlueprintRead {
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
  return { blueprint, settingDiagnostics };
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
  const source = await mapRoot(entry, ctx.home.env);
  if ("problem" in source) {
    return {
      ...base,
      diagnostics: [source.problem],
      readiness: { ...base.readiness, other: [source.problem.message] },
    };
  }

  const { effective, diagnostics } = await validateFactory(source.root, {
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
  const machine = { ...config, roles: machineRoles(config, effective) };
  const roles = applyRoles(effective, machine.roles ?? {}, adapters);
  const mapped = roles.effective;
  const capabilities = checkCapabilities(mapped, adapters, {
    acknowledgeLocalRunner: machine.acknowledgeLocalRunners,
    // The review policy picks one of a role's candidates per task, so the permission warning
    // covers every adapter the mapping reaches (docs/harness.md).
    alsoRunsOn: workerRoleAdapters(mapped, machine.roles ?? {}),
  });
  const policy = permissionsView(mapped, machine);
  const machineDiagnostics = [
    ...roles.diagnostics,
    ...capabilities,
    ...policy.diagnostics,
  ];

  const readiness = readinessOf(mapped, machine, adapters, machineDiagnostics);
  const renameDiagnostics = renamed(mapped, entry, readiness);

  const mappedRoles = new Set(Object.keys(machine.roles ?? {}));
  const { blueprint, settingDiagnostics } = readBlueprint(
    mapped,
    machine,
    readiness,
  );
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
  const usual = await usualBranch(mapped, config);
  if (usual !== undefined) factoryView.defaultBranch = usual;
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
