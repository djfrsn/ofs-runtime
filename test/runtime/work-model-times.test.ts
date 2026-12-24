/**
 * The model check of the work pool, fourth file: three commands with every choice of how long their
 * earlier runs took (docs/work-pool.md, "Checked"). Apart from `work-model-backfill.test.ts`, which
 * has the other cases of known times, so that neither file is past the time one file may take.
 */
import { describe, expect, it } from "vitest";
import type { Weight } from "../../src/exec/work.js";
import { FULL, LONG, SHORT, known, note, run } from "./work-model-kit.js";

const TIMES = [SHORT, LONG, undefined] as const;

describe("the work pool, commands of known time", () => {
  it("holds its properties for a heavy command beside light ones of every time, and starves nobody", () => {
    /**
     * Every choice of times for three commands. In a pool of 3 one of 2 that waits for another of 2
     * has a unit to spare, and in one of 4 one of 3 that waits for one of 2 has.
     */
    const beside = (size: number, weights: [Weight, Weight, Weight]) =>
      TIMES.flatMap((a) =>
        TIMES.flatMap((b) =>
          TIMES.map((c) =>
            known(size, [
              [weights[0], a],
              [weights[1], b],
              [weights[2], c],
            ]),
          ),
        ),
      );
    const cases = [
      ...beside(3, [2, 2, 1]),
      ...(FULL ? beside(4, [3, 2, 1]) : []),
    ];
    const total = run(cases, true);
    note("known times", total);
    expect(total.failures).toEqual([]);
    expect(total.states).toBe(FULL ? 390_586 : 195_293);
  });
});
