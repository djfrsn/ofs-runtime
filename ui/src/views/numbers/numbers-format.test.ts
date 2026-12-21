// @vitest-environment node
import { expect, test } from "vitest";
import { sampleNumbers } from "./numbers-sample.ts";
import { turnsWithNoCost } from "../../format.ts";
import {
  costValue,
  countText,
  durationValue,
  meanText,
  rangeWhere,
  rangeWords,
  shareValue,
} from "./numbers-format.ts";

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
