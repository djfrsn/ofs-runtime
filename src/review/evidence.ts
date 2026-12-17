/**
 * What a reviewer is told besides the diff: the acceptance criteria and the evidence the runtime
 * collected. Read from the task's event log only, never from an agent's conversation or summary.
 *
 * The proof events (`proof.plan.recorded`, `proof.evidence.collected`) are written by the proof
 * plan feature, which may be absent: they are read loosely by type string, in this one function,
 * so it can be swapped for that feature's own reader.
 */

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
  criteriaSource: 'proof-plan' | 'request';
  criteria: Criterion[];
  /** Latest evidence per criterion; empty when the runtime collected none. */
  proof: ProofEvidence[];
  /** Latest result of each check command, per stage and check name. */
  checks: CheckEvidence[];
}

function obj(v: unknown): Record<string, unknown> | undefined {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' ? v : undefined;
}

/** Reads the criteria and evidence of a task from its events. */
export function readReviewContext(events: readonly LooseEvent[], request: string): ReviewContext {
  let plan: Criterion[] | undefined;
  const proof = new Map<string, ProofEvidence>();
  const checks = new Map<string, CheckEvidence>();
  for (const event of events) {
    const p = obj(event.payload);
    if (!p) continue;
    if (event.type === 'proof.plan.recorded' && Array.isArray(p.criteria)) {
      plan = p.criteria
        .map(obj)
        .filter((c): c is Record<string, unknown> => c !== undefined && typeof c.text === 'string')
        .map((c) => (typeof c.id === 'string' ? { id: c.id, text: c.text as string } : { text: c.text as string }));
    } else if (event.type === 'proof.evidence.collected' && typeof p.criterionId === 'string') {
      proof.set(p.criterionId, {
        criterionId: p.criterionId,
        proofType: str(p.proofType) ?? 'unknown',
        status: str(p.status) ?? 'unknown',
        summary: str(p.summary) ?? '',
      });
    } else if (event.type === 'check.ran' && typeof p.name === 'string') {
      const stage = event.stage ?? '?';
      checks.set(`${stage}\u0000${p.name}`, {
        stage,
        name: p.name,
        command: str(p.command) ?? '',
        passed: p.passed === true,
        exitCode: typeof p.exitCode === 'number' ? p.exitCode : null,
        timedOut: p.timedOut === true,
      });
    }
  }
  if (plan && plan.length > 0) return { criteriaSource: 'proof-plan', criteria: plan, proof: [...proof.values()], checks: [...checks.values()] };
  return { criteriaSource: 'request', criteria: [{ text: request }], proof: [...proof.values()], checks: [...checks.values()] };
}
