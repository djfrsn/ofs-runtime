/**
 * What the executor asks the proof feature at each step. Every function returns nothing (or no
 * events) for a factory without proof settings, so such a factory runs exactly as before.
 */
import { noteActor } from "../exec/actor.js";
import {
  criteriaChangeText,
  gateAnswerActor,
  type CriteriaChange,
} from "../exec/answerer.js";
import type { CommandEnvRule } from "../exec/command-env.js";
import { taskWorkspacePath } from "../exec/home.js";
import {
  newEvent,
  type EventContext,
  type GateMode,
  type NewEvent,
  type OfsEvent,
} from "../exec/events.js";
import { workEvents } from "../exec/rounds.js";
import type { Store } from "../exec/store.js";
import type { PreparedWorkspace } from "../exec/workspace.js";
import type { EffectiveFactory, Gate, Json, Stage } from "../model/types.js";
import { repoLabel } from "../registry/remote.js";
import { loggedWorktrees, WorkspaceError } from "../registry/manifest.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import { headOf } from "./checkout.js";
import { collectEvidence, type TaskRepo } from "./collect.js";
import {
  checkPlan,
  findAgentEvidence,
  PLAN_KEY,
  planCommands,
  planDigest,
  planState,
  renderPlanText,
  type PlanContext,
  type PlanTextOptions,
} from "./plan.js";
import type {
  ProofPlanApprovedPayload,
  ProofPlanRecordedPayload,
} from "./types.js";
import {
  collectsEvidence,
  factoryProofSettings,
  proofPlanSettings,
  usesProof,
} from "./settings.js";
import { criteriaSincePlan } from "./summary.js";

function repositories(factory: EffectiveFactory): string[] {
  return factory.repositories
    .filter((r) => !r.deferred)
    .map((r) => repoLabel(r));
}

function planContext(factory: EffectiveFactory): PlanContext {
  return {
    repositories: repositories(factory),
    allowUnproven: factoryProofSettings(factory).allowUnproven,
  };
}

/** A stage with a proof setting: a plan stage or an evidence stage. */
function hasProofSetting(stage: Stage): boolean {
  return proofPlanSettings(stage) !== undefined || collectsEvidence(stage);
}

/** `needs_gate` for the plan gate is refused: the plan is approved only after it is recorded. */
export function refuseGateRequest(
  stage: Stage,
  gate: string,
): string | undefined {
  const settings = proofPlanSettings(stage);
  if (settings?.gate !== gate) return undefined;
  return `gate ${gate} approves the proof plan; it opens by itself when you finish the stage with the plan in "${PLAN_KEY}". Finish the stage instead of asking for it`;
}

/** How the plan text names the approving answers, the plan digest and the factory's setup command. */
function planTextOptions(
  factory: EffectiveFactory,
  recorded: ProofPlanRecordedPayload,
): PlanTextOptions {
  const options: PlanTextOptions = {
    approve: recorded.approve,
    digest: recorded.planDigest,
  };
  const setup = factoryProofSettings(factory).setup;
  if (setup !== undefined) options.setup = setup;
  return options;
}

/** The events to log for a stage's outputs, and why the outputs are rejected (when they are). */
interface StageOutputCheck {
  reject?: string;
  events: NewEvent[];
}

/**
 * After a stage turn's outputs passed the output schema: records agent-supplied evidence as
 * ignored (on stages with a proof setting), and validates the plan of a plan stage.
 */
export function checkStageOutputs(
  factory: EffectiveFactory,
  stage: Stage,
  outputs: Json,
  at: { visit: number; attempt: number },
  context: Partial<EventContext>,
): StageOutputCheck {
  if (!hasProofSetting(stage)) return { events: [] };
  const events: NewEvent[] = [];
  const agent = findAgentEvidence(outputs);
  if (agent)
    events.push(
      newEvent(
        "proof.agent_evidence.ignored",
        {
          visit: at.visit,
          attempt: at.attempt,
          keys: agent.keys,
          digest: agent.digest,
        },
        context,
      ),
    );
  if (proofPlanSettings(stage) !== undefined) {
    const checked = checkPlan(outputs, planContext(factory));
    if (!checked.ok) return { reject: checked.error, events };
  }
  return { events };
}

/** The `proof.plan.recorded` event of a plan stage whose outputs were accepted. */
export function planRecorded(
  factory: EffectiveFactory,
  stage: Stage,
  visit: number,
  outputs: Json,
  context: Partial<EventContext>,
): NewEvent[] {
  const settings = proofPlanSettings(stage);
  if (!settings) return [];
  const checked = checkPlan(outputs, planContext(factory));
  if (!checked.ok) return [];
  const setup = factoryProofSettings(factory).setup;
  return [
    newEvent(
      "proof.plan.recorded",
      {
        visit,
        planDigest: planDigest(checked.plan),
        gate: settings.gate,
        approve: settings.approve,
        plan: checked.plan,
        unproven: checked.unproven,
        commands: planCommands(checked.plan, setup),
      },
      context,
    ),
  ];
}

/** The prompt of the plan gate: the gate's prompt, then the full plan with every command. */
export function planGatePrompt(
  factory: EffectiveFactory,
  stage: Stage,
  gate: Gate,
  visit: number,
  events: () => readonly OfsEvent[],
): string | undefined {
  const settings = proofPlanSettings(stage);
  if (settings?.gate !== gate.name) return undefined;
  const { recorded } = planState(events());
  if (!recorded || recorded.stage !== stage.name || recorded.visit !== visit)
    return undefined;
  const text = renderPlanText(
    recorded.plan,
    planTextOptions(factory, recorded),
  );
  return `${gate.prompt.trim()}\n\n${text}`;
}

/**
 * `proof.plan.approved` when a person answered the plan gate with an approving answer. A delegate's
 * answer does not approve a plan (334): the evidence a task is judged by rests on a person
 * having read the plan, so this is one of the places that keeps requiring a person.
 */
export function planApproval(
  stage: Stage,
  gate: {
    id: string;
    gate: string;
    mode: GateMode;
    choice?: string;
    answeredBy?: string;
    /** The delegate that answered, when one did; a delegate never approves a plan. */
    delegate?: string;
  },
  visit: number,
  events: () => readonly OfsEvent[],
  context: Partial<EventContext>,
): NewEvent[] {
  const settings = proofPlanSettings(stage);
  if (
    settings?.gate !== gate.gate ||
    gate.mode !== "completion" ||
    gate.choice === undefined ||
    gate.delegate !== undefined ||
    !settings.approve.includes(gate.choice)
  )
    return [];
  const log = events();
  const { recorded } = planState(log);
  if (!recorded || recorded.stage !== stage.name || recorded.visit !== visit)
    return [];
  const payload: ProofPlanApprovedPayload = {
    planDigest: recorded.planDigest,
    planStage: stage.name,
    planVisit: visit,
    gateId: gate.id,
    gate: gate.gate,
    choice: gate.choice,
    by: gate.answeredBy ?? "unknown",
  };
  noteActor(payload, gateAnswerActor(log, gate.id));
  return [newEvent("proof.plan.approved", payload, context)];
}

/** Why an evidence stage may not start: no plan, or the latest plan is not approved. */
export function evidenceStartRefusal(
  stage: Stage,
  events: () => readonly OfsEvent[],
): string | undefined {
  if (!collectsEvidence(stage)) return undefined;
  const { recorded, approved } = planState(events());
  if (!recorded)
    return `stage ${stage.name} collects evidence, but the task has no proof plan; a plan stage must record one and a person must approve it before implementation starts`;
  if (!approved) {
    return `stage ${stage.name} collects evidence, but the latest proof plan (from stage ${recorded.stage}, sha256 ${recorded.planDigest.slice(0, 12)}) is not approved; a person must answer gate ${recorded.gate} with ${recorded.approve.join(" or ")} first`;
  }
  return undefined;
}

/**
 * The stage a task enters in place of `target` when an edge after a gate's answer leads there:
 * the stage that recorded the task's proof plan, when an answer changed the criteria since
 * (`ofs answer --criteria` and its single flags). A new plan is then made, and approved at its
 * gate, under the criteria in force before any proof runs again; from the plan stage the task
 * goes on by that stage's own edges. Undefined when no plan is older than the criteria, when
 * the edge leads to the plan stage anyway, and when that stage is not among `siblings`, the
 * stages the edge can lead to (an answer that would need it is refused, `rework-criteria.ts`).
 */
export function stageToPlanAgain(
  factory: EffectiveFactory,
  events: readonly OfsEvent[],
  siblings: readonly string[],
  target: string,
): string | undefined {
  if (!usesProof(factory)) return undefined;
  const { recorded } = planState(events);
  if (!recorded || recorded.stage === target) return undefined;
  if (!siblings.includes(recorded.stage)) return undefined;
  return criteriaSincePlan(events) === undefined ? undefined : recorded.stage;
}

/** What the runtime does with the plan when an evidence stage's turn ends. */
const PROOF_RUNS =
  "When your turn ends and the checks pass, the runtime commits your work and then proves each criterion of the approved plan itself, in a clean checkout of the final commit (untracked and ignored files, such as installed dependencies, are not there). Results or evidence you report are ignored.";

/**
 * What a worker is told about a plan that is older than the criteria in force: the plan's
 * criteria are the earlier ones, its proofs still run and still reject (changing what is proven
 * takes a new plan a person approves), and the list in force is what the change is judged by.
 */
function stalePlanNote(change: CriteriaChange): string {
  return `This plan was approved before the criteria were ${criteriaChangeText(change)}. The criteria it lists are the earlier ones, not the ones in force: those are the list under "Acceptance criteria", which a review judges, and the plan has no proof for them. The runtime still runs the plan's proofs, and one that fails still rejects your result, because changing what is proven takes a new plan that a person approves. Build to the criteria in force. If a proof of the plan cannot pass while they hold, do not give up a criterion in force to make it pass: say which proof no longer fits and why.`;
}

/** Extra prompt text for plan and evidence stages (empty for other stages). */
export function proofPrompt(
  factory: EffectiveFactory,
  stage: Stage,
  events: () => readonly OfsEvent[],
): string {
  if (!usesProof(factory)) return "";
  const plan = proofPlanSettings(stage);
  if (plan) {
    const change = criteriaSincePlan(events())?.criteriaChange;
    const again =
      change === undefined
        ? ""
        : `\nThe task's criteria were ${criteriaChangeText(change)}, after its last proof plan was recorded: that plan no longer stands. Make this plan for the criteria in force, the list under "Acceptance criteria", and give each the id it has there.`;
    return `\n\n${planInstructions(factory, plan.gate)}${again}`;
  }
  if (collectsEvidence(stage)) {
    const log = events();
    const { recorded } = planState(log);
    if (!recorded) return "";
    const change = criteriaSincePlan(log)?.criteriaChange;
    return [
      "",
      "",
      "## Proof",
      PROOF_RUNS,
      ...(change === undefined ? [] : ["", stalePlanNote(change)]),
      "",
      renderPlanText(recorded.plan, planTextOptions(factory, recorded)),
    ].join("\n");
  }
  return "";
}

function planInstructions(factory: EffectiveFactory, gate: string): string {
  const repos = repositories(factory);
  const settings = factoryProofSettings(factory);
  const example = {
    criteria: [
      {
        id: "c1",
        text: "The bug is fixed: add(2, 3) returns 5",
        proof: {
          type: "test",
          run: "node --test add.test.mjs",
          files: ["add.test.mjs"],
        },
      },
      {
        id: "c2",
        text: "The whole test suite passes",
        proof: { type: "command", run: "node --test" },
      },
    ],
  };
  return [
    "## Proof plan",
    `List the acceptance criteria of the request and how each will be proven, under the key "${PLAN_KEY}" of your outputs:`,
    "```json",
    JSON.stringify({ [PLAN_KEY]: example }, null, 2),
    "```",
    "Proof types (each `run` is a shell command, run from the repository root):",
    "- `command`: `run` exits 0 on the final commit.",
    "- `test`: `run` runs the named test `files`; it must FAIL on the base commit (with these test files added) and PASS on the final commit.",
    '- `screenshot`: `run` (a browser script) writes the image `files` into `$OFS_EVIDENCE_DIR`, once per entry of `viewports` ([{ "width", "height" }], given as `$OFS_VIEWPORT_WIDTH` and `$OFS_VIEWPORT_HEIGHT`), and exits 0.',
    "- `video`: like screenshot, writing recorded `files`; `viewports` optional.",
    "- `metric`: the last line `run` prints is a number; `direction` (lower or higher is better) with `bound` and/or `minChange` against the base commit.",
    "- `artifact`: a file at `path` in the final commit, checked by `digest` (sha256) or by `run` (`$OFS_ARTIFACT` is its path).",
    "- `human`: what only a person can check (`instructions`); never passes automatically.",
    settings.allowUnproven
      ? 'A criterion without "proof" is carried as unproven.'
      : "Every criterion needs a proof; a plan with a criterion without one is rejected.",
    repos.length > 1
      ? `Name the repository of each proof ("repository": one of ${repos.join(", ")}).`
      : "",
    `The runtime runs these commands itself after implementation, in clean checkouts (no installed dependencies, no untracked files). A person approves the plan at gate \`${gate}\` before implementation starts. Do not report results: they are ignored.`,
  ]
    .filter((l) => l !== "")
    .join("\n");
}

/**
 * The task's git worktrees with their current head commits and the base commits from the task's
 * log (decision 235). Throws a `WorkspaceError` when the manifest is missing or disagrees.
 */
async function taskRepos(
  factory: EffectiveFactory,
  store: Store,
  taskId: string,
  workspace: PreparedWorkspace,
): Promise<TaskRepo[]> {
  const record = workspaceRecord(workEvents(store, taskId));
  const taskDir = taskWorkspacePath(store.paths, taskId);
  const out: TaskRepo[] = [];
  for (const wt of loggedWorktrees(taskDir, record)) {
    if (!wt.present) continue;
    out.push({
      repository: wt.repository,
      dir: wt.path,
      baseCommit: wt.baseCommit,
      headCommit: await headOf(wt.path),
    });
  }
  // A provider that keeps no manifest (one git work tree): the base the log holds for it.
  if (record?.repos.length === 0 && workspace.git && record.baseCommit) {
    const only = repositories(factory);
    const single = only.length === 1 ? only[0] : undefined;
    out.push({
      repository: single ?? "workspace",
      dir: workspace.cwd,
      baseCommit: record.baseCommit,
      headCommit: await headOf(workspace.cwd),
    });
  }
  return out;
}

export interface EvidenceOutcome {
  events: NewEvent[];
  /** Set when a criterion failed: the reason and the feedback for the agent. */
  failed?: { reason: string; details: string };
  /** Set when evidence cannot be collected at all (the task fails). */
  fatal?: string;
}

/** Collects the evidence of an evidence stage (after its checks and the runtime's commit). */
export async function stageEvidence(input: {
  factory: EffectiveFactory;
  store: Store;
  taskId: string;
  stage: Stage;
  visit: number;
  attempt: number;
  workspace: PreparedWorkspace;
  /** The machine's rule for the environment of a command the runtime runs (`commands.env.pass`). */
  commands?: CommandEnvRule | undefined;
  /** What the runtime sets for the task's commands; it wins over the rule's names. */
  env: NodeJS.ProcessEnv;
  context: Partial<EventContext>;
}): Promise<EvidenceOutcome> {
  if (!collectsEvidence(input.stage)) return { events: [] };
  const { recorded, approved } = planState(
    workEvents(input.store, input.taskId),
  );
  if (!recorded || !approved)
    return {
      events: [],
      fatal:
        evidenceStartRefusal(input.stage, () =>
          workEvents(input.store, input.taskId),
        ) ?? "no approved proof plan",
    };
  let repos: TaskRepo[];
  try {
    repos = await taskRepos(
      input.factory,
      input.store,
      input.taskId,
      input.workspace,
    );
  } catch (error) {
    if (!(error instanceof WorkspaceError)) throw error;
    return { events: [], fatal: error.message };
  }
  const needsRepo = recorded.plan.criteria.some(
    (c) => c.proof !== null && c.proof.type !== "human",
  );
  if (needsRepo && repos.length === 0) {
    return {
      events: [],
      fatal: `stage ${input.stage.name} collects evidence, but the task has no git worktree to prove the plan in`,
    };
  }
  const result = await collectEvidence({
    store: input.store,
    taskId: input.taskId,
    stage: input.stage.name,
    visit: input.visit,
    attempt: input.attempt,
    planDigest: recorded.planDigest,
    plan: recorded.plan,
    repos,
    settings: factoryProofSettings(input.factory),
    commands: input.commands,
    env: input.env,
  });
  const events: NewEvent[] = [
    ...result.evidence.map((p) =>
      newEvent("proof.evidence.collected", p, input.context),
    ),
    ...result.tamper.map((p) =>
      newEvent("proof.tamper.flagged", p, input.context),
    ),
  ];
  const failed = result.evidence.filter((e) => e.status === "failed");
  if (failed.length === 0) return { events };
  const details = failed
    .map((e) => {
      const last = e.runs[e.runs.length - 1];
      const tail = last
        ? (last.output.excerpt?.tail || last.output.excerpt?.head || "").trim()
        : "";
      return [
        `criterion ${e.criterion} (${e.type ?? "none"}): ${e.reason}`,
        tail !== "" ? `last output:\n${tail}` : "",
      ]
        .filter(Boolean)
        .join("\n");
    })
    .join("\n\n");
  return {
    events,
    failed: {
      reason: `the runtime could not prove ${failed.length === 1 ? "criterion" : "criteria"} ${failed.map((e) => e.criterion).join(", ")}`,
      details,
    },
  };
}
