// @module-tag ordinary
/** The numbers of reviews by a factory's own rules (docs/review.md, "What the rules decide"). */
import { expect, it } from "vitest";
import { reviewsReport, taskReviews } from "../../src/numbers/index.js";
import { finding, ReviewLog, START } from "./review-log.js";

it("counts a kind of the factory's own rules under its own name", () => {
  const { steps } = new ReviewLog()
    .work("implement")
    .review("changes_requested", {
      minutes: 1,
      findings: [finding(3, "high", "missing-test", "missing-test")],
    });
  const events = steps.map(({ at, ...step }, i) => ({
    id: `e-${i}`,
    time: new Date(at).toISOString(),
    ...step,
  }));
  const { total } = reviewsReport([taskReviews("t-1", events)], {
    factory: { id: "f-1", name: "shop" },
    now: START + 3_600_000,
  });
  expect(total.findings.byCategory).toMatchObject([
    { name: "missing-test", count: 1, blocked: { count: 1 } },
  ]);
});
