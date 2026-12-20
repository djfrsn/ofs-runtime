/**
 * The words of the Numbers view's values, from the shared formatting (`format.ts`). A value the
 * log did not report is "not reported", never a zero.
 */
import type {
  MeasureView,
  NumbersResponse,
} from "../../../../src/ui/server/api-types.ts";
import { money, msText, NOT_REPORTED, pctText } from "../../format.ts";

export const countText = (m: MeasureView): string =>
  m.value === null ? NOT_REPORTED : String(m.value);

export const costValue = (m: MeasureView): string =>
  m.value === null ? NOT_REPORTED : money(m.value);

/** An estimated amount, marked as an estimate so it reads as nothing else. */
export const estimatedValue = (m: MeasureView): string =>
  m.value === null ? NOT_REPORTED : `~${money(m.value)}`;

export const durationValue = (m: MeasureView): string => msText(m.value);

export const shareValue = (m: MeasureView): string => pctText(m.value);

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
