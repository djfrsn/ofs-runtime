/**
 * The model check of the learned weight (docs/work-pool.md, "Checked"): every sequence of up to
 * five runs from a small set of measurements, the odd ones included, through the pool's own
 * `chargedWeight` and `unitsOf`.
 */
import { describe, expect, it } from "vitest";
import type { Weight } from "../../src/exec/work.js";
import { chargedWeight } from "../../src/runtime/work-core.js";
import { learnedWidth, type Sample } from "../../src/runtime/work-history.js";
import { unitsOf } from "../../src/runtime/work-rule.js";

/** Processor times of a run: none measured, zero, one core, three, more than any pool, and junk. */
const CPUS = [undefined, 0, 12_000, 1e15, Infinity, Number.NaN];
/** Wall times: too short to count, long enough, and junk. */
const WALLS = [1999, 4000, Number.NaN, Infinity];
const SAMPLES: Sample[] = CPUS.flatMap((cpuMs) =>
  WALLS.map((wallMs) => ({ cpuMs, wallMs })),
);
/** The usable measurements, for the cases that enumerate deeper. */
const PLAIN: Sample[] = [
  { cpuMs: undefined, wallMs: 4000 },
  { cpuMs: 0, wallMs: 4000 },
  { cpuMs: 4000, wallMs: 4000 },
  { cpuMs: 12_000, wallMs: 4000 },
  { cpuMs: 1e15, wallMs: 4000 },
  { cpuMs: 12_000, wallMs: 1999 },
];
const DECLARED: Weight[] = [1, 2, 5, "all"];
const SIZES = [1, 2, 3, 4];

/** Every sequence of `length` samples. */
function* sequences(
  from: readonly Sample[],
  length: number,
): Generator<Sample[]> {
  if (length === 0) {
    yield [];
    return;
  }
  for (const rest of sequences(from, length - 1))
    for (const sample of from) yield [...rest, sample];
}

const counts = (run: Sample): boolean =>
  run.cpuMs !== undefined &&
  Number.isFinite(run.cpuMs) &&
  Number.isFinite(run.wallMs) &&
  run.wallMs >= 2000;

/** The same run with more processor time. */
const more = (run: Sample): Sample =>
  run.cpuMs === undefined ? run : { ...run, cpuMs: run.cpuMs * 3 + 4000 };

/**
 * Collects the sequences a rule does not hold for. A test asks some hundred thousand times, and an
 * `expect` for each took most of its time; `wrong` is held against none at the end.
 */
function holding() {
  const wrong: string[] = [];
  return {
    wrong,
    holds: (rule: boolean, ...of: unknown[]): void => {
      if (!rule) wrong.push(JSON.stringify(of));
    },
  };
}

describe("the learned weight, every sequence of runs", () => {
  it("is a whole number of at least 1, and only once three runs count", () => {
    const { holds, wrong } = holding();
    let seen = 0;
    for (const length of [0, 1, 2, 3])
      for (const runs of sequences(SAMPLES, length)) {
        seen += 1;
        const learned = learnedWidth(runs);
        if (runs.filter(counts).length < 3) {
          holds(learned === undefined, runs, learned);
          continue;
        }
        holds(Number.isInteger(learned), runs, learned);
        holds((learned ?? 0) >= 1, runs, learned);
      }
    expect(wrong).toEqual([]);
    expect(seen).toBe(1 + 24 + 24 ** 2 + 24 ** 3);
  });

  it("charges no less than was declared and no more than the pool, so nothing waits for ever", () => {
    const { holds, wrong } = holding();
    for (const length of [0, 1, 2, 3, 4, 5])
      for (const runs of sequences(PLAIN, length))
        for (const declared of DECLARED) {
          const charged = chargedWeight(declared, runs, "learn");
          for (const size of SIZES) {
            const units = unitsOf(charged, size);
            holds(Number.isInteger(units), runs, declared, size, units);
            holds(
              units >= unitsOf(declared, size),
              runs,
              declared,
              size,
              units,
            );
            holds(units <= size, runs, declared, size, units);
          }
        }
    expect(wrong).toEqual([]);
  });

  it("charges the same with junk among the runs as without it", () => {
    const { holds, wrong } = holding();
    for (const runs of sequences(SAMPLES, 3))
      for (const base of [[], PLAIN.slice(1, 4)]) {
        const charged = chargedWeight(1, [...runs, ...base], "learn");
        const clean = [...runs.filter(counts), ...base];
        holds(Object.is(charged, chargedWeight(1, clean, "learn")), runs, base);
      }
    expect(wrong).toEqual([]);
  });

  it("never goes down when a run used more processor time", () => {
    const { holds, wrong } = holding();
    for (const length of [3, 4, 5])
      for (const runs of sequences(PLAIN, length))
        for (let at = 0; at < runs.length; at += 1) {
          const raised = runs.map((run, i) => (i === at ? more(run) : run));
          const [now, before] = [learnedWidth(raised), learnedWidth(runs)];
          holds((now ?? 0) >= (before ?? 0), runs, at, before, now);
        }
    expect(wrong).toEqual([]);
  });

  it("changes nothing where processor time is not measured, or the weights are as declared", () => {
    const { holds, wrong } = holding();
    const unmeasured = PLAIN.map((run) => ({ ...run, cpuMs: undefined }));
    for (const length of [0, 3, 5])
      for (const declared of [0, ...DECLARED]) {
        for (const runs of sequences(unmeasured, length))
          holds(
            Object.is(chargedWeight(declared, runs, "learn"), declared),
            runs,
          );
        for (const runs of sequences(PLAIN, length))
          holds(
            Object.is(chargedWeight(declared, runs, "declared"), declared),
            runs,
          );
      }
    expect(wrong).toEqual([]);
  });

  it("leaves weight 0 and the whole pool as they were declared", () => {
    const { holds, wrong } = holding();
    for (const runs of sequences(PLAIN, 4)) {
      holds(Object.is(chargedWeight(0, runs, "learn"), 0), 0, runs);
      holds(chargedWeight("all", runs, "learn") === "all", "all", runs);
    }
    expect(wrong).toEqual([]);
  });

  it("reads the last ten runs that count and no older one", () => {
    const wide = { cpuMs: 40_000, wallMs: 4000 };
    const narrow = { cpuMs: 4000, wallMs: 4000 };
    const ten = Array.from({ length: 10 }, () => narrow);
    for (const old of sequences([wide, narrow, ...SAMPLES.slice(0, 6)], 3))
      expect(learnedWidth([...ten, ...old])).toBe(1);
  });
});
