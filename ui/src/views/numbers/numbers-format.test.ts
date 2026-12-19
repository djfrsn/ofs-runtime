import { expect, test } from "vitest";
import { sampleNumbers } from "./numbers-sample.ts";
import {
  costValue,
  countText,
  duration,
  durationValue,
  meanText,
  money,
  rangeWhere,
  rangeWords,
  shareValue,
  turnsWithNoCost,
} from "./numbers-format.ts";

test("money is said as the current page says it", () => {
  expect(money(0)).toBe("$0.00");
  expect(money(0.0042)).toBe("$0.0042");
  expect(money(0.7313)).toBe("$0.73");
  expect(money(1234.4)).toBe("$1,234");
});

test("a duration is said in its two largest units", () => {
  expect(duration(-5)).toBe("0s");
  expect(duration(45_000)).toBe("45s");
  expect(duration(12 * 60_000)).toBe("12m");
  expect(duration(16_230_000)).toBe("4h 30m");
  expect(duration((52 * 60 + 5) * 60_000)).toBe("2d 4h");
});

test("a value the log did not report is said so, never as a zero", () => {
  const none = { value: null, tasks: [] };
  for (const text of [
    countText(none),
    costValue(none),
    durationValue(none),
    shareValue(none),
  ]) {
    expect(text).toBe("not reported");
  }
  expect(shareValue({ value: 0.6, tasks: [] })).toBe("60%");
  expect(meanText(null)).toBe("no task in this range");
  expect(meanText(1 / 7)).toBe("0.14 per task");
  expect(turnsWithNoCost(1)).toBe("1 turn reported no cost");
});

test("“all” is all time with the first and last finish, never 1970", () => {
  const all = sampleNumbers();
  expect(rangeWords(all)).toBe(
    "all time · first finished 2026-03-02, last finished 2026-03-07",
  );
  expect(rangeWhere(all)).toBe("in this scope");
  const { finished: _, ...nothing } = all;
  expect(rangeWords(nothing)).toBe("all time · nothing has finished here yet");
  const week = sampleNumbers({
    range: {
      kind: "7d",
      label: "7 days",
      from: "2026-03-02T00:00:00.000Z",
      to: "2026-03-08T11:59:59.999Z",
    },
  });
  expect(rangeWords(week)).toBe("2026-03-02 to 2026-03-08");
  expect(rangeWhere(week)).toBe("between 2026-03-02 and 2026-03-08");
});
