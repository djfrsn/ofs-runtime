/** How the Metrics page writes a value of each unit, and how far it is from the one before. */
import { numberText } from "../../kit/format.ts";
import type { Shift } from "../../kit/metric.tsx";
import { moneyOf } from "./spend-words.ts";

/** What a measure counts in: things, ms, a share of 1, so many for each task, or US dollars. */
export type Unit = "count" | "duration" | "share" | "rate" | "money";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const PARTS: readonly (readonly [number, string])[] = [
  [DAY, "d"],
  [HOUR, "h"],
  [MINUTE, "m"],
  [SECOND, "s"],
];

/** `51s`, `48m`, `3h 10m`, `2d 4h`: the two largest parts, the smaller left out at 0. */
export function durationText(ms: number): string {
  const first = PARTS.findIndex(([size]) => ms >= size);
  if (first < 0) return "under 1s";
  const [[size, word] = [SECOND, "s"], next] = PARTS.slice(first, first + 2);
  const whole = Math.floor(ms / size);
  const rest =
    next === undefined ? 0 : Math.floor((ms - whole * size) / next[0]);
  const head = `${numberText(whole)}${word}`;
  return rest === 0 || next === undefined ? head : `${head} ${rest}${next[1]}`;
}

/** A share of 1 as a whole percentage: `64%`. */
const percentOf = (share: number) => Math.round(share * 100);

const rateText = (rate: number) => rate.toFixed(2);

/** The value in words; `null` where none was recorded. */
export function written(unit: Unit, value: number | null): string | null {
  if (value === null) return null;
  if (unit === "duration") return durationText(value);
  if (unit === "share") return `${percentOf(value)}%`;
  if (unit === "rate") return rateText(value);
  if (unit === "money") return moneyOf(value);
  return numberText(value);
}

/** Nothing moved, or nothing can be said: one of the two was not recorded. */
const LEVEL = "–";

/**
 * How far a value is from the one before, as the design writes it for each unit: a count and money
 * by the percentage, a time by the time between, a share by its points, a rate by the difference. A
 * count that had none before is `new`: there is no percentage of nothing.
 */
function distance(unit: Unit, value: number, before: number): string {
  const by = Math.abs(value - before);
  if (unit === "duration") return by < SECOND ? LEVEL : durationText(by);
  if (unit === "share") {
    const points = Math.abs(percentOf(value) - percentOf(before));
    return points === 0 ? LEVEL : `${points} ${points === 1 ? "pt" : "pts"}`;
  }
  if (unit === "rate") return rateText(by) === "0.00" ? LEVEL : rateText(by);
  if (before === 0) return "new";
  const percent = Math.round((100 * by) / before);
  return percent === 0 ? LEVEL : `${numberText(percent)}%`;
}

/** The line under a number: how far it is from the period before, and whether that is good. */
export function shiftOf(
  measure: {
    readonly unit: Unit;
    readonly better?: "up" | "down" | undefined;
  },
  value: number | null,
  before: number | null,
  against: string,
): Shift {
  if (value === null || before === null || value === before)
    return { text: LEVEL, against };
  const text = distance(measure.unit, value, before);
  if (text === LEVEL) return { text, against };
  const went = value > before ? "up" : "down";
  const tone =
    measure.better === undefined
      ? undefined
      : went === measure.better
        ? "good"
        : "bad";
  return { text, went, tone, against };
}

const two = (part: number) => String(part).padStart(2, "0");

/** `2026-12-22`, where the reader is. */
export function dayText(at: string): string {
  const time = new Date(at);
  if (Number.isNaN(time.getTime())) return at;
  return `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}`;
}
