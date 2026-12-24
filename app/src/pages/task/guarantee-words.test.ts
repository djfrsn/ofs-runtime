import { expect, test } from "vitest";
import type { FindingData } from "./guarantee-reads.ts";
import { amount, countsOf, rowOf } from "./guarantee-words.ts";

/** As the page shows it: a short unit stays on the line of its number. */
const plain = (text: string | undefined) => text?.replaceAll("\u00A0", " ");

const finding = (other: Partial<FindingData>): FindingData => ({
  id: "speed",
  kind: "budget",
  status: "kept",
  says: "It is fast.",
  before: 41,
  measured: 42,
  limit: 43,
  unit: "ms",
  message: "In words.",
  command: "node speed.mjs",
  seconds: 1,
  ...other,
});

const BROKE = { status: "broken", measured: 53 } as const;
const REPLAY = { kind: "replay", unit: "seconds", limit: 30 } as const;

test.each([
  // What it is; its limit, its number now and what became of it; and its stacked line.
  [
    "a most, kept",
    {},
    ["≤ 43 ms", "42 ms", "Kept"],
    "limit ≤ 43 ms · 41 ms → ",
  ],
  ["a least, kept", { measured: 50 }, ["≥ 43 ms", "50 ms", "Kept"], "≥ 43 ms"],
  [
    "a most, broken",
    BROKE,
    ["≤ 43 ms", "53 ms", "Broke · 10 ms over"],
    "41 ms",
  ],
  [
    "a least, broken",
    { ...BROKE, measured: 40.1 },
    ["≥ 43 ms", "40.1 ms", "Broke · 2.9 ms under"],
    "limit ≥ 43 ms",
  ],
  ["at its limit", { measured: 43 }, ["43 ms", "43 ms", "Kept"], "limit 43 ms"],
  [
    "one with no number",
    { status: "error", measured: null },
    ["43 ms", "—", "Not measured"],
    "limit 43 ms",
  ],
  [
    "a pin",
    { ...BROKE, kind: "ratchet", limit: undefined, pin: 41 },
    ["41 ms, pin", "53 ms", "Broke · 12 ms over"],
    "Ratchet · pin 41 ms",
  ],
  [
    "a pin that is missing",
    { kind: "ratchet", status: "error", limit: undefined, pin: null },
    ["—, no pin", "42 ms", "Not judged"],
    "no pin",
  ],
  [
    "a replay, kept",
    { ...REPLAY, measured: 3.24 },
    ["Must pass, within 30 s", "Passed, in 3.24 s", "Kept"],
    "Replay · must pass within 30 s · Passed → ",
  ],
  [
    "a replay, broken in time",
    { ...REPLAY, status: "broken", measured: 2, before: null },
    ["Must pass, within 30 s", "Failed, in 2 s", "Broke"],
    "Replay · must pass within 30 s · ",
  ],
  [
    "a stress with a measure of its own",
    { kind: "stress", unit: "MB", limit: 512, measured: 600, status: "broken" },
    ["≤ 512 MB", "600 MB", "Broke · 88 MB over"],
    "Stress · limit ≤ 512 MB",
  ],
] as const)("%s", (_name, other, words, line) => {
  const row = rowOf(finding(other));
  const cell = ({
    text,
    under,
  }: {
    text: string;
    under?: string | undefined;
  }) => plain([text, under].filter(Boolean).join(", "));
  expect([cell(row.limit), cell(row.now), plain(row.result)]).toEqual(words);
  expect(plain(row.line)).toContain(line);
});

test("a kept promise has nothing under it, and one that was not has the finding's own words", () => {
  expect(rowOf(finding({})).found).toBeUndefined();
  const { found } = rowOf(finding(BROKE));
  expect(plain(found?.title)).toBe("53 ms is 10 ms over the limit");
  expect(found?.text).toBe("In words.");
  expect(found?.marks).toMatchObject({
    before: { value: 41 },
    limit: { value: 43 },
    now: { value: 53 },
  });
});

test("a scenario that failed, and one with no number, have no scale", () => {
  const failed = rowOf(finding({ ...REPLAY, status: "broken", measured: 31 }));
  expect(failed.found).toMatchObject({ title: "It did not pass" });
  expect(failed.found?.marks).toBeUndefined();
  const none = rowOf(finding({ status: "error", measured: null }));
  expect(none.found).toMatchObject({ title: "No number came back" });
  expect(none.found?.marks).toBeUndefined();
});

test("why there is no number before is said, as the record has it", () => {
  const row = rowOf(finding({ before: null, beforeReason: "It is new." }));
  expect(row.before).toBeUndefined();
  expect(row.notes).toEqual(["It is fast.", "None before: It is new."]);
});

test("the difference has no noise of binary fractions, and a long unit is left out of the pill", () => {
  const by = (other: Partial<FindingData>) =>
    plain(rowOf(finding({ status: "broken", ...other })).result);
  expect(by({ measured: 0.3, limit: 0.1 })).toBe("Broke · 0.2 ms over");
  expect(by({ measured: 9, limit: 4, unit: "search results" })).toBe(
    "Broke · 5 over",
  );
});

test("an amount is its number and its unit, with the runtime's seconds short", () => {
  expect(plain(amount(1234.5, "seconds"))).toBe("1,234.5 s");
  expect(amount(84.6, "%")).toBe("84.6%");
  expect(amount(3, "search results")).toBe("3 search results");
});

test("the counts say what is so of those without an answer", () => {
  const none = finding({ status: "error", measured: null });
  const some = finding({ status: "error" });
  expect(countsOf([finding({}), finding(BROKE), none])).toEqual({
    kept: 1,
    broken: 1,
    unknown: 1,
    word: "not measured",
  });
  expect(countsOf([none, some])).toMatchObject({
    unknown: 2,
    word: "not judged",
  });
});
