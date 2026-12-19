/**
 * The words and numbers of the Measure view, as the current page writes them
 * (`src/ui/web/views/measure.ts` and `src/ui/web/format.ts`, which this package cannot import).
 * A value that was not reported says so, never zero.
 */

export const NOT_REPORTED = "not reported";

/** A share as a whole percentage, or "not reported". */
export function pctText(value: number | null): string {
  return value === null ? NOT_REPORTED : `${Math.round(value * 100)}%`;
}

/** A benchmark cost, to four decimals as the report of `ofs bench` prints it: these sums are small. */
export function usd(value: number): string {
  return `$${value.toFixed(4)}`;
}

/** A benchmark cost, or "not reported". */
export function benchCost(value: number | null): string {
  return value === null ? NOT_REPORTED : usd(value);
}

/** A duration: "45s", "12m", "3h 05m", "2d 4h". */
function duration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const hours = Math.floor(m / 60);
  if (hours < 24) return `${hours}h ${String(m % 60).padStart(2, "0")}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
}

/** A duration in milliseconds, or "not reported". */
export function msText(value: number | null): string {
  return value === null ? NOT_REPORTED : duration(value);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/** Local date and time, to the second: "2026-03-02 09:15:04". A text that is no time stays as it is. */
export function stamp(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  const date = `${at.getFullYear()}-${pad2(at.getMonth() + 1)}-${pad2(at.getDate())}`;
  return `${date} ${pad2(at.getHours())}:${pad2(at.getMinutes())}:${pad2(at.getSeconds())}`;
}
