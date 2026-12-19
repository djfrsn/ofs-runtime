/**
 * The words of the Numbers view's values. `money`, `duration` and `turnsWithNoCost` copy the
 * current page's `src/ui/web/format.ts` (the shared `format.ts` keeps them private): candidates
 * for `format.ts`. A value the log did not report is "not reported", never a zero.
 */
import type {
  MeasureView,
  NumbersResponse,
} from "../../../../src/ui/web/api-types.ts";
import { plural } from "../../format.ts";

export const NOT_REPORTED = "not reported";

export function money(usd: number): string {
  if (usd === 0) return "$0.00";
  if (Math.abs(usd) < 0.01) return `$${usd.toFixed(4)}`;
  if (Math.abs(usd) < 100) return `$${usd.toFixed(2)}`;
  return `$${Math.round(usd).toLocaleString("en-US")}`;
}

/** A duration: "45s", "12m", "3h 05m", "2d 4h". */
export function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const hours = Math.floor(m / 60);
  if (hours < 24) return `${hours}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** The words every cost with a gap carries: "2 turns reported no cost". */
export function turnsWithNoCost(n: number): string {
  return `${plural(n, "turn")} reported no cost`;
}

export const countText = (m: MeasureView): string =>
  m.value === null ? NOT_REPORTED : String(m.value);

export const costValue = (m: MeasureView): string =>
  m.value === null ? NOT_REPORTED : money(m.value);

export const durationValue = (m: MeasureView): string =>
  m.value === null ? NOT_REPORTED : duration(m.value);

export const shareValue = (m: MeasureView): string =>
  m.value === null ? NOT_REPORTED : `${Math.round(m.value * 100)}%`;

export const meanText = (mean: number | null): string =>
  mean === null ? "no task in this range" : `${mean.toFixed(2)} per task`;

function day(iso: string): string {
  return iso.slice(0, 10);
}

/**
 * The window the numbers are of, in words. `all` has no start of its own, so it says "all time"
 * with the dates of the first and the last task that finished — never the epoch.
 */
export function rangeWords(data: NumbersResponse): string {
  if (data.range.allTime !== true) {
    return `${day(data.range.from)} to ${day(data.range.to)}`;
  }
  if (data.finished === undefined) {
    return "all time · nothing has finished here yet";
  }
  return `all time · first finished ${day(data.finished.first)}, last finished ${day(data.finished.last)}`;
}

/** Where an empty range looked, for the sentence that says nothing finished there. */
export function rangeWhere(data: NumbersResponse): string {
  return data.range.allTime === true
    ? "in this scope"
    : `between ${day(data.range.from)} and ${day(data.range.to)}`;
}
