/**
 * `proofSummary(events)`: the criteria of a task with their status and evidence, read from the
 * task's events alone. Pure: no store, no file system. Events are read loosely by their `type`
 * string, so logs with event types this version does not know (for example review events) work.
 */
import { z } from "zod";
import type {
  CriterionStatus,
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
  let recorded: (ProofPlanRecordedPayload & { stage: string }) | undefined;
  let approved: ProofPlanApprovedPayload | undefined;
  const evidence = new Map<
    string,
    ProofEvidenceCollectedPayload & { stage?: string }
  >();
  let tamper: Array<ProofTamperFlaggedPayload & { stage?: string }> = [];
  let lastCollection:
    | { stage?: string; visit: number; attempt: number }
    | undefined;

  for (const e of events) {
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
      case "proof.plan.recorded":
        recorded = {
          ...(p as ProofPlanRecordedPayload),
          stage: e.stage ?? "",
        };
        approved = undefined;
        evidence.clear();
        tamper = [];
        lastCollection = undefined;
        break;
      case "proof.plan.approved": {
        const payload = p as ProofPlanApprovedPayload;
        if (recorded && payload.planDigest === recorded.planDigest)
          approved = payload;
        break;
      }
      case "proof.agent_evidence.ignored":
        summary.agentEvidenceIgnored.push(
          stageLast(p as ProofAgentEvidenceIgnoredPayload, e.stage),
        );
        break;
      case "proof.evidence.collected": {
        const payload = p as ProofEvidenceCollectedPayload;
        if (!recorded || payload.planDigest !== recorded.planDigest) break;
        const key = stageFirst(e.stage, {
          visit: payload.visit,
          attempt: payload.attempt,
        });
        if (
          !lastCollection ||
          lastCollection.stage !== key.stage ||
          lastCollection.visit !== key.visit ||
          lastCollection.attempt !== key.attempt
        ) {
          // A new collection replaces the evidence and tamper flags of the previous one.
          evidence.clear();
          tamper = [];
          lastCollection = key;
        }
        evidence.set(payload.criterion, stageLast(payload, e.stage));
        break;
      }
      case "proof.tamper.flagged":
        tamper.push(stageLast(p as ProofTamperFlaggedPayload, e.stage));
        break;
      default:
        break;
    }
  }
  summary.tamper = lastCollection
    ? tamper.filter(
        (t) =>
          t.stage === lastCollection?.stage &&
          t.visit === lastCollection.visit &&
          t.attempt === lastCollection.attempt,
      )
    : [];

  if (!recorded) return summary;
  summary.plan = {
    digest: recorded.planDigest,
    stage: recorded.stage,
    visit: recorded.visit,
    gate: recorded.gate,
    approved: approved !== undefined,
    commands: recorded.commands,
    unproven: recorded.unproven,
  };
  if (approved) {
    summary.plan.approvedBy = approved.by;
    summary.plan.approvedChoice = approved.choice;
  }
  for (const c of recorded.plan.criteria) {
    const ev = evidence.get(c.id);
    const item: CriterionSummary = ev
      ? {
          id: c.id,
          text: c.text,
          type: c.proof?.type ?? null,
          status: ev.status,
          reason: ev.reason,
          evidence: ev,
        }
      : {
          id: c.id,
          text: c.text,
          type: c.proof?.type ?? null,
          status:
            c.proof === null
              ? "unproven"
              : c.proof.type === "human"
                ? "needs_human"
                : "not_collected",
          reason:
            c.proof === null
              ? "the plan gives no proof method for this criterion"
              : c.proof.type === "human"
                ? "a person must check this criterion"
                : "no evidence was collected for it",
        };
    summary.criteria.push(item);
  }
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
  summary.commits.repositories = [...repos.values()];

  if (!summary.plan.approved)
    summary.notProven.push(
      `The proof plan (sha256 ${short(recorded.planDigest)}) was not approved by a person.`,
    );
  for (const c of summary.criteria) {
    switch (c.status) {
      case "passed":
        break;
      case "failed":
        summary.notProven.push(
          `${c.id}: the runtime's proof failed: ${c.reason}`,
        );
        break;
      case "unproven":
        summary.notProven.push(
          `${c.id}: no proof method; carried as unproven.`,
        );
        break;
      case "needs_human":
        summary.notProven.push(
          `${c.id}: needs a human${c.evidence?.instructions ? ` (${c.evidence.instructions})` : ""}; the runtime does not prove it.`,
        );
        break;
      case "not_collected":
        summary.notProven.push(
          `${c.id}: no evidence was collected (no evidence stage ran on this plan).`,
        );
        break;
    }
  }
  const single =
    summary.commits.repositories.length === 1
      ? summary.commits.repositories[0]
      : undefined;
  if (
    single &&
    summary.commits.finalHead !== null &&
    single.headCommit !== null &&
    single.headCommit !== summary.commits.finalHead
  ) {
    summary.notProven.push(
      `The task's last commit ${short(summary.commits.finalHead)} is later than the commit ${short(single.headCommit)} the evidence was collected on; the later changes were not proven.`,
    );
  }
  for (const t of summary.tamper) {
    summary.notProven.push(
      `${t.criterion}: the task ${t.change} the existing test file ${t.file}; check that the test still tests what it did.`,
    );
  }
  summary.allProven =
    summary.plan.approved &&
    summary.criteria.length > 0 &&
    summary.criteria.every((c) => c.status === "passed");
  return summary;
}
