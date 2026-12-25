/**
 * Which model judges for a scorer (docs/measure.md, "Which model judges"): the one the scorer
 * names, else the most independent one this machine has set up for a role, by the rule a reviewer is
 * chosen by (`src/review/select.ts`). The one that did the work is always a candidate, so there is
 * always a judge.
 */
import type { ReviewIndependence } from "../exec/events.js";
import { deriveFamily, modelId, type RoleMapping } from "../review/roles.js";
import {
  chooseReviewer,
  independence,
  reviewerCandidates,
  type ReviewerCandidate,
} from "../review/select.js";
import type { DoneBy } from "./evidence.js";

/** A model that may judge, on its adapter. */
export type JudgeCandidate = Pick<
  ReviewerCandidate,
  "adapter" | "model" | "family" | "reasoningLevel"
>;

export interface ChosenJudge {
  adapter: string;
  model: string;
  reasoningLevel?: string;
  /** Against the model that did the work. */
  independence: ReviewIndependence;
}

/** Every model one mapping names: its own, its candidates' and their escalations'. */
function modelsOf(mapping: RoleMapping): ReviewerCandidate[] {
  const own = { type: mapping.adapter, model: mapping.model };
  return [
    ...reviewerCandidates(mapping, own, "medium"),
    ...reviewerCandidates(mapping, own, "high").filter((c) => c.escalated),
  ];
}

/**
 * The models the machine has set up for its roles, the reviewer's first: that role is the one that
 * judges work, and of two equally independent models the first is taken. One on an adapter this
 * machine does not know, or without a name, is left out.
 */
export function judgeCandidates(
  roles: Readonly<Record<string, RoleMapping>>,
  known: (adapter: string) => boolean,
): JudgeCandidate[] {
  const { reviewer, ...others } = roles;
  const mappings = Object.values(others);
  if (reviewer !== undefined) mappings.unshift(reviewer);
  return mappings
    .flatMap(modelsOf)
    .filter((c) => c.model !== "" && known(c.adapter));
}

export function chooseJudge(input: {
  /** The model the scorer names, on the machine's default adapter. */
  named: { adapter: string; model: string } | undefined;
  candidates: readonly JudgeCandidate[];
  doneBy: DoneBy;
}): ChosenJudge {
  const { named, candidates, doneBy } = input;
  // A mapping may say whose model it is; the same model elsewhere is then the same company's.
  const withFamily = ({ adapter, model }: DoneBy) => ({
    adapter,
    model,
    family:
      candidates.find(
        (c) =>
          c.adapter === adapter &&
          modelId(c.adapter, c.model) === modelId(adapter, model),
      )?.family ?? deriveFamily(adapter, model),
  });
  const author = withFamily(doneBy);
  if (named !== undefined)
    return { ...named, independence: independence(withFamily(named), author) };
  const flags = { escalated: false, escalationMissing: false };
  const { candidate, independence: level } = chooseReviewer(
    [...candidates, author].map((c) => ({ ...c, ...flags })),
    author,
  );
  const chosen: ChosenJudge = {
    adapter: candidate.adapter,
    model: candidate.model,
    independence: level,
  };
  if (candidate.reasoningLevel !== undefined)
    chosen.reasoningLevel = candidate.reasoningLevel;
  return chosen;
}
