// @module-tag ordinary
/** Who each moment belongs to: the parts add up to the time on the clock for any set of spans. */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Owned, OWNERS, sharesOf } from "../../src/telemetry/owners.js";

const span = fc
  .record({
    owner: fc.constantFrom(...OWNERS),
    start: fc.integer({ min: -20, max: 120 }),
    length: fc.integer({ min: 0, max: 60 }),
  })
  .map(
    ({ owner, start, length }): Owned => ({
      owner,
      start,
      end: start + length,
    }),
  );
const spans = fc.array(span, { maxLength: 25 });

const total = ({ owners, notRecordedMs }: ReturnType<typeof sharesOf>) =>
  Object.values(owners).reduce((sum, ms) => sum + ms, notRecordedMs);

/** The same by the definition, one millisecond after the other. */
function slowly(all: readonly Owned[], from: number, to: number) {
  const shares = sharesOf([], 0, 0);
  for (let at = from; at < to; at += 1) {
    const [deepest] = all
      .filter(({ start, end }) => start <= at && at < end)
      .toSorted((a, b) => b.start - a.start || a.end - b.end);
    if (deepest === undefined) shares.notRecordedMs += 1;
    else {
      const same = all.filter(
        ({ start, end }) => start === deepest.start && end === deepest.end,
      );
      shares.owners[same.at(-1)?.owner ?? deepest.owner] += 1;
    }
  }
  return shares;
}

describe("the owners of a task's time", () => {
  it("add up to the time on the clock with what nobody had, however the spans lie", async () => {
    await fc.assert(
      fc.property(spans, fc.integer({ min: 0, max: 100 }), (all, to) => {
        expect(total(sharesOf(all, 0, to))).toBe(to);
      }),
    );
  });

  it("are those of the deepest span of each millisecond", async () => {
    await fc.assert(
      fc.property(spans, (all) => {
        expect(sharesOf(all, 0, 100)).toEqual(slowly(all, 0, 100));
      }),
    );
  });

  it("give a wait inside an operation to the wait, and the rest to the operation", () => {
    const shares = sharesOf(
      [
        { owner: "runtime", start: 10, end: 90 },
        { owner: "waiting", start: 20, end: 50 },
      ],
      0,
      100,
    );
    expect(shares.owners).toMatchObject({ runtime: 50, waiting: 30 });
    expect(shares.notRecordedMs).toBe(20);
  });
});
