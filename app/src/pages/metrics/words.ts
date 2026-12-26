/** How the Metrics page writes a value of each unit, and how far it is from the one before. */
import { modelName } from "../../kit/model-name.ts";
import { durationText, moneyOf, numberText } from "../../kit/format.ts";
import type { Shift } from "../../kit/metric.tsx";
import type { FigureCell } from "../../kit/metric-table.tsx";
import { workerName } from "../../kit/stage-words.ts";

/** The server's name for the tasks whose log names no worker, model or agent. */
export const NOT_RECORDED = "not recorded";

/** The first cell of a row that is one worker's: its name, or that none was recorded. */
export const workerCell = (
  id: string,
): Extract<FigureCell, { kind: "name" }> => ({
  kind: "name",
  text: id === NOT_RECORDED ? id : workerName(id),
  known: id,
});

/** The first cell of a row that is one model's: its everyday name, or its id where it has none. */
export function modelCell(id: string): FigureCell {
  const text = modelName(id);
  return text === id
    ? { kind: "mono", text }
    : { kind: "name", text, known: id };
}

/** What a measure counts in: things, ms, a share of 1, so many for each task, or US dollars. */
export type Unit = "count" | "duration" | "share" | "rate" | "money";

const SECOND = 1000;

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
