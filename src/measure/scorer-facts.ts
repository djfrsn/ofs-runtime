/**
 * What may be said of a scorer at any time, as data: `ofs score list --json` and the control
 * room's server give the same. Types alone, because the page reads them too.
 */

/** On the tasks the judge failed, or on those it passed: labels, and those on the judge's side. */
export interface SideCount {
  n: number;
  agreed: number;
}

export interface LabelCounts {
  /** Every label with a verdict of the judge beside it. */
  n: number;
  failed: SideCount;
  passed: SideCount;
}

/** What of an agreement record may be said at any time: counts, and no verdict. */
export interface AgreementFacts extends LabelCounts {
  /** Share of the very same label, and Cohen's kappa: both are reported and decide nothing. */
  agreement: number | null;
  kappa: number | null;
  /** The models that judged, each with how many of the labelled verdicts. */
  models: Array<{ model: string; n: number }>;
  computedAt: string;
}

/** How often the judge gave the same label when it was asked a second time. */
export interface SameTwice {
  same: number;
  n: number;
  /** How many are judged again in a whole run; more than `n` when it was stopped before its end. */
  of: number;
}

export interface ScorerCost {
  judgeCalls: number;
  /** Of the calls whose adapter reported a cost; null when none did. */
  usd: number | null;
  /** Of the others, as the runtime estimated it; null when it could for none. */
  estimatedUsd: number | null;
  /** The calls with neither: they are not read as zero. */
  notReported: number;
  /** Of one call; of the estimated ones, and then said so, when none reported a cost. */
  average: { usd: number; estimated: boolean } | null;
}

export interface ScorerFacts {
  slug: string;
  name: string;
  validated: boolean;
  /** Why it is not validated; absent when it is. */
  reason?: string;
  /** There when an agreement record is on the judge as it is now. */
  agreement?: AgreementFacts;
  /** What its validation needs. */
  minSamples: number;
  minAgreement: number;
  /** Labels given under the current rubric. */
  labelled: number;
  /** The tasks it graded, under any rubric. */
  graded: number;
  cost: ScorerCost;
  sameTwice?: SameTwice;
  /** A whole second judgement gave the same label too seldom. */
  rubricUnclear: boolean;
}
