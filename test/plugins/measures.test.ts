/**
 * A plugin's measures as declared and its values as records (docs/plugins.md, "Measures"): what is
 * taken, and what is refused with its reason, by the checks every declaration and record goes
 * through. That an answer is refused whole and followed up is the same for every kind of record
 * and is in `views.test.ts`.
 */
import { describe, expect, it } from "vitest";
import type { Permission } from "../../src/plugins/protocol.js";
import type { Json } from "../../src/model/types.js";
import { checkDeclarations } from "../../src/plugins/declarations.js";
import { checkJobAnswer } from "../../src/plugins/records.js";

const ID = "example.measures";
const PERMISSIONS: Permission[] = ["jobs:sync", "metrics:contribute"];
const LINES = {
  id: `${ID}/lines`,
  label: "Lines",
  about: "Lines that were written.",
  unit: "count",
  aggregate: "sum",
  group: "Output",
} as const;
const FIRST = {
  ...LINES,
  id: `${ID}/first`,
  label: "Right the first time",
  unit: "share",
  aggregate: "share",
  better: "up",
} as const;

const declare = (measures: Json, permissions = PERMISSIONS) =>
  checkDeclarations(
    { events: [], jobs: [], views: [], measures },
    { id: ID, permissions, events: [] },
  );

describe("a measure as declared", () => {
  it("is taken with every field, and a plugin that declares none has none", () => {
    const whole = { ...LINES, splits: ["worker", "model"], stack: "Work" };
    expect(declare([whole, FIRST]).measures).toEqual([whole, FIRST]);
    const none = checkDeclarations(
      { events: [], jobs: [], views: [] },
      { id: ID, permissions: [], events: [] },
    );
    expect("measures" in none).toBe(false);
  });

  it.each<[string, Json, RegExp]>([
    [
      "a name of another plugin",
      [{ ...LINES, id: "example.other/lines" }],
      /measures\.0\.id: must start with example\.measures\//,
    ],
    [
      "a unit that is not of the list",
      [{ ...LINES, unit: "furlongs" }],
      /measures\.0\.unit: "furlongs" is none of: count, share, duration, money/,
    ],
    [
      "a way of putting together that is not of the list",
      [{ ...LINES, aggregate: "mean" }],
      /measures\.0\.aggregate: "mean" is none of: sum, median, share/,
    ],
    [
      "a share that is summed",
      [{ ...LINES, unit: "share" }],
      /aggregate: sum does not go with the unit share/,
    ],
    [
      "the same id twice",
      [LINES, { ...LINES, label: "Other" }],
      /example\.measures\/lines/,
    ],
    [
      "the label of another on the same tab",
      [LINES, { ...LINES, id: "example.measures/other" }],
      /label: "Lines" is already that of example\.measures\/lines/,
    ],
    [
      "a finished total, which is no field",
      [{ ...LINES, total: 12 }],
      /measures\.0.*total/,
    ],
    [
      "a chart that holds another unit",
      [
        { ...LINES, stack: "Work" },
        {
          ...LINES,
          id: `${ID}/cost`,
          label: "Cost",
          unit: "money",
          stack: "Work",
        },
      ],
      /stack: "Work" already holds example\.measures\/lines, whose unit is count/,
    ],
    [
      "a median in a chart of stacked parts",
      [{ ...LINES, aggregate: "median", stack: "Work" }],
      /stack: only sums are stacked/,
    ],
  ])("is refused with %s", (_, measures, reason) => {
    expect(() => declare(measures)).toThrow(reason);
  });

  it("needs its permission", () => {
    expect(() => declare([LINES], ["jobs:sync"])).toThrow(/metrics:contribute/);
  });
});

const TIME = "2026-03-03T10:00:00Z";
const record = (more: Record<string, Json> = {}) => ({
  record: "measure",
  measure: LINES.id,
  task: "t-1",
  time: TIME,
  value: 3,
  ...more,
});
const { value: _value, ...BARE } = record();

const answer = (given: Json, permissions = PERMISSIONS) =>
  checkJobAnswer(
    { records: [given], checkpoint: null },
    {
      plugin: { permissions },
      declared: { views: [], measures: [LINES, FIRST] },
      // `t-1` is the one task of the factory.
      tasksAmong: (named) => new Set(named.filter((id) => id === "t-1")),
    },
  ).records;

describe("a record of a measure", () => {
  it("has a value, or the reason why it is not known yet", () => {
    for (const good of [
      record(),
      record({ value: 0 }),
      record({ measure: FIRST.id, value: 1 }),
      { ...BARE, unknown: "the task has not ended" },
    ])
      expect(answer(good)).toEqual([good]);
  });

  it.each<[string, Json, RegExp]>([
    [
      "a measure it did not declare",
      record({ measure: "example.other/lines" }),
      /records\.0\.measure: "example\.other\/lines" is no measure it declared/,
    ],
    [
      "a task of another factory",
      record({ task: "t-elsewhere" }),
      /records\.0\.task: "t-elsewhere" is not a task of the factory/,
    ],
    [
      "a value that is not finite",
      // What `1e999` of a plugin's message becomes when it is read.
      record({ value: JSON.parse("1e999") }),
      /records\.0\.value: is not a finite number/,
    ],
    [
      "a value that is no number",
      record({ value: "3" }),
      /records\.0\.value: is not a finite number/,
    ],
    [
      "a value below zero",
      record({ value: -1 }),
      /records\.0\.value: is less than 0/,
    ],
    [
      "a share that is neither yes nor no",
      record({ measure: FIRST.id, value: 0.5 }),
      /records\.0\.value: 0\.5 is neither 1 nor 0/,
    ],
    ["neither a value nor a reason", BARE, /has either a value or/],
    [
      "both a value and a reason",
      record({ unknown: "why" }),
      /has either a value or/,
    ],
  ])("is refused with %s", (_, given, reason) => {
    expect(() => answer(given)).toThrow(reason);
  });

  it("needs its permission", () => {
    expect(() => answer(record(), ["jobs:sync"])).toThrow(
      /a measure needs metrics:contribute/,
    );
  });
});
