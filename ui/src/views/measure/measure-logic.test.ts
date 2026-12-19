import { expect, test } from "vitest";
import { chartLayout, niceCeiling } from "./chart-layout.ts";
import { benchCost, msText, pctText, stamp } from "./measure-format.ts";
import { outcomeKind } from "./marks.tsx";
import { judgeText } from "./run-detail.tsx";
import { run } from "./samples.ts";
import { agreementText } from "./scorers.tsx";

test("a round ceiling is 1, 2 or 5 times a power of ten, at or above the value", () => {
  expect(niceCeiling(0)).toBe(1);
  expect(niceCeiling(Number.NaN)).toBe(1);
  expect(niceCeiling(0.0391)).toBe(0.05);
  expect(niceCeiling(0.013)).toBe(0.02);
  expect(niceCeiling(0.1 + 0.2)).toBe(0.5);
  expect(niceCeiling(0.3)).toBe(0.5);
  expect(niceCeiling(7)).toBe(10);
  expect(niceCeiling(1)).toBe(1);
});

test("the chart keeps 0 to 100% and puts each point where its cost and rate say", () => {
  const layout = chartLayout([
    { configuration: "a", costUsd: 0.04, passRate: 1, ran: 2 },
    { configuration: "b", costUsd: 0.01, passRate: 0.5, ran: 2 },
  ]);
  expect(layout.costMax).toBe(0.05);
  expect(layout.yTicks.map((t) => t.label)).toEqual([
    "0%",
    "25%",
    "50%",
    "75%",
    "100%",
  ]);
  expect(layout.xTicks.map((t) => t.label)).toEqual([
    "$0.0000",
    "$0.0125",
    "$0.0250",
    "$0.0375",
    "$0.0500",
  ]);
  const [a, b] = layout.points;
  expect(a?.y).toBe(layout.plot.y);
  expect(b?.y).toBe(layout.plot.y + layout.plot.height / 2);
  expect(a?.x).toBeCloseTo(layout.plot.x + layout.plot.width * 0.8);
  expect(layout.points.map((p) => p.configuration)).toEqual(["a", "b"]);
});

test("a larger cost has fewer decimals on the axis, and a rate past the ends is held in", () => {
  expect(
    chartLayout([
      { configuration: "a", costUsd: 3, passRate: 2, ran: 1 },
    ]).xTicks.at(-1)?.label,
  ).toBe("$5.00");
  const big = chartLayout([
    { configuration: "a", costUsd: 30, passRate: -1, ran: 1 },
  ]);
  expect(big.xTicks.at(-1)?.label).toBe("$50");
  expect(big.points[0]?.y).toBe(big.plot.y + big.plot.height);
  expect(chartLayout([]).costMax).toBe(1);
});

test("a missing value is not reported, never zero", () => {
  expect(pctText(null)).toBe("not reported");
  expect(pctText(0.666)).toBe("67%");
  expect(benchCost(null)).toBe("not reported");
  expect(benchCost(0)).toBe("$0.0000");
  expect(msText(null)).toBe("not reported");
  expect(msText(2500)).toBe("3s");
  expect(msText(125_000)).toBe("2m");
  expect(msText(3 * 3600_000 + 5 * 60_000)).toBe("3h 05m");
  expect(msText(50 * 3600_000)).toBe("2d 2h");
});

test("a time is local and to the second; a text that is no time stays as it is", () => {
  expect(stamp("not a time")).toBe("not a time");
  expect(stamp("2026-03-08T10:00:00.000Z")).toMatch(
    /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
  );
});

test("an outcome is not run whenever nothing ran, whatever the report calls it", () => {
  expect(outcomeKind(false, "fail")).toBe("not-run");
  expect(outcomeKind(true, "pass")).toBe("pass");
  expect(outcomeKind(true, "fail")).toBe("fail");
  expect(outcomeKind(true, "needs_human")).toBe("other");
});

/** The judge's sentence of a run with these verdicts and this cost, and no model named. */
function judged(verdicts: number, costUsd: number | null): string {
  const shown = run({
    judge: { verdicts, costUsd, costReported: costUsd === null ? 0 : 1 },
  });
  delete shown.judgeModel;
  return judgeText(shown);
}

test("the judge's verdicts and cost are counted apart, in every combination", () => {
  expect(judged(0, null)).toBe(
    "No judge verdict was recorded in this run, and no judge turn reported a cost.",
  );
  expect(judged(0, 0.002)).toBe(
    "No judge verdict was recorded in this run, but its judge turns cost $0.0020 over 1 judge turn that reported one. Kept apart from the configurations’ cost above, never counted in it.",
  );
  expect(judged(2, null)).toBe(
    "2 verdicts, cost not reported. Kept apart from the configurations’ cost above, never counted in it.",
  );
});

test("an agreement record says what it has, and what it lacks", () => {
  expect(
    agreementText({
      n: 12,
      agreement: null,
      kappa: 0.4567,
      minSamples: null,
      minAgreement: null,
    }),
  ).toBe("Agreement with a person’s labels: not reported on n=12, kappa 0.46");
  expect(
    agreementText({
      n: 3,
      agreement: 0.5,
      kappa: null,
      minSamples: null,
      minAgreement: 0.8,
    }),
  ).toBe(
    "Agreement with a person’s labels: 50% on n=3, kappa not reported · thresholds n >= ?, agreement >= 80%",
  );
});
