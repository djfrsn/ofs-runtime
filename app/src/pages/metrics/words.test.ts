import { expect, test } from "vitest";
import { readChoices, withChoice } from "./choices.ts";
import { cellOf, durationText, wentFrom, written } from "./words.ts";

test("a time is written in its two largest parts, the smaller left out at nothing", () => {
  expect(durationText(400)).toBe("under 1 s");
  expect(durationText(51_000)).toBe("51 s");
  expect(durationText(860_000)).toBe("14 min 20 s");
  expect(durationText(1_020_000)).toBe("17 min");
  expect(durationText(6_720_000)).toBe("1 h 52 min");
  expect(durationText(2 * 86_400_000 + 4 * 3_600_000 + 59_000)).toBe("2 d 4 h");
});

test("a value is written in its unit, and one that was not recorded is not a zero", () => {
  expect(written("count", 1204)).toBe("1,204");
  expect(written("usd", 18.329)).toBe("$18.33");
  expect(written("share", 29 / 39)).toBe("74.4%");
  expect(written("share", 1)).toBe("100%");
  expect(written("duration", 51_000)).toBe("51 s");
  expect(written("count", null)).toBeNull();
  expect(cellOf("duration", null)).toEqual({ type: "number", value: null });
});

test("a cell is a number a table can sort: a time in minutes, money in dollars", () => {
  expect(cellOf("count", 7)).toEqual({ type: "number", value: 7 });
  expect(cellOf("usd", 0.41)).toEqual({
    type: "number",
    value: 0.41,
    unit: "USD",
  });
  expect(cellOf("duration", 90_000)).toEqual({
    type: "number",
    value: 1.5,
    unit: "min",
  });
  expect(cellOf("share", 0.6)).toEqual({
    type: "number",
    value: 60,
    unit: "%",
  });
});

test("nothing is said of the way a value went when one of the two was not recorded", () => {
  expect(wentFrom(3, 2)).toBe("up");
  expect(wentFrom(2, 3)).toBe("down");
  expect(wentFrom(3, 3)).toBe("level");
  expect(wentFrom(null, 3)).toBeUndefined();
  expect(wentFrom(3, null)).toBeUndefined();
});

test("the address keeps the choices, and a first value is not written", () => {
  expect(readChoices("")).toEqual({ tab: "", range: "90d", split: "none" });
  expect(readChoices("?range=7d&split=model&tab=efficiency")).toEqual({
    tab: "efficiency",
    range: "7d",
    split: "model",
  });
  // A value that is not offered is the first one.
  expect(readChoices("?range=fortnight&split=stage").range).toBe("90d");
  expect(readChoices("?range=fortnight&split=stage").split).toBe("none");
  expect(withChoice("/docs/metrics", { range: "all" })).toBe(
    "/docs/metrics?range=all",
  );
  expect(withChoice("/docs/metrics?range=all", { split: "worker" })).toBe(
    "/docs/metrics?range=all&split=worker",
  );
  expect(
    withChoice("/docs/metrics?range=all&split=worker", {
      range: "90d",
      split: "none",
    }),
  ).toBe("/docs/metrics");
});
