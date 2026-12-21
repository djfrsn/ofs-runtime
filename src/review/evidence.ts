/**
 * What a reviewer is told besides the diff: the acceptance criteria and the evidence the runtime
 * collected. Read from the task's event log only, never from an agent's conversation or summary.
 *
 * The criteria and the proof evidence come from the proof feature's own reader
 * (`proofSummary`, docs/proof.md); the check results come from `check.ran` events.
 */
import { z } from "zod";
import { proofSummary } from "../proof/summary.js";

/** The fields of a logged event this module reads. */
export interface LooseEvent {
  type: string;
  stage?: string;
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
   * `proof-plan` when the task has an approved proof plan; else `request-criteria` when criteria
   * were given with the request (`ofs run --criteria`); otherwise the task's request is the
   * criterion.
   */
  criteriaSource: "proof-plan" | "request-criteria" | "request";
  criteria: Criterion[];
  /** `request-criteria`: the request's own text, shown as context beside its criteria. */
  request?: string;
  /** Latest evidence per criterion; empty when the runtime collected none. */
  proof: ProofEvidence[];
  /** Latest result of each check command, per stage and check name. */
  checks: CheckEvidence[];
}

/** A `check.ran` payload as the reviewer sees it: a check without a name is skipped, other odd values fall back. */
const CheckRan = z.object({
  name: z.string(),
  command: z.string().catch(""),
  passed: z.unknown().optional(),
  exitCode: z.number().nullable().catch(null),
  timedOut: z.unknown().optional(),
});

/** The criteria `task.created` carries, as a reader of any log sees them: odd values give none. */
const Created = z.object({
  criteria: z.array(z.object({ id: z.string(), text: z.string() })).catch([]),
});

/** The criteria given with the task's request (`src/exec/criteria.ts`); empty without any. */
function requestCriteria(events: readonly LooseEvent[]): Criterion[] {
  const created = events.find((e) => e.type === "task.created");
  return Created.safeParse(created?.payload).data?.criteria ?? [];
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
  const given = requestCriteria(events);
  if (given.length > 0)
    return {
      criteriaSource: "request-criteria",
      criteria: given,
      request,
      proof: [],
      checks: [...checks.values()],
    };
  return {
    criteriaSource: "request",
    criteria: [{ text: request }],
    proof: [],
    checks: [...checks.values()],
  };
}
