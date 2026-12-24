/**
 * The rule that asks for a faster suite (`quality/time-median.ts`), on what the two suites took on
 * main on 2026-12-24: runners differ by a third there, and no suite had grown.
 */
import { describe, expect, it } from "vitest";
import { judge, type RunTime } from "../../quality/time-median.ts";

/** Each suite's runs, the oldest first, and the pin they were held against. */
const SERIES = {
  "gate-linux": {
    pinned: 1206,
    seconds: [
      1024.3, 1018.5, 1057.6, 1010.9, 1106.0, 1128.9, 1312.0, 1012.3, 1331.8,
      1128.5, 1286.4, 1124.5, 1345.4, 1054.3, 1236.6, 1099.7, 1099.3, 1131.9,
      1117.4, 1003.2, 1376.8, 1114.1, 1293.5,
    ],
  },
  "gate-windows": {
    pinned: 3262,
    seconds: [
      2338.5, 2674.9, 2340.4, 2680.1, 2850.2, 2874.5, 2878.2, 2671.1, 2741.4,
      2614.3, 3445.1, 3016.6, 2908.2, 3318.7, 2932.6, 2516.7, 3582.4, 2490.4,
      3545.0, 2881.7, 3422.2, 3387.1,
    ],
  },
};
const HOUR = 3_600_000;

/** The number of each run after which the rule asks for a fix, the first run being 1. */
function asksAfter(seconds: readonly number[], pinned: number): number[] {
  const runs = seconds.map((took, index): RunTime => {
    const started = new Date(Date.UTC(2026, 0, 1) + index * HOUR).toISOString();
    return {
      url: `https://example.test/runs/${index}`,
      started,
      seconds: took,
    };
  });
  return runs
    .map((_, index) => index + 1)
    .filter(
      (count) => judge(runs.slice(0, count).toReversed(), [], pinned).over,
    );
}

describe.each(Object.entries(SERIES))(
  "the runs of %s",
  (_suite, { pinned, seconds }) => {
    it("ask for nothing after any of them, though single runs are over", () => {
      expect(seconds.some((took) => took > pinned)).toBe(true);
      expect(asksAfter(seconds, pinned)).toEqual([]);
    });

    it("ask from the tenth run on when the suite takes half as long again", () => {
      const grown = seconds.map((took) => took * 1.5);
      const first = 10;
      expect(asksAfter(grown, pinned)).toEqual(
        Array.from(
          { length: seconds.length - first + 1 },
          (_, index) => first + index,
        ),
      );
    });
  },
);
