/**
 * Choosing the most independent reviewer available, relative to the author of the change.
 *
 *   1. a different model family (provider): `different-family`;
 *   2. else a different model of the same family: `different-model`;
 *   3. else the same model in a new session: `same-model-new-session`.
 *
 * Ties go to the first listed (the role's own mapping, then its `candidates` in order).
 *
 * At high risk the reviewer is an `escalation` model: only the listed entries that have one are
 * candidates, each on its escalation model, and the most independent of those wins. When no
 * entry has one, every entry stays a candidate on its standard model, marked `escalationMissing`.
 */
import type { ReviewIndependence, RiskTier } from "../exec/events.js";
import type { EffectiveHarness } from "../model/types.js";
import { deriveFamily, modelId, type RoleMapping } from "./roles.js";

export interface ReviewerCandidate {
  adapter: string;
  model: string;
  reasoningLevel?: string;
  family: string;
  /** The escalation model of the listed entry (high risk). */
  escalated: boolean;
  /** High risk, and no listed entry has an escalation model: the standard model is used. */
  escalationMissing: boolean;
}

export interface AuthorModel {
  adapter: string;
  model: string;
  family: string;
}

export interface ReviewerChoice {
  candidate: ReviewerCandidate;
  independence: ReviewIndependence;
}

const RANK = {
  "different-family": 3,
  "different-model": 2,
  "same-model-new-session": 1,
} satisfies Record<ReviewIndependence, number>;

interface Listed {
  adapter: string;
  model: string;
  reasoningLevel?: string | undefined;
  family?: string | undefined;
  escalation?:
    | {
        adapter?: string | undefined;
        model: string;
        reasoningLevel?: string | undefined;
        family?: string | undefined;
      }
    | undefined;
}

function toCandidate(entry: Listed, tier: RiskTier): ReviewerCandidate {
  const high = tier === "high";
  if (high && entry.escalation) {
    const e = entry.escalation;
    const adapter = e.adapter ?? entry.adapter;
    // A family set on the entry still applies to its escalation on the same adapter.
    const family =
      e.family ??
      (adapter === entry.adapter ? entry.family : undefined) ??
      deriveFamily(adapter, e.model);
    const out: ReviewerCandidate = {
      adapter,
      model: e.model,
      family,
      escalated: true,
      escalationMissing: false,
    };
    if (e.reasoningLevel !== undefined) out.reasoningLevel = e.reasoningLevel;
    return out;
  }
  const out: ReviewerCandidate = {
    adapter: entry.adapter,
    model: entry.model,
    family: entry.family ?? deriveFamily(entry.adapter, entry.model),
    escalated: false,
    escalationMissing: high,
  };
  if (entry.reasoningLevel !== undefined)
    out.reasoningLevel = entry.reasoningLevel;
  return out;
}

/**
 * The reviewers a review stage may use, in order. Without a mapping (no machine config, as in
 * the executor's own tests) the only candidate is the review worker's own harness. An adapter that
 * `mayRun` refuses is left out, as an entry's own and as an escalation's; none may be left.
 */
export function reviewerCandidates(
  mapping: RoleMapping | undefined,
  fallback: EffectiveHarness,
  tier: RiskTier,
  mayRun: (adapter: string) => boolean = () => true,
): ReviewerCandidate[] {
  const named: Listed[] = mapping
    ? [mapping, ...(mapping.candidates ?? [])]
    : [
        {
          adapter: fallback.type,
          model: fallback.model,
          reasoningLevel: fallback.reasoningLevel,
        },
      ];
  const listed = named.map((entry) =>
    entry.escalation === undefined ||
    mayRun(entry.escalation.adapter ?? entry.adapter)
      ? entry
      : { ...entry, escalation: undefined },
  );
  // High risk: an escalation model reviews when the mapping names one anywhere.
  const escalating =
    tier === "high"
      ? listed.filter((entry) => entry.escalation !== undefined)
      : [];
  const eligible =
    escalating.length > 0
      ? escalating
      : listed.filter(({ adapter }) => mayRun(adapter));
  return eligible.map((entry) => toCandidate(entry, tier));
}

export function independence(
  candidate: Pick<ReviewerCandidate, "adapter" | "model" | "family">,
  author: AuthorModel,
): ReviewIndependence {
  if (candidate.family !== author.family) return "different-family";
  if (
    modelId(candidate.adapter, candidate.model) !==
    modelId(author.adapter, author.model)
  )
    return "different-model";
  return "same-model-new-session";
}

/** The most independent candidate; ties go to the first listed. */
export function chooseReviewer(
  candidates: readonly ReviewerCandidate[],
  author: AuthorModel,
): ReviewerChoice {
  let best: ReviewerChoice | undefined;
  for (const c of candidates) {
    const level = independence(c, author);
    if (!best || RANK[level] > RANK[best.independence])
      best = { candidate: c, independence: level };
  }
  if (!best) throw new Error("no reviewer candidate");
  return best;
}
