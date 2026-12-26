// @module-tag ordinary
/** The numbers of a review that another reviewer took over (docs/review.md, "Reviewers take turns"). */
import { expect, it } from "vitest";
import { reviewsReport, taskReviews } from "../../src/numbers/index.js";
import { LUNA, OPUS, ReviewLog, START } from "./review-log.js";

it("counts what a reviewer spent before another took its visit over, for the one that ended it", () => {
  const { steps } = new ReviewLog()
    .work("implement")
    .startReview()
    .wait(3)
    .turn({ model: OPUS, usage: { costUsd: 0.4 } })
    .add("review.assigned", "review", {
      visit: 1,
      adapter: "codex",
      model: LUNA,
    })
    .wait(2)
    .turn({ adapter: "codex", model: LUNA, usage: { costUsd: 0.1 } })
    .add("output.accepted", "review", {
      visit: 1,
      attempt: 1,
      outputs: { verdict: "approved", criteria: [], findings: [] },
    })
    .leave("review");
  const events = steps.map(({ at, ...step }, i) => ({
    id: `e-${i}`,
    time: new Date(at).toISOString(),
    ...step,
  }));
  const { total, models } = reviewsReport([taskReviews("t-1", events)], {
    factory: { id: "f-1", name: "shop" },
    now: START + 3_600_000,
  });
  expect(total.reviews.count).toBe(1);
  expect(total.cost.first.reported).toMatchObject({ count: 1, mean: 0.5 });
  expect(models.map(({ model }) => model)).toEqual([LUNA]);
});
