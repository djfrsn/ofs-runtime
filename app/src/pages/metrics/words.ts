/** How the Metrics page writes a value of each unit, and the same value as a cell of a table. */
import { moneyText, numberText } from "../../kit/format.ts";
import type { Value } from "../../kit/value.tsx";

/** What a measure counts in: things, dollars, milliseconds, or a share of 1. */
export type Unit = "count" | "usd" | "duration" | "share";

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** `51 s`, `4 min 12 s`, `3 h 5 min`, `2 d 4 h`: the two largest parts, the smaller left out at 0. */
export function durationText(ms: number): string {
  const parts: readonly [number, string][] = [
    [DAY, "d"],
    [HOUR, "h"],
    [MINUTE, "min"],
    [SECOND, "s"],
  ];
  const first = parts.findIndex(([size]) => ms >= size);
  if (first < 0) return "under 1 s";
  const [[size, word] = [SECOND, "s"], next] = parts.slice(first, first + 2);
  const whole = Math.floor(ms / size);
  const rest =
    next === undefined ? 0 : Math.floor((ms - whole * size) / next[0]);
  const head = `${numberText(whole)} ${word}`;
  return rest === 0 || next === undefined ? head : `${head} ${rest} ${next[1]}`;
}

/** A share of 1 as a percentage with at most one decimal: `81%`, `66.7%`. */
const percentOf = (share: number) => Math.round(share * 1000) / 10;

/** The value in words; `null` where none was recorded. */
export function written(unit: Unit, value: number | null): string | null {
  if (value === null) return null;
  if (unit === "usd") return moneyText(value);
  if (unit === "duration") return durationText(value);
  if (unit === "share") return numberText(percentOf(value), "%");
  return numberText(value);
}

/** The value as a cell, which a table sorts as a number: a time in minutes, money in dollars. */
export function cellOf(unit: Unit, value: number | null): Value {
  if (value === null) return { type: "number", value };
  if (unit === "usd") return { type: "number", value, unit: "USD" };
  if (unit === "duration")
    return { type: "number", value: value / MINUTE, unit: "min" };
  if (unit === "share")
    return { type: "number", value: percentOf(value), unit: "%" };
  return { type: "number", value };
}

/** Which way a value went from the one before; nothing where one of them was not recorded. */
export function wentFrom(
  value: number | null,
  before: number | null,
): "up" | "down" | "level" | undefined {
  if (value === null || before === null) return undefined;
  if (value === before) return "level";
  return value > before ? "up" : "down";
}

/** `2026-12-22`, where the reader is. */
export function dayText(at: string): string {
  const time = new Date(at);
  if (Number.isNaN(time.getTime())) return at;
  const two = (part: number) => String(part).padStart(2, "0");
  return `${time.getFullYear()}-${two(time.getMonth() + 1)}-${two(time.getDate())}`;
}
