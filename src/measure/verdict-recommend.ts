/**
 * Which configuration of a comparison is named for what (docs/measure.md, "The verdict"). A cost
 * that is not known for every trial is a lower bound; a comparison it could turn round is not made.
 */
import { rangeOf } from "./verdict-draws.js";
import type {
  LikelyRange,
  VerdictConfiguration,
  VerdictPick,
  VerdictRecommendation,
} from "./verdict-types.js";
import {
  counted,
  listed,
  partText,
  percentRange,
  pointsRange,
  pointsText,
  scoreText,
} from "./verdict-words.js";

/** A configuration with every score, and its Overall in each draw. */
export interface Rated {
  shown: VerdictConfiguration;
  overall: number;
  draws: readonly number[];
}

interface Lead {
  other: Rated;
  range: LikelyRange;
}

const nameOf = ({ shown }: Rated): string => shown.name;
const usdOf = ({ shown }: Rated): number => shown.cost.usd ?? 0;
const known = ({ shown }: Rated): boolean => shown.cost.known;
const passedOf = ({ shown }: Rated): string =>
  `${shown.passed} of ${shown.counted}`;

/** The range of how much better the first is than the second, over the same draws. */
const leadOver = (one: Rated, other: Rated): Lead => ({
  other,
  range: rangeOf(one.draws.map((value, i) => value - (other.draws[i] ?? NaN))),
});

const pick = (one: Rated, text: string): VerdictPick => ({
  name: nameOf(one),
  value: `${scoreText(one.overall)} · ${one.shown.cost.text}`,
  text,
});

/** `19 points lower, for 46% of the cost`: `one` beside a better one that costs more. */
function tradeText(one: Rated, better: Rated): string {
  const lower = better.overall - one.overall;
  const points =
    lower === 0 ? "the same Overall" : `${pointsText(lower)} lower`;
  return known(one) && known(better)
    ? `${points}, for ${partText(usdOf(one), usdOf(better))} of the cost`
    : points;
}

interface Cheapest {
  cheapest: Rated | undefined;
  unsure: Rated[];
}

/**
 * The cheapest of them, and the ones that could be cheaper for all that is known: with one of
 * those there is no cheapest. Of two that cost the same the better one is first.
 */
function cheapestOf(ranked: readonly Rated[]): Cheapest {
  const cheapest = ranked
    .filter(known)
    .reduce<Rated | undefined>(
      (least, one) =>
        least === undefined || usdOf(one) < usdOf(least) ? one : least,
      undefined,
    );
  const unsure = ranked.filter(
    (one) =>
      !known(one) && (cheapest === undefined || usdOf(one) < usdOf(cheapest)),
  );
  return { cheapest, unsure };
}

const notSaid = (unsure: readonly Rated[]): VerdictPick => ({
  text: `Not said: what ${listed(unsure.map(nameOf))} ${unsure.length === 1 ? "costs is not known for all of its trials, and it" : "cost is not known for all of their trials, and one of them"} could be the cheapest.`,
});

function efficientOf(best: Rated, notWorse: readonly Rated[]): VerdictPick {
  const { cheapest, unsure } = cheapestOf(notWorse);
  if (cheapest === undefined || unsure.length > 0) return notSaid(unsure);
  return pick(
    cheapest,
    cheapest === best
      ? "The cheapest configuration that was not shown to be worse. It has the best Overall too."
      : `The cheapest configuration that was not shown to be worse than ${nameOf(best)}: ${tradeText(cheapest, best)}.`,
  );
}

function lowestCostOf(ranked: readonly Rated[]): VerdictPick {
  const half = ranked.filter(({ shown }) => shown.passed * 2 >= shown.counted);
  if (half.length === 0)
    return { text: "No configuration got at least half of its trials right." };
  const { cheapest, unsure } = cheapestOf(half);
  if (cheapest === undefined || unsure.length > 0) return notSaid(unsure);
  return pick(
    cheapest,
    `The cheapest with at least half of its trials right: ${passedOf(cheapest)}.`,
  );
}

/** How much better each of the two could still be, where the range of the lead holds 0. */
function couldBe({ of, over, low, high }: VerdictRecommendation["lead"]) {
  const first = `${of} could still be up to ${pointsText(high)} better`;
  const second = `${over} up to ${pointsText(-low)}`;
  if (high > 0 && low < 0) return `${first}, or ${second}.`;
  if (high > 0) return `${first}, or the two are the same.`;
  if (low < 0) return `${second} better, or the two are the same.`;
  return "Nothing in the run tells the two apart.";
}

function unknownCost(ranked: readonly Rated[]): string | undefined {
  const parts = ranked
    .filter((one) => !known(one))
    .map(
      ({ shown }) =>
        `What a trial of ${shown.name} costs is not known for all of its trials (${shown.cost.note.toLowerCase()}).`,
    );
  return parts.length === 0 ? undefined : parts.join(" ");
}

/** For two configurations or more; `what` is what the points of a lead are of. */
export function recommend(
  rated: readonly Rated[],
  what: string,
): VerdictRecommendation | undefined {
  const ranked = rated.toSorted((a, b) => b.overall - a.overall);
  const [best] = ranked;
  if (best === undefined) return undefined;
  const leads = ranked.slice(1).map((other) => leadOver(best, other));
  const open = leads.filter(({ range }) => range.low <= 0);
  const [shown] = open.length > 0 ? open : leads;
  if (shown === undefined) return undefined;
  const lead = { of: nameOf(best), over: nameOf(shown.other), ...shown.range };
  const costs = unknownCost(ranked);
  const rest = {
    lead,
    cheapest: lowestCostOf(ranked),
    ...(costs !== undefined && { unknownCost: costs }),
  };
  if (open.length > 0)
    return {
      ...rest,
      text: `${lead.of} passed ${passedOf(best)} trials and ${lead.over} ${passedOf(shown.other)}. ${couldBe(lead)}`,
      efficient: efficientOf(best, [best, ...open.map(({ other }) => other)]),
      trades: [],
    };
  const { correctness } = best.shown;
  const range =
    correctness?.range === undefined
      ? ""
      : `, ${percentRange(correctness.range)}`;
  return {
    ...rest,
    winner: lead.of,
    text: `${passedOf(best)} trials passed${range}. Its lead over ${lead.over} is ${pointsRange(lead)} of ${what}.`,
    efficient: pick(best, "Every other configuration was shown to be worse."),
    trades: ranked
      .slice(1)
      .filter((one) => known(one) && known(best) && usdOf(one) < usdOf(best))
      .map((one) => `${nameOf(one)}: ${tradeText(one, best)}`),
  };
}

/** `opus passed 52 of 60 trials and sonnet 36 of 60. A trial of opus costs $5.20 and of sonnet $2.40.` */
export function summaryOf(
  configurations: readonly VerdictConfiguration[],
  rest: string,
): string {
  const [first, ...others] = configurations;
  if (first === undefined) return "No configuration ran.";
  const passed = listed([
    `${first.name} passed ${first.passed} of ${counted(first.counted, "trial")}`,
    ...others.map((c) => `${c.name} ${c.passed} of ${c.counted}`),
  ]);
  const costs = configurations.map(({ name, cost }) => ({
    of: `of ${name}`,
    is: cost.known ? cost.text : cost.text.toLowerCase(),
  }));
  const cost = listed(
    costs.map(({ of, is }, i) =>
      i === 0 ? `A trial ${of} cost ${is}` : `${of} ${is}`,
    ),
  );
  return [`${passed}.`, `${cost}.`, rest].filter((s) => s !== "").join(" ");
}
