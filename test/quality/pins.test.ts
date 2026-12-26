// @module-tag protection
/**
 * The pins (quality/pins.ts): a count that may only fall. These are the rules the gate rests on,
 * so each is stated as a case: a new finding fails, a pin that is too high fails, lowering never
 * raises, and a check that did not run is left alone.
 */
import { describe, expect, it } from "vitest";
import {
  areaOf,
  comparePins,
  countFindings,
  type Finding,
  lowerPins,
  pinKey,
  pinParts,
  totalOf,
} from "../../quality/pins.ts";

function finding(check: string, file: string, rule: string): Finding {
  return { check, file, rule, detail: "line 1" };
}

const LINT = new Set(["lint"]);

describe("areas", () => {
  it("puts every file in exactly one area", () => {
    expect(areaOf("src/ui/server/server.ts")).toBe("ui");
    expect(areaOf("test/ui/server.test.ts")).toBe("ui");
    expect(areaOf("test/browser/next/shell.test.ts")).toBe("ui");
    expect(areaOf("test/exec/paths.test.ts")).toBe("tests");
    expect(areaOf("src/exec/executor.ts")).toBe("runtime");
    expect(areaOf("scripts/build-app.mjs")).toBe("runtime");
    expect(areaOf("package.json")).toBe("runtime");
  });
});

describe("pin keys", () => {
  it("gives back the parts it was made from", () => {
    const key = pinKey("lint", "src/a.ts", "eslint(complexity)");
    expect(pinParts(key)).toEqual({
      check: "lint",
      file: "src/a.ts",
      rule: "eslint(complexity)",
    });
  });

  it("counts findings by check, file and rule", () => {
    const counts = countFindings([
      finding("lint", "src/a.ts", "r1"),
      finding("lint", "src/a.ts", "r1"),
      finding("lint", "src/a.ts", "r2"),
      finding("types", "src/a.ts", "r1"),
    ]);
    expect(counts.get(pinKey("lint", "src/a.ts", "r1"))).toBe(2);
    expect(counts.get(pinKey("lint", "src/a.ts", "r2"))).toBe(1);
    expect(counts.get(pinKey("types", "src/a.ts", "r1"))).toBe(1);
  });
});

describe("comparing pins with the code", () => {
  const key = pinKey("lint", "src/a.ts", "r1");

  it("accepts a count equal to its pin", () => {
    const comparison = comparePins(
      new Map([[key, 2]]),
      new Map([[key, 2]]),
      LINT,
    );
    expect(comparison).toEqual({ raised: [], stale: [] });
  });

  it("reports a count above its pin as raised", () => {
    const comparison = comparePins(
      new Map([[key, 2]]),
      new Map([[key, 3]]),
      LINT,
    );
    expect(comparison.raised).toEqual([{ key, pinned: 2, found: 3 }]);
    expect(comparison.stale).toEqual([]);
  });

  it("reports a finding in a file with no pin as raised from zero", () => {
    const fresh = pinKey("lint", "src/new.ts", "r1");
    const comparison = comparePins(new Map(), new Map([[fresh, 1]]), LINT);
    expect(comparison.raised).toEqual([{ key: fresh, pinned: 0, found: 1 }]);
  });

  it("reports a count below its pin as stale, and a pin with no finding too", () => {
    const gone = pinKey("lint", "src/gone.ts", "r1");
    const comparison = comparePins(
      new Map([
        [key, 2],
        [gone, 4],
      ]),
      new Map([[key, 1]]),
      LINT,
    );
    expect(comparison.raised).toEqual([]);
    expect(comparison.stale).toEqual([
      { key, pinned: 2, found: 1 },
      { key: gone, pinned: 4, found: 0 },
    ]);
  });

  it("does not let a fall in one file pay for a rise in another", () => {
    const other = pinKey("lint", "src/b.ts", "r1");
    const comparison = comparePins(
      new Map([
        [key, 2],
        [other, 2],
      ]),
      new Map([
        [key, 1],
        [other, 3],
      ]),
      LINT,
    );
    expect(comparison.raised).toEqual([{ key: other, pinned: 2, found: 3 }]);
    expect(comparison.stale).toEqual([{ key, pinned: 2, found: 1 }]);
  });

  it("leaves the pins of a check that did not run alone", () => {
    const typesKey = pinKey("types", "src/a.ts", "TS4111");
    const comparison = comparePins(new Map([[typesKey, 9]]), new Map(), LINT);
    expect(comparison).toEqual({ raised: [], stale: [] });
  });
});

describe("lowering pins", () => {
  const key = pinKey("lint", "src/a.ts", "r1");

  it("lowers a pin to the count found and removes a pin that reaches zero", () => {
    const gone = pinKey("lint", "src/gone.ts", "r1");
    const lowered = lowerPins(
      new Map([
        [key, 5],
        [gone, 1],
      ]),
      new Map([[key, 3]]),
      LINT,
    );
    expect([...lowered]).toEqual([[key, 3]]);
  });

  it("never raises a pin and never adds one", () => {
    const fresh = pinKey("lint", "src/new.ts", "r1");
    const lowered = lowerPins(
      new Map([[key, 2]]),
      new Map([
        [key, 7],
        [fresh, 1],
      ]),
      LINT,
    );
    expect([...lowered]).toEqual([[key, 2]]);
  });

  it("keeps the pins of a check that did not run", () => {
    const typesKey = pinKey("types", "src/a.ts", "TS4111");
    const lowered = lowerPins(new Map([[typesKey, 9]]), new Map(), LINT);
    expect([...lowered]).toEqual([[typesKey, 9]]);
  });
});

describe("totals", () => {
  it("sums the counts of one area", () => {
    const counts = new Map([
      [pinKey("lint", "src/a.ts", "r1"), 2],
      [pinKey("types", "src/b.ts", "TS1"), 3],
      [pinKey("lint", "test/a.test.ts", "r1"), 5],
      [pinKey("lint", "src/ui/server/a.ts", "r1"), 7],
    ]);
    expect(totalOf(counts, "runtime")).toBe(5);
    expect(totalOf(counts, "tests")).toBe(5);
    expect(totalOf(counts, "ui")).toBe(7);
  });
});
