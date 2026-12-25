/** How the verdict of a benchmark run writes a share, points, money and a list. */
import type { LikelyRange } from "./verdict-types.js";

export const counted = (count: number, one: string): string =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/** `a`, `a and b`, `a, b and c`. */
export const listed = (parts: readonly string[]): string =>
  parts.length < 2
    ? parts.join("")
    : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1) ?? ""}`;

const percent = (share: number): string => `${Math.round(share * 100)}%`;
export const scoreText = (score: number): string => score.toFixed(2);

const between = (
  { low, high }: LikelyRange,
  write: (n: number) => string,
): string => `likely between ${write(low)} and ${write(high)}`;

export const percentRange = (range: LikelyRange): string =>
  between(range, percent);
export const scoreRange = (range: LikelyRange): string =>
  between(range, scoreText);

/** A difference of two scores, above 0, in hundredths; one that rounds to none is not called none. */
const hundredths = (difference: number): string => {
  const points = Math.round(difference * 100);
  return points === 0 ? "less than 1" : String(points);
};

/** `19 points`, `less than 1 point`. */
export function pointsText(difference: number): string {
  const points = hundredths(difference);
  return `${points} ${points === "1" || points === "less than 1" ? "point" : "points"}`;
}

/** `between 7 and 47 points`; both ends are above 0. */
export const pointsRange = ({ low, high }: LikelyRange): string =>
  `${between({ low, high }, hundredths)} ${Math.round(high * 100) <= 1 ? "point" : "points"}`;

const MONEY = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

/** `$5.20`; an amount under a cent is not written as nothing. */
export const moneyText = (usd: number): string =>
  usd > 0 && usd < 0.005 ? "under $0.01" : MONEY.format(usd);

/** What part one cost is of a larger one: `46%`. */
export function partText(cost: number, of: number): string {
  const part = Math.round((cost / of) * 100);
  if (part === 0 && cost > 0) return "less than 1%";
  return part >= 100 ? "just under 100%" : `${part}%`;
}

/** `38s`, `24m`, `1h 02m`. */
export function timeText(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes === 0) return `${Math.round(ms / 1000)}s`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return hours === 0
    ? `${rest}m`
    : `${hours}h ${String(rest).padStart(2, "0")}m`;
}
