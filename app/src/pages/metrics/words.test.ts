import { expect, test } from "vitest";
import { readChoices, withChoice } from "./choices.ts";
import { durationText } from "../../kit/format.ts";
import { dayText, shiftOf, written } from "./words.ts";

test("a time is written in its two largest parts, the smaller left out at nothing", () => {
  expect(durationText(400)).toBe("under 1s");
  expect(durationText(51_000)).toBe("51s");
  expect(durationText(860_000)).toBe("14m 20s");
  expect(durationText(2_880_000)).toBe("48m");
  expect(durationText(11_400_000)).toBe("3h 10m");
  expect(durationText(2 * 86_400_000 + 4 * 3_600_000 + 59_000)).toBe("2d 4h");
});

test("a value is written in its unit, and one that was not recorded is not a zero", () => {
  expect(written("count", 1204)).toBe("1,204");
  expect(written("share", 247 / 386)).toBe("64%");
  expect(written("share", 1)).toBe("100%");
  expect(written("duration", 51_000)).toBe("51s");
  expect(written("rate", 0.2095)).toBe("0.21");
  expect(written("count", null)).toBeNull();
});

const AGAINST = "previous 90 days";
const count = { unit: "count", better: "up" } as const;

test("a count is compared by its percentage, and its colour says whether that is good", () => {
  expect(shiftOf(count, 420, 375, AGAINST)).toEqual({
    text: "12%",
    went: "up",
    tone: "good",
    against: AGAINST,
  });
  expect(shiftOf(count, 30, 40, AGAINST)).toMatchObject({
    text: "25%",
    went: "down",
    tone: "bad",
  });
  // Fewer is better for some: the same way down is then good.
  expect(shiftOf({ unit: "count", better: "down" }, 30, 40, AGAINST).tone).toBe(
    "good",
  );
  // Without a better way a change is neither.
  expect(shiftOf({ unit: "count" }, 30, 40, AGAINST).tone).toBeUndefined();
});

test("there is no percentage of nothing: a count that had none before is new", () => {
  expect(shiftOf(count, 3, 0, AGAINST)).toMatchObject({
    text: "new",
    went: "up",
  });
});

test("nothing moved, a change too small to write, and a value not recorded are a dash with no arrow", () => {
  const level = { text: "–", against: AGAINST };
  expect(shiftOf(count, 0, 0, AGAINST)).toEqual(level);
  expect(shiftOf(count, 7, 7, AGAINST)).toEqual(level);
  expect(shiftOf(count, 1000, 1001, AGAINST)).toEqual(level);
  expect(shiftOf(count, null, 7, AGAINST)).toEqual(level);
  expect(shiftOf(count, 7, null, AGAINST)).toEqual(level);
  expect(shiftOf({ unit: "duration" }, 60_000, 60_400, AGAINST)).toEqual(level);
  expect(shiftOf({ unit: "share" }, 0.641, 0.643, AGAINST)).toEqual(level);
  expect(shiftOf({ unit: "rate" }, 0.211, 0.213, AGAINST)).toEqual(level);
});

test("a time is compared by the time between, a share by its points, a rate by the difference", () => {
  const down = { unit: "duration", better: "down" } as const;
  expect(shiftOf(down, 2_880_000, 3_240_000, AGAINST)).toMatchObject({
    text: "6m",
    went: "down",
    tone: "good",
  });
  expect(shiftOf({ unit: "share" }, 0.64, 0.62, AGAINST).text).toBe("2 pts");
  expect(shiftOf({ unit: "share" }, 0.64, 0.63, AGAINST).text).toBe("1 pt");
  expect(shiftOf({ unit: "rate" }, 0.21, 0.24, AGAINST)).toMatchObject({
    text: "0.03",
    went: "down",
  });
});

test("a day is written as the reader's, and what is no time is left as it is", () => {
  expect(dayText(new Date(2026, 0, 5, 23, 59).toISOString())).toBe(
    "2026-01-05",
  );
  expect(dayText("soon")).toBe("soon");
});

test("the address keeps the choices, and leaves out the first of each", () => {
  expect(readChoices("")).toEqual({
    tab: "",
    range: "90d",
    automation: "",
    split: "adapter",
    worker: "",
    measure: "",
    row: "",
    compare: false,
  });
  expect(readChoices("?range=7d&split=model&worker=reviewer&tab=x")).toEqual({
    tab: "x",
    range: "7d",
    automation: "",
    split: "model",
    worker: "reviewer",
    measure: "",
    row: "",
    compare: false,
  });
  expect(readChoices("?automation=nightly+check").automation).toBe(
    "nightly check",
  );
  expect(withChoice("/f/metrics", { automation: "nightly check" })).toBe(
    "/f/metrics?automation=nightly+check",
  );
  expect(readChoices("?compare=previous").compare).toBe(true);
  expect(withChoice("/f/metrics", { compare: true })).toBe(
    "/f/metrics?compare=previous",
  );
  expect(withChoice("/f/metrics?compare=previous", { compare: false })).toBe(
    "/f/metrics",
  );
  // What it does not know is the first.
  expect(readChoices("?range=year&split=colour").range).toBe("90d");
  expect(withChoice("/f/metrics", { range: "7d" })).toBe("/f/metrics?range=7d");
  expect(withChoice("/f/metrics?range=7d", { worker: "a b" })).toBe(
    "/f/metrics?range=7d&worker=a+b",
  );
  expect(
    withChoice("/f/metrics?range=7d&split=none", {
      range: "90d",
      split: "adapter",
    }),
  ).toBe("/f/metrics");
  // What else the address holds is kept.
  expect(withChoice("/f/metrics?other=1", { split: "none" })).toBe(
    "/f/metrics?other=1&split=none",
  );
});
