/** Which reviewers a task may have, once the agents that may not work on it are left out. */
import {
  NoAgentError,
  type AttendedRule,
  type Passing,
} from "../exec/attended.js";
import type { RiskTier } from "../exec/events.js";
import type { EffectiveWorker } from "../model/types.js";
import type { RoleMapping } from "../registry/config.js";
import { workerRole } from "./roles.js";
import { reviewerCandidates, type ReviewerCandidate } from "./select.js";
import { notReviewers, type ReviewerRef } from "./turns.js";

interface EligibleReviewers {
  candidates: ReviewerCandidate[];
  /** Set when one was passed over. */
  passing?: Passing;
}

/**
 * The reviewers to choose from for a task, and who was passed over among them because nobody
 * attends it (`rule`; undefined for any other task). Throws `NoAgentError` when none is left.
 */
export function eligibleReviewers(
  worker: EffectiveWorker,
  mapping: RoleMapping | undefined,
  tier: RiskTier,
  rule: AttendedRule | undefined,
): EligibleReviewers {
  const { harness, id } = worker;
  const all = reviewerCandidates(mapping, harness, tier);
  if (rule === undefined) return { candidates: all };
  const passed = all
    .filter(({ adapter }) => !rule.mayRun(adapter))
    .map(({ adapter, model }) => ({ harness: adapter, model }));
  const [first] = passed;
  if (first === undefined) return { candidates: all };
  const passing: Passing = { passed };
  const role = workerRole(worker);
  if (role !== undefined) passing.role = role;
  const candidates = reviewerCandidates(mapping, harness, tier, rule.mayRun);
  if (candidates.length === 0)
    throw new NoAgentError(id, passing, rule.advice(id, first));
  return { candidates, passing };
}

/** Who had reviewed a merged change, and what the role of each review maps to. */
export interface Reviewed {
  reviewers: readonly ReviewerRef[];
  mappings: readonly (RoleMapping | undefined)[];
}

/**
 * Who may check a merged change (docs/review.md, "An agent that checks after the merge"): the
 * strongest models, as at high risk, of the entries that did not review it; else those entries on
 * their standard models; else the same with only the last reviewer left out; else anyone.
 */
export function eligibleCheckers(
  worker: EffectiveWorker,
  mapping: RoleMapping | undefined,
  rule: AttendedRule | undefined,
  { reviewers, mappings }: Reviewed,
): EligibleReviewers {
  const strong = eligibleReviewers(worker, mapping, "high", rule);
  const { harness } = worker;
  const standard = reviewerCandidates(mapping, harness, "medium", rule?.mayRun);
  const maps = [mapping, ...mappings];
  for (const some of [reviewers, reviewers.slice(-1)])
    for (const among of [strong.candidates, standard]) {
      const candidates = notReviewers(among, maps, some);
      if (candidates.length > 0) return { ...strong, candidates };
    }
  return strong;
}
