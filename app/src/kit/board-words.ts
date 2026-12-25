/**
 * How the Scorers and the Benchmarks pages write a share, money, a time and a score: as their
 * boards do (`81%`, `$2.40`, `≥ $41.20`, `Dec 18, 09:12`, `0.92`). The kit's own (`kit/format.ts`)
 * write a time as `2026-12-18 09:12:00` and a number with its unit after a space; the pages that
 * use those keep them.
 */

/** A share of 0 to 1 as a whole number of percent with its sign: `81%`. */
export const percentWords = (share: number) => `${Math.round(share * 100)}%`;

const MONEY = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

/** `$2.40`. */
export const moneyWords = (usd: number) => MONEY.format(usd);

/** `≥ $41.20`: what the adapters reported, which is a lower bound. */
export const atLeastWords = (usd: number) => `≥ ${moneyWords(usd)}`;

/** An amount under a cent is not written as nothing. */
export const smallMoney = (usd: number) =>
  usd > 0 && usd < 0.005 ? "under $0.01" : moneyWords(usd);

/**
 * What judge calls cost together: what the adapters reported, a lower bound; where none did, the
 * runtime's estimate, said so; null where there is neither.
 */
export function costValue(cost: {
  readonly usd: number | null;
  readonly estimatedUsd: number | null;
}): string | null {
  const { usd, estimatedUsd } = cost;
  if (usd !== null)
    return usd > 0 && usd < 0.005 ? smallMoney(usd) : atLeastWords(usd);
  return estimatedUsd === null ? null : `~${moneyWords(estimatedUsd)}`;
}

const DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

const CLOCK = new Intl.DateTimeFormat("en-US", {
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** `Dec 18`, where the reader is; a text that is no time, as it was given. */
export function dayWords(at: string): string {
  const time = new Date(at);
  return Number.isNaN(time.getTime()) ? at : DAY.format(time);
}

/** `Dec 18, 09:12`, where the reader is; a text that is no time, as it was given. */
export function dateWords(at: string): string {
  const time = new Date(at);
  if (Number.isNaN(time.getTime())) return at;
  return `${DAY.format(time)}, ${CLOCK.format(time)}`;
}

/** A score of 0 to 1 with two decimals: `0.92`. */
export const scoreWords = (score: number) => score.toFixed(2);
