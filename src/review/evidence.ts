/**
 * What a reviewer is told besides the diff: the acceptance criteria and the evidence the runtime
 * collected. Read from the task's event log only, never from an agent's conversation or summary.
 *
 * The criteria and the proof evidence come from the proof feature's own reader
 * (`proofSummary`, docs/proof.md); the check results come from `check.ran` events.
 */
import { z } from "zod";
import {
  criteriaChangesSince,
  criteriaInForce,
  type CriteriaChange,
  type CriterionChange,
} from "../exec/answerer.js";
import type { AskedAnswer } from "../exec/edge-gate.js";
import { proofSummary } from "../proof/summary.js";

/** The fields of a logged event this module reads. */
export interface LooseEvent {
  type: string;
  stage?: string;
  time?: string;
  payload: unknown;
}

interface Criterion {
  id?: string;
  text: string;
}

interface ProofEvidence {
  criterionId: string;
  proofType: string;
  status: string;
  summary: string;
}

interface CheckEvidence {
  stage: string;
  name: string;
  command: string;
  passed: boolean;
  exitCode: number | null;
  timedOut: boolean;
}

export interface ReviewContext {
  /**
   * `proof-plan` when the task has an approved proof plan and no answer at a gate replaced the
   * criteria after it was recorded; else `request-criteria` when criteria were given with the
   * request (`ofs run --criteria`) or at a gate (`ofs answer --criteria`); otherwise the task's
   * request is the criterion.
   */
  criteriaSource: "proof-plan" | "request-criteria" | "request";
  criteria: Criterion[];
  /** `request-criteria`: the answer at a gate they come from, when one replaced the first ones. */
  change?: CriteriaChange;
  /**
   * `request-criteria`: what answers at gates did to single criteria since the task's last
   * review. Absent before the first review and when nothing changed since the last.
   */
  sinceLastReview?: CriterionChange[];
  /** `request-criteria`: the request's own text, shown as context beside its criteria. */
  request?: string;
  /** Latest evidence per criterion; empty when the runtime collected none. */
  proof: ProofEvidence[];
  /** Latest result of each check command, per stage and check name. */
  checks: CheckEvidence[];
  /** The task's open recorded decisions, one per line (`exec/decisions.ts`); absent when it has none. */
  decisions?: string[];
  /** The answers to what the task's agents asked mid-work (`askedAnswers`); absent when there is none. */
  answers?: AskedAnswer[];
}

/** A `check.ran` payload as the reviewer sees it: a check without a name is skipped, other odd values fall back. */
const CheckRan = z.object({
  name: z.string(),
  command: z.string().catch(""),
  passed: z.unknown().optional(),
  exitCode: z.number().nullable().catch(null),
  timedOut: z.unknown().optional(),
});

/**
 * What answers at gates did to the criteria since the last review of the task was accepted; none
 * before its first. A review is a stage that wrote a `risk.computed` (`rounds.ts`).
 */
function changesSinceLastReview(
  events: readonly LooseEvent[],
): CriterionChange[] {
  const reviews = new Set(
    events.filter((e) => e.type === "risk.computed").map((e) => e.stage),
  );
  const last = events.findLastIndex(
    (e) => e.type === "output.accepted" && reviews.has(e.stage),
  );
  return last < 0 ? [] : criteriaChangesSince(events, last + 1);
}

/** The context with the task's open recorded decisions, when it has any. */
export function withDecisions(
  context: ReviewContext,
  decisions: string[] | undefined,
): ReviewContext {
  return decisions === undefined ? context : { ...context, decisions };
}

/** The context with the answers to what the task's agents asked mid-work, when there are any. */
export function withAnswers(
  context: ReviewContext,
  answers: AskedAnswer[],
): ReviewContext {
  return answers.length === 0 ? context : { ...context, answers };
}

/** Reads the criteria and evidence of a task from its events. */
export function readReviewContext(
  events: readonly LooseEvent[],
  request: string,
): ReviewContext {
  const checks = new Map<string, CheckEvidence>();
  for (const event of events) {
    if (event.type !== "check.ran") continue;
    const parsed = CheckRan.safeParse(event.payload);
    if (!parsed.success) continue;
    const p = parsed.data;
    const stage = event.stage ?? "?";
    checks.set(`${stage}\u0000${p.name}`, {
      stage,
      name: p.name,
      command: p.command,
      passed: p.passed === true,
      exitCode: p.exitCode,
      timedOut: p.timedOut === true,
    });
  }
  // Only a plan a person approved gives the criteria; evidence is the latest the runtime collected under it.
  const summary = proofSummary(events);
  if (
    summary.plan?.approved &&
    summary.criteria.length > 0 &&
    summary.criteriaChange === undefined
  ) {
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
  const given = criteriaInForce(events);
  if (given.criteria.length > 0) {
    const context: ReviewContext = {
      criteriaSource: "request-criteria",
      ...given,
      request,
      proof: [],
      checks: [...checks.values()],
    };
    const since = changesSinceLastReview(events);
    if (since.length > 0) context.sinceLastReview = since;
    return context;
  }
  return {
    criteriaSource: "request",
    criteria: [{ text: request }],
    proof: [],
    checks: [...checks.values()],
  };
}
