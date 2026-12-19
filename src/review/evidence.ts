/**
 * What a reviewer is told besides the diff: the acceptance criteria and the evidence the runtime
 * collected. Read from the task's event log only, never from an agent's conversation or summary.
 *
 * The criteria and the proof evidence come from the proof feature's own reader
 * (`proofSummary`, docs/proof.md); the check results come from `check.ran` events.
 */
import { proofSummary } from "../proof/summary.js";

/** The fields of a logged event this module reads. */
export interface LooseEvent {
  type: string;
  stage?: string;
  payload: unknown;
}

export interface Criterion {
  id?: string;
  text: string;
}

export interface ProofEvidence {
  criterionId: string;
  proofType: string;
  status: string;
  summary: string;
}

export interface CheckEvidence {
  stage: string;
  name: string;
  command: string;
  passed: boolean;
  exitCode: number | null;
  timedOut: boolean;
}

export interface ReviewContext {
  /** `proof-plan` when the task has an approved proof plan; otherwise the task's request is the criterion. */
  criteriaSource: "proof-plan" | "request";
  criteria: Criterion[];
  /** Latest evidence per criterion; empty when the runtime collected none. */
  proof: ProofEvidence[];
  /** Latest result of each check command, per stage and check name. */
  checks: CheckEvidence[];
}

function obj(v: unknown): Record<string, unknown> | undefined {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

/** Reads the criteria and evidence of a task from its events. */
export function readReviewContext(
  events: readonly LooseEvent[],
  request: string,
): ReviewContext {
  const checks = new Map<string, CheckEvidence>();
  for (const event of events) {
    const p = obj(event.payload);
    if (!p || event.type !== "check.ran" || typeof p["name"] !== "string")
      continue;
    const stage = event.stage ?? "?";
    checks.set(`${stage}\u0000${p["name"]}`, {
      stage,
      name: p["name"],
      command: str(p["command"]) ?? "",
      passed: p["passed"] === true,
      exitCode: typeof p["exitCode"] === "number" ? p["exitCode"] : null,
      timedOut: p["timedOut"] === true,
    });
  }
  // Only a plan a person approved gives the criteria; evidence is the latest the runtime collected under it.
  const summary = proofSummary(events);
  if (summary.plan?.approved && summary.criteria.length > 0) {
    const proof: ProofEvidence[] = summary.criteria
      .filter((c) => c.status !== "not_collected")
      .map((c) => ({
        criterionId: c.id,
        proofType: c.type ?? "none",
        status: c.status.replace("_", " "),
        summary: c.reason,
      }));
    return {
      criteriaSource: "proof-plan",
      criteria: summary.criteria.map((c) => ({ id: c.id, text: c.text })),
      proof,
      checks: [...checks.values()],
    };
  }
  return {
    criteriaSource: "request",
    criteria: [{ text: request }],
    proof: [],
    checks: [...checks.values()],
  };
}
