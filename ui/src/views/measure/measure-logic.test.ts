// @vitest-environment node
import { expect, test } from "vitest";
import { pointLayout } from "../../kit/chart-layout.ts";
import { COST_AXES } from "./cost-chart.tsx";
import { outcomeKind } from "./marks.tsx";
import { judgeText } from "./run-detail.tsx";
import { run } from "./samples.ts";
import { agreementText } from "./scorers.tsx";

/** The chart of these points, laid out by the kit with the view's axes. */
function laid(points: readonly { readonly x: number; readonly y: number }[]) {
  return pointLayout(
    points.map((p, i) => ({ key: `c${i}`, label: `c${i}`, ...p })),
    COST_AXES,
  );
}

test("the chart keeps 0 to 100% and puts each point where its cost and rate say", () => {
  const layout = laid([
    { x: 0.04, y: 1 },
    { x: 0.01, y: 0.5 },
  ]);
  expect(layout.xMax).toBe(0.05);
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
  expect(layout.points.map((p) => p.key)).toEqual(["c0", "c1"]);
});

test("a larger cost has fewer decimals on the axis, and a rate past the ends is held in", () => {
  expect(laid([{ x: 3, y: 2 }]).xTicks.at(-1)?.label).toBe("$5.00");
  const big = laid([{ x: 30, y: -1 }]);
  expect(big.xTicks.at(-1)?.label).toBe("$50");
  expect(big.points[0]?.y).toBe(big.plot.y + big.plot.height);
  expect(laid([{ x: 0.01, y: 3 }]).yMax).toBe(1);
  expect(laid([]).xMax).toBe(1);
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
