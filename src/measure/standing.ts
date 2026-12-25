/**
 * What may be said of a scorer at any time, validated or not: whether it is and why, how many
 * tasks it graded, what its judge cost, how many labels are done, and how often it gave the same
 * label twice. Everything that lists a scorer is made from this.
 */
import { z } from "zod";
import type { FactoryPaths } from "../exec/home.js";
import type { RawEventRow, Store } from "../exec/store.js";
import type { LoadedFactory } from "../model/types.js";
import type { CostSum } from "../numbers/cost.js";
import type { NumbersEvent } from "../numbers/facts.js";
import {
  averageCost,
  emptyScorerTally,
  SCORE_EVENT_TYPES,
  tallyScores,
  type ScorerTally,
  type VerdictSource,
} from "../numbers/measure.js";
import {
  scorerValidation,
  type AgreementRecord,
  type ValidationStatus,
} from "./agreement.js";
import { readLabels } from "./labels.js";
import type {
  AgreementFacts,
  SameTwice,
  ScorerCost,
  ScorerFacts,
} from "./scorer-facts.js";
import { effectiveScorers, type EffectiveScorer } from "./scorers.js";
import { judgeModelName, SAME_NEEDED } from "./trust.js";

export interface ScorerStanding {
  validation: ValidationStatus;
  /** The tasks it graded, under any rubric. */
  graded: number;
  cost: CostSum;
  /** Labels given under the current rubric. */
  labelled: number;
  /** The labels its validation needs. */
  needs: number;
  sameTwice?: SameTwice;
}

/** The scorers as the factory's files have them; undefined when they cannot be read. */
export function scorersIn(
  loaded: LoadedFactory | undefined,
): EffectiveScorer[] | undefined {
  if (loaded === undefined) return undefined;
  const own = loaded.factory.data["x-ofs"];
  try {
    return effectiveScorers({
      loaded,
      ext: own === undefined ? {} : { "x-ofs": own },
    });
  } catch {
    return undefined;
  }
}

/** The envelope of a stored event, as far as a tally reads it. */
const Envelope = z.object({
  type: z.string(),
  time: z.string(),
  adapter: z.string().optional(),
  model: z.string().optional(),
  payload: z.unknown(),
});

function numbersEvent(row: RawEventRow): NumbersEvent | undefined {
  try {
    const read = Envelope.safeParse(JSON.parse(row.body));
    if (!read.success) return undefined;
    const { adapter, model, ...rest } = read.data;
    const event: NumbersEvent = { ...rest, taskId: row.taskId };
    if (adapter !== undefined) event.adapter = adapter;
    if (model !== undefined) event.model = model;
    return event;
  } catch {
    return undefined;
  }
}

/** Every scorer's tally, read from the whole log. */
export function talliesOf(store: Store): Map<string, ScorerTally> {
  return tallyScores(
    (function* events() {
      for (const row of store.rawEvents({ types: SCORE_EVENT_TYPES })) {
        const event = numbersEvent(row);
        if (event !== undefined) yield event;
      }
    })(),
  );
}

/** Whether something was judged by the scorer as it is now: its rubric, and the model it names. */
export const isCurrent = (
  scorer: EffectiveScorer,
  source: VerdictSource,
): boolean =>
  source.rubricDigest === scorer.rubricDigest &&
  (scorer.model === undefined || judgeModelName(source) === scorer.model);

/** The last whole run of the current judge, else the last one that was stopped before its end. */
function sameTwiceOf(
  scorer: EffectiveScorer,
  { repeats }: ScorerTally,
): SameTwice | undefined {
  const runs = repeats.filter(({ source }) => isCurrent(scorer, source));
  const last = runs.findLast(({ same, of }) => same.size >= of) ?? runs.at(-1);
  if (last === undefined) return undefined;
  const labels = [...last.same.values()];
  return {
    same: labels.filter(Boolean).length,
    n: labels.length,
    of: last.of,
  };
}

/** Whether a whole run says that the rubric does not tell the judge what to answer. */
export const rubricUnclear = (twice: SameTwice | undefined): boolean =>
  twice !== undefined && twice.n >= twice.of && twice.same < SAME_NEEDED;

export function standingOf(
  paths: FactoryPaths,
  scorer: EffectiveScorer,
  tally: ScorerTally = emptyScorerTally(scorer.slug),
): ScorerStanding {
  const latest = tally.given.findLast(
    ({ source }) => source.rubricDigest === scorer.rubricDigest,
  )?.source;
  const standing: ScorerStanding = {
    validation: scorerValidation(paths, scorer, latest),
    graded: tally.tasks.size,
    cost: tally.cost,
    labelled: Object.keys(readLabels(paths, scorer).labels).length,
    needs: scorer.validation.minSamples,
  };
  const twice = sameTwiceOf(scorer, tally);
  if (twice !== undefined) standing.sameTwice = twice;
  return standing;
}

const usd = (n: number) => `$${n.toFixed(4)}`;
const calls = (n: number) => `${n} judge ${n === 1 ? "call" : "calls"}`;

/** `cost $0.4800, $0.0400 on average over 12 judge calls`; a cost nobody reported is said so. */
export function costWords(cost: CostSum): string {
  const all = cost.reported + cost.estimated + cost.notReported;
  if (all === 0) return "no judge call yet";
  const average = averageCost(cost);
  if (average === null) return `cost not reported by ${calls(all)}`;
  const parts: string[] = [];
  if (cost.usd !== null) parts.push(usd(cost.usd));
  if (cost.estimatedUsd !== null)
    parts.push(`~${usd(cost.estimatedUsd)} estimated`);
  const silent =
    cost.notReported === 0
      ? ""
      : ` (${cost.notReported} of them reported no cost)`;
  return `cost ${parts.join(" and ")}, ${average.estimated ? "~" : ""}${usd(average.usd)} on average over ${calls(all)}${silent}`;
}

export const costFacts = (cost: CostSum): ScorerCost => ({
  judgeCalls: cost.reported + cost.estimated + cost.notReported,
  usd: cost.usd,
  estimatedUsd: cost.estimatedUsd,
  notReported: cost.notReported,
  average: averageCost(cost),
});

export function agreementFacts(record: AgreementRecord): AgreementFacts {
  const { n, failed, passed, agreement, kappa, models, computedAt } = record;
  return { n, failed, passed, agreement, kappa, models, computedAt };
}

export function scorerFacts(
  scorer: Pick<EffectiveScorer, "slug" | "name" | "validation">,
  standing: ScorerStanding,
): ScorerFacts {
  const { validation, sameTwice } = standing;
  const facts: ScorerFacts = {
    slug: scorer.slug,
    name: scorer.name,
    validated: validation.validated,
    ...scorer.validation,
    labelled: standing.labelled,
    graded: standing.graded,
    cost: costFacts(standing.cost),
    rubricUnclear: rubricUnclear(sameTwice),
  };
  if (!validation.validated) facts.reason = validation.reason;
  if (validation.record !== undefined)
    facts.agreement = agreementFacts(validation.record);
  if (sameTwice !== undefined) facts.sameTwice = sameTwice;
  return facts;
}
