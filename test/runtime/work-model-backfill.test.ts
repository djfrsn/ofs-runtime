/**
 * The model check of the work pool, third file: commands that go before one past the pass limit
 * because they are expected to have ended before it could start (docs/work-pool.md, "Checked"). A
 * holder of the model may end before the shortest of its earlier runs and after the longest, so
 * every estimate is wrong in both directions in some order of events.
 */
import { describe, expect, it } from "vitest";
import type { Weight } from "../../src/exec/work.js";
import type { Bounds } from "./work-model.js";
import { explore } from "./work-model-check.js";
import { FULL, note, run } from "./work-model-kit.js";

/** How long earlier runs took: a short command, a long one whose runs differ, and one not known. */
const SHORT = [10, 10, 10];
const LONG = [20, 50, 50, 50, 50];
const TIMES = [SHORT, LONG, undefined] as const;

type Command = readonly [weight: Weight, walls: readonly number[] | undefined];

const known = (
  size: number,
  commands: readonly Command[],
  extra: Partial<Bounds> = {},
): Bounds => ({
  requesters: commands.map(([weight, walls], r) => ({
    weight,
    party: `task ${r}`,
    walls,
  })),
  sizes: [size],
  asks: Infinity,
  deaths: 0,
  silences: 0,
  resizes: 0,
  ...extra,
});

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

  it("holds them for two light commands that may both pass, and for two heavy ones", () => {
    const four: [size: number, commands: Command[]][] = [
      [
        5,
        [
          [3, undefined],
          [3, LONG],
          [1, SHORT],
          [1, SHORT],
        ],
      ],
      [
        3,
        [
          [2, undefined],
          [2, LONG],
          [1, LONG],
          [1, SHORT],
        ],
      ],
    ];
    const asks = FULL ? Infinity : 1;
    const total = run(
      four.map(([size, commands]) => known(size, commands, { asks })),
      true,
    );
    note("known times, four commands", total);
    expect(total.failures).toEqual([]);
    expect(total.states).toBe(FULL ? 1_119_046 : 104_004);
  });

  it("holds them when a command dies, and beside a task that goes first", () => {
    const commands: Command[] = [
      [2, undefined],
      [2, LONG],
      [1, SHORT],
    ];
    const plain = known(3, commands, { deaths: 1 });
    const first = known(3, commands);
    const cases = [0, 1, 2].map((urgent) => ({
      ...first,
      requesters: first.requesters.map((q, r) => ({
        ...q,
        urgent: r === urgent,
      })),
    }));
    const total = run([plain, ...cases], true);
    note("known times, a death and an urgent task", total);
    expect(total.failures).toEqual([]);
    expect(total.states).toBe(66_614);
  });

  it("finds the light command that passes past the bound when the bound is taken out", () => {
    const commands: Command[] = [
      [2, undefined],
      [2, LONG],
      [1, SHORT],
    ];
    const out = explore(known(3, commands, { neverShut: true }));
    expect(out.failures).toMatchObject([
      {
        property: "no passing",
        detail: "r2 went before r0, which had aged",
        trace: expect.arrayContaining([
          "r0 has waited past the bound on known times",
        ]),
      },
    ]);
  });
});
