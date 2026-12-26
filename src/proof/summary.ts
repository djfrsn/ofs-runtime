/**
 * `proofSummary(events)`: the criteria of a task with their status and evidence, read from the
 * task's events alone. Pure: no store, no file system. Events are read loosely by their `type`
 * string, so logs with event types this version does not know (for example review events) work.
 */
import { z } from "zod";
import { criteriaInForce, type CriteriaChange } from "../exec/answerer.js";
import type {
  CriterionStatus,
  PlanCriterion,
  Proof,
  ProofAgentEvidenceIgnoredPayload,
  ProofEvidenceCollectedPayload,
  ProofPlanApprovedPayload,
  ProofPlanRecordedPayload,
  ProofTamperFlaggedPayload,
  ProofType,
} from "./types.js";

/** The fields of an event this module reads. `OfsEvent` fits it. */
export interface LooseEvent {
  type: string;
  stage?: string;
  taskId?: string;
  payload: unknown;
}

export type SummaryStatus = CriterionStatus | "not_collected";

export interface CriterionSummary {
  id: string;
  text: string;
  type: ProofType | null;
  status: SummaryStatus;
  /** Why it failed, or what an unproven, needs-human or not-collected criterion means. */
  reason: string;
  /** The latest evidence the runtime collected for it under the current plan. */
  evidence?: ProofEvidenceCollectedPayload & { stage?: string };
}

interface RuntimeCommit {
  stage?: string;
  visit: number;
  repository: string;
  commit: string;
  pathCount: number;
}

export interface ProofSummary {
  taskId: string | null;
  request: string | null;
  /** Latest task status in the log (`queued` when there is no checkpoint yet). */
  status: string;
  plan: {
    digest: string;
    stage: string;
    visit: number;
    gate: string;
    approved: boolean;
    approvedBy?: string;
    approvedChoice?: string;
    commands: string[];
    unproven: string[];
  } | null;
  criteria: CriterionSummary[];
  /**
   * The answer at a gate that replaced the criteria after the plan was recorded: `criteria` are
   * then the new ones, each unproven, since the plan has no proof for them. Absent otherwise.
   */
  criteriaChange?: CriteriaChange;
  /** Tamper flags of the latest evidence collection. */
  tamper: ProofTamperFlaggedPayload[];
  agentEvidenceIgnored: Array<
    ProofAgentEvidenceIgnoredPayload & { stage?: string }
  >;
  commits: {
    /** Base and head of the latest evidence (per repository). */
    repositories: Array<{
      repository: string;
      baseCommit: string | null;
      headCommit: string | null;
    }>;
    /** Every commit the runtime made (`workspace.committed`). */
    runtime: RuntimeCommit[];
    /** `headCommit` of the last `stage.ended` (null when the workspace is not one git worktree). */
    finalHead: string | null;
  };
  /** Plain statements of what was not proven, for the sheet's last section. */
  notProven: string[];
  /** True when there is an approved plan and the runtime proved every criterion. */
  allProven: boolean;
}

function short(sha: string | null | undefined): string {
  return sha ? sha.slice(0, 12) : "unknown";
}

/** The fields this module reads from events it does not own; any other value of them is ignored. */
const TaskCreated = z.object({ request: z.string() });
const StepCommitted = z.object({ status: z.string() });
const StageEnded = z.object({ headCommit: z.string() });
const WorkspaceCommitted = z
  .object({
    visit: z.unknown().optional(),
    repository: z.unknown().optional(),
    commit: z.unknown().optional(),
    pathCount: z.unknown().optional(),
  })
  .catch({
    visit: undefined,
    repository: undefined,
    commit: undefined,
    pathCount: undefined,
  });

/** `value` with the event's stage as its first key, when the event has one. */
function stageFirst<T extends object>(
  stage: string | undefined,
  value: T,
): T & { stage?: string } {
  if (stage === undefined) return value;
  return { stage, ...value };
}

/** A copy of `value` with the event's stage as its last key, when the event has one. */
function stageLast<T extends object>(
  value: T,
  stage: string | undefined,
): T & { stage?: string } {
  if (stage === undefined) return { ...value };
  return { ...value, stage };
}

type StagedEvidence = ProofEvidenceCollectedPayload & { stage?: string };
type StagedTamper = ProofTamperFlaggedPayload & { stage?: string };

/** One evidence collection: a visit and attempt of a stage. */
interface Collection {
  stage?: string;
  visit: number;
  attempt: number;
}

/** What the proof events read so far say: the current plan, its approval, and the latest collection. */
interface ProofLog {
  recorded: (ProofPlanRecordedPayload & { stage: string }) | undefined;
  approved: ProofPlanApprovedPayload | undefined;
  evidence: Map<string, StagedEvidence>;
  tamper: StagedTamper[];
  lastCollection: Collection | undefined;
}

function sameCollection(a: Collection | undefined, b: Collection): boolean {
  return (
    a !== undefined &&
    a.stage === b.stage &&
    a.visit === b.visit &&
    a.attempt === b.attempt
  );
}

/** Reads the task's own events: its request, status and the runtime's commits. */
function readTaskEvent(summary: ProofSummary, e: LooseEvent): void {
  const p = e.payload;
  switch (e.type) {
    case "task.created":
      summary.request = TaskCreated.safeParse(p).data?.request ?? null;
      break;
    case "step.committed": {
      const step = StepCommitted.safeParse(p);
      if (step.success) summary.status = step.data.status;
      break;
    }
    case "task.cancelled":
      summary.status = "cancelled";
      break;
    case "task.retried":
    case "task.reopened":
      summary.status = "queued";
      break;
    case "workspace.committed": {
      const w = WorkspaceCommitted.parse(p);
      summary.commits.runtime.push(
        stageFirst(e.stage, {
          visit: Number(w.visit),
          repository: String(w.repository),
          commit: String(w.commit),
          pathCount: Number(w.pathCount),
        }),
      );
      break;
    }
    case "stage.ended":
      summary.commits.finalHead =
        StageEnded.safeParse(p).data?.headCommit ?? null;
      break;
    default:
      break;
  }
}

/** Evidence of the current plan: a new collection replaces the evidence and tamper flags of the previous one. */
function readEvidence(
  log: ProofLog,
  payload: ProofEvidenceCollectedPayload,
  stage: string | undefined,
): void {
  if (!log.recorded || payload.planDigest !== log.recorded.planDigest) return;
  const key = stageFirst(stage, {
    visit: payload.visit,
    attempt: payload.attempt,
  });
  if (!sameCollection(log.lastCollection, key)) {
    log.evidence.clear();
    log.tamper = [];
    log.lastCollection = key;
  }
  log.evidence.set(payload.criterion, stageLast(payload, stage));
}

/** Reads the proof events: the plan, its approval, evidence, tamper flags and ignored agent evidence. */
function readProofEvent(
  summary: ProofSummary,
  log: ProofLog,
  e: LooseEvent,
): void {
  const p = e.payload;
  switch (e.type) {
    case "proof.plan.recorded":
      log.recorded = {
        ...(p as ProofPlanRecordedPayload),
        stage: e.stage ?? "",
      };
      log.approved = undefined;
      log.evidence.clear();
      log.tamper = [];
      log.lastCollection = undefined;
      break;
    case "proof.plan.approved": {
      const payload = p as ProofPlanApprovedPayload;
      if (log.recorded && payload.planDigest === log.recorded.planDigest)
        log.approved = payload;
      break;
    }
    case "proof.agent_evidence.ignored":
      summary.agentEvidenceIgnored.push(
        stageLast(p as ProofAgentEvidenceIgnoredPayload, e.stage),
      );
      break;
    case "proof.evidence.collected":
      readEvidence(log, p as ProofEvidenceCollectedPayload, e.stage);
      break;
    case "proof.tamper.flagged":
      log.tamper.push(stageLast(p as ProofTamperFlaggedPayload, e.stage));
      break;
    default:
      break;
  }
}

/** The tamper flags of the latest evidence collection. */
function latestTamper(log: ProofLog): ProofTamperFlaggedPayload[] {
  const last = log.lastCollection;
  return last
    ? log.tamper.filter(
        (t) =>
          t.stage === last.stage &&
          t.visit === last.visit &&
          t.attempt === last.attempt,
      )
    : [];
}

function planSummary(
  recorded: ProofPlanRecordedPayload & { stage: string },
  approved: ProofPlanApprovedPayload | undefined,
): NonNullable<ProofSummary["plan"]> {
  const plan: NonNullable<ProofSummary["plan"]> = {
    digest: recorded.planDigest,
    stage: recorded.stage,
    visit: recorded.visit,
    gate: recorded.gate,
    approved: approved !== undefined,
    commands: recorded.commands,
    unproven: recorded.unproven,
  };
  if (approved) {
    plan.approvedBy = approved.by;
    plan.approvedChoice = approved.choice;
  }
  return plan;
}

/** The status and reason of a criterion without evidence, from its proof method. */
function withoutEvidence(
  proof: Proof | null,
): Pick<CriterionSummary, "status" | "reason"> {
  if (proof === null)
    return {
      status: "unproven",
      reason: "the plan gives no proof method for this criterion",
    };
  if (proof.type === "human")
    return {
      status: "needs_human",
      reason: "a person must check this criterion",
    };
  return {
    status: "not_collected",
    reason: "no evidence was collected for it",
  };
}

function criterionSummary(
  c: PlanCriterion,
  ev: StagedEvidence | undefined,
): CriterionSummary {
  const head = { id: c.id, text: c.text, type: c.proof?.type ?? null };
  return ev
    ? { ...head, status: ev.status, reason: ev.reason, evidence: ev }
    : { ...head, ...withoutEvidence(c.proof) };
}

/**
 * The criteria an answer at a gate put in place of the plan's after the plan was recorded, and
 * that answer. Empty when none did: a plan recorded after such an answer is made from them. The
 * one reader of "the plan is older than the criteria in force": the summary, the review's brief
 * and the prompt of a stage that collects evidence (`hooks.ts`) ask it.
 */
export function criteriaSincePlan(
  events: readonly LooseEvent[],
): Pick<ProofSummary, "criteria" | "criteriaChange"> | undefined {
  const plan = events.findLastIndex((e) => e.type === "proof.plan.recorded");
  // Without a plan nothing is older than the criteria: an answer before the first plan (one
  // that approved proposed criteria, say) is what that plan is made from.
  if (plan < 0) return undefined;
  const { criteria, change } = criteriaInForce(events.slice(plan + 1));
  if (change === undefined) return undefined;
  return {
    criteriaChange: change,
    criteria: criteria.map((c) => ({
      ...c,
      type: null,
      status: "unproven",
      reason: `the criteria were ${change.gate === undefined ? "proposed" : `changed at gate ${change.gate}`} after the proof plan was recorded, and the plan has no proof for them`,
    })),
  };
}

/** Base and head of the latest evidence, per repository (first seen first). */
function evidenceRepositories(
  evidence: ReadonlyMap<string, StagedEvidence>,
): ProofSummary["commits"]["repositories"] {
  const repos = new Map<
    string,
    { repository: string; baseCommit: string | null; headCommit: string | null }
  >();
  for (const ev of evidence.values()) {
    if (ev.repository !== null && !repos.has(ev.repository))
      repos.set(ev.repository, {
        repository: ev.repository,
        baseCommit: ev.baseCommit,
        headCommit: ev.headCommit,
      });
  }
  return [...repos.values()];
}

/** Why a criterion is not proven, or undefined when it passed. */
function criterionNotProven(c: CriterionSummary): string | undefined {
  switch (c.status) {
    case "passed":
      return undefined;
    case "failed":
      return `${c.id}: the runtime's proof failed: ${c.reason}`;
    case "unproven":
      return `${c.id}: no proof method; carried as unproven.`;
    case "needs_human":
      return `${c.id}: needs a human${c.evidence?.instructions ? ` (${c.evidence.instructions})` : ""}; the runtime does not prove it.`;
    case "not_collected":
      return `${c.id}: no evidence was collected (no evidence stage ran on this plan).`;
  }
}

/** Plain statements of what was not proven, in the order the sheet prints them. */
function notProven(
  summary: ProofSummary,
  plan: NonNullable<ProofSummary["plan"]>,
): string[] {
  const out: string[] = [];
  if (!plan.approved)
    out.push(
      `The proof plan (sha256 ${short(plan.digest)}) was not approved by a person.`,
    );
  for (const c of summary.criteria) {
    const line = criterionNotProven(c);
    if (line !== undefined) out.push(line);
  }
  const { repositories, finalHead } = summary.commits;
  const single = repositories.length === 1 ? repositories[0] : undefined;
  if (
    single &&
    finalHead !== null &&
    single.headCommit !== null &&
    single.headCommit !== finalHead
  ) {
    out.push(
      `The task's last commit ${short(finalHead)} is later than the commit ${short(single.headCommit)} the evidence was collected on; the later changes were not proven.`,
    );
  }
  for (const t of summary.tamper) {
    out.push(
      `${t.criterion}: the task ${t.change} the existing test file ${t.file}; check that the test still tests what it did.`,
    );
  }
  return out;
}

/** The criteria of a task with status and evidence, from its events (in log order). */
export function proofSummary(events: readonly LooseEvent[]): ProofSummary {
  const summary: ProofSummary = {
    taskId: events[0]?.taskId ?? null,
    request: null,
    status: "queued",
    plan: null,
    criteria: [],
    tamper: [],
    agentEvidenceIgnored: [],
    commits: { repositories: [], runtime: [], finalHead: null },
    notProven: [],
    allProven: false,
  };
  const log: ProofLog = {
    recorded: undefined,
    approved: undefined,
    evidence: new Map(),
    tamper: [],
    lastCollection: undefined,
  };
  for (const e of events) {
    readTaskEvent(summary, e);
    readProofEvent(summary, log, e);
  }
  summary.tamper = latestTamper(log);

  const { recorded } = log;
  if (!recorded) return summary;
  const plan = planSummary(recorded, log.approved);
  summary.plan = plan;
  summary.criteria = recorded.plan.criteria.map((c) =>
    criterionSummary(c, log.evidence.get(c.id)),
  );
  Object.assign(summary, criteriaSincePlan(events));
  summary.commits.repositories = evidenceRepositories(log.evidence);
  summary.notProven = notProven(summary, plan);
  summary.allProven =
    plan.approved &&
    summary.criteria.length > 0 &&
    summary.criteria.every((c) => c.status === "passed");
  return summary;
}
