/**
 * The numbers of a factory's reviews (`src/numbers/reviews.ts`), over logs written step by step
 * (`review-log.ts`). Each expected figure can be read off the minutes and dollars of its log.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  REVIEW_DEFINITIONS,
  reviewsReport,
  taskReviews,
  type NumbersEvent,
  type ReviewsReport,
} from "../../src/numbers/index.js";
import { computeRisk } from "../../src/review/risk.js";
import {
  finding,
  GIFT,
  LUNA,
  OPUS,
  ReviewLog,
  START,
  TOTALS,
  type LogStep,
} from "./review-log.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

const eventOf = ({ at, ...step }: LogStep, i: number): NumbersEvent => ({
  id: `e-${i}`,
  time: new Date(at).toISOString(),
  ...step,
});

const report = (
  logs: Record<string, ReviewLog>,
  since?: number,
): ReviewsReport =>
  reviewsReport(
    Object.entries(logs).map(([id, { steps }]) =>
      taskReviews(id, steps.map(eventOf)),
    ),
    { factory: { id: "f-1", name: "shop" }, since, now: START + 30 * DAY },
  );

const total = (log: ReviewLog) => report({ "t-1": log }).total;
const minutes = (n: number) => n * MINUTE;
const none = { count: 0, tasks: [] };
const noneKnown = { ...none, notRecorded: none };
const approved = () =>
  new ReviewLog().work("implement").review("approved", { minutes: 1 });
const refused = () =>
  new ReviewLog().work("implement").review("changes_requested", { minutes: 1 });
const once = { count: 1, tasks: ["t-1"] };

describe("the reviews of a factory", () => {
  const both = report({ "t-gift": GIFT, "t-totals": TOTALS });

  it("counts reviews, rounds and the tasks approved in the first", () => {
    expect(both.total.reviews).toEqual({
      count: 4,
      tasks: ["t-gift", "t-totals"],
    });
    expect(both.total.roundsPerTask).toMatchObject({ mean: 2, median: 2 });
    expect(both.total.approvedFirst.tasks).toEqual(["t-totals"]);
  });

  it("tells a first review from a later one, a task's reviews, their share and the time between", () => {
    const { time } = both.total;
    // 12 and 8 minutes; 4 and 6.
    expect(time.first).toMatchObject({
      count: 2,
      mean: minutes(10),
      median: minutes(10),
      slowestTenth: minutes(12),
    });
    expect(time.later).toMatchObject({ count: 2, mean: minutes(5) });
    // 22 of 100 minutes, and 8 of 20.
    expect(time.perTask).toMatchObject({ mean: minutes(15), count: 2 });
    expect(time.shareOfTask).toMatchObject({ mean: 0.31, slowestTenth: 0.4 });
    // Only the review that asked for changes: not the way back from the gate.
    expect(time.toNextReview).toMatchObject({ count: 1, mean: minutes(30) });
  });

  it("keeps a reported cost and an estimated one apart", () => {
    const { cost } = both.total;
    expect(cost.first.reported).toMatchObject({ count: 2, mean: 0.3 });
    expect(cost.later.reported).toMatchObject({ count: 1, mean: 0.1 });
    expect(cost.later.estimated).toMatchObject({ count: 1, mean: 0.2 });
    // $0.50 of the one task and $0.20 of the other.
    expect(cost.perTask.reported).toMatchObject({ count: 2, mean: 0.35 });
    expect(cost.perTask.sum).toMatchObject({ usd: 0.7, estimatedUsd: 0.2 });
  });

  it("gives each model and each tier its own, a task of two models with both", () => {
    expect(
      both.models.map(({ adapter, model, reviews }) => [
        adapter,
        model,
        reviews.count,
      ]),
    ).toEqual([
      ["claude-code", OPUS, 3],
      ["codex", LUNA, 1],
    ]);
    expect(both.models[1]?.time.perTask).toMatchObject({
      mean: minutes(6),
      tasks: ["t-gift"],
    });
    expect(
      both.tiers.map(({ tier, reviews }) => [tier, reviews.count]),
    ).toEqual([
      ["medium", 3],
      ["high", 1],
    ]);
    // Who approved what a person then sent back.
    expect(both.models.map((one) => one.sentBackAfterApproval.count)).toEqual([
      1, 0,
    ]);
  });

  it("counts only what happened since the time given", () => {
    const later = report({ "t-gift": GIFT, "t-totals": TOTALS }, START + DAY);
    expect(later.since).toBe("2026-03-03T09:00:00.000Z");
    expect(later.total.reviews).toEqual({ count: 1, tasks: ["t-totals"] });
    expect(later.total.time.perTask.tasks).toEqual(["t-totals"]);
    expect(later.total.sentBackAfterApproval.count).toBe(0);
    // The gift's model and tier have nothing in the range.
    expect(later.models.map(({ model }) => model)).toEqual([OPUS]);
    expect(later.tiers.map(({ tier }) => tier)).toEqual(["medium"]);
  });

  it("has no value, and no zero, where nothing was measured", () => {
    const { total: empty, models } = report({ "t-1": GIFT }, START + 2 * DAY);
    expect(models).toEqual([]);
    expect(empty.reviews).toEqual(none);
    for (const spread of [
      ...Object.values(empty.time),
      empty.roundsPerTask,
      empty.cost.first.reported,
    ])
      expect(spread).toEqual({
        ...none,
        mean: null,
        median: null,
        slowestTenth: null,
      });
  });

  it("leaves a task that has not finished out of the time per task", () => {
    const running = new ReviewLog()
      .work("implement")
      .review("approved", { minutes: 5 });
    expect(total(running).time.first.count).toBe(1);
    expect(total(running).time.perTask.count).toBe(0);
  });
});

/** The reasons the runtime writes for a change of these files under these rules. */
const reasonsOf = (...files: string[]) =>
  computeRisk({
    config: {
      default: "low",
      rules: [
        { tier: "medium", minDiffLines: 1 },
        { tier: "high", paths: ["src/pay/**", "package.json"] },
        { tier: "high", minDiffLines: 30, testFilesChanged: false },
      ],
      testFiles: ["test/**"],
    },
    diff: {
      available: true,
      files: files.map((path) => ({ path, added: 10, removed: 0 })),
    },
    model: [],
  }).reasons;

const high = (log: ReviewLog, reasons: string[], escalated = false) =>
  log.work("implement").review("changes_requested", {
    minutes: 1,
    tier: "high",
    reasons,
    escalated,
  });

describe("the reviews at high risk", () => {
  const pay = reasonsOf("src/pay/a.ts");

  it("counts those on an escalation, those without one, and the tasks of each rule once, most first", () => {
    const twice = high(high(new ReviewLog(), pay), reasonsOf("package.json"));
    const { highRisk } = report({
      "t-twice": twice,
      "t-large": high(
        new ReviewLog(),
        reasonsOf("src/pay/a.ts", "src/b.ts", "src/c.ts"),
        true,
      ),
      "t-said": high(new ReviewLog(), [
        "declared tier high raises the tier from low",
      ]),
      "t-calm": approved(),
    });
    expect(highRisk).toEqual({
      reviews: { count: 4, tasks: ["t-large", "t-said", "t-twice"] },
      escalated: { count: 1, tasks: ["t-large"] },
      escalationMissing: { count: 3, tasks: ["t-said", "t-twice"] },
      rules: [
        {
          rule: 2,
          matched: ["src/pay/**", "package.json"],
          count: 2,
          tasks: ["t-large", "t-twice"],
        },
        {
          rule: 3,
          matched: ["30 or more changed lines", "no test file changed"],
          count: 1,
          tasks: ["t-large"],
        },
      ],
      noRule: { count: 1, tasks: ["t-said"] },
    });
  });

  it("counts none outside the range", () => {
    const log = high(new ReviewLog(), pay);
    expect(report({ "t-1": log }, START + DAY).highRisk).toEqual({
      reviews: none,
      escalated: none,
      escalationMissing: none,
      rules: [],
      noRule: none,
    });
  });
});

/** One review with one finding that says `blocks`. */
const withFinding = (blocks?: string) =>
  new ReviewLog().work("implement").review("approved", {
    minutes: 1,
    findings: [finding(3, "high", blocks)],
  });

describe("the findings of the reviews", () => {
  it("counts a finding by its severity and by its category, else what it blocked as, else none", () => {
    const { bySeverity, byCategory, foundLate } = report({ "t-gift": GIFT })
      .total.findings;
    expect(
      bySeverity.map(({ name, count, blocked }) => [
        name,
        count,
        blocked.count,
      ]),
    ).toEqual([
      ["high", 1, 1],
      ["medium", 1, 1],
      ["low", 2, 0],
    ]);
    expect(
      byCategory.map(({ name, count, blocked }) => [
        name,
        count,
        blocked.count,
      ]),
    ).toEqual([
      ["no category", 2, 0],
      ["criterion", 1, 1],
      ["wrong-result", 1, 1],
    ]);
    expect(foundLate).toEqual(noneKnown);
  });

  it("names the tasks whose findings blocked, and those of which it is not recorded, apart", () => {
    const { findings } = report({
      "t-blocked": withFinding("criterion"),
      "t-note": withFinding("none"),
      "t-old": withFinding(),
    }).total;
    expect(findings.bySeverity).toEqual([
      {
        name: "high",
        count: 3,
        tasks: ["t-blocked", "t-note", "t-old"],
        blocked: {
          count: 1,
          tasks: ["t-blocked"],
          notRecorded: { count: 1, tasks: ["t-old"] },
        },
      },
    ]);
    // The two without a category: the one did not block, of the other it is not known.
    expect(findings.byCategory[0]).toEqual({
      name: "no category",
      count: 2,
      tasks: ["t-note", "t-old"],
      blocked: {
        count: null,
        tasks: [],
        notRecorded: { count: 1, tasks: ["t-old"] },
      },
    });
  });

  it("calls a blocking finding late when no earlier review listed it", () => {
    const log = new ReviewLog()
      .work("implement")
      .review("changes_requested", {
        minutes: 1,
        findings: [finding(3, "high", "criterion")],
      })
      .work("implement")
      .review("changes_requested", {
        minutes: 1,
        findings: [
          finding(3, "high", "criterion"),
          finding(40, "high", "security"),
          finding(50, "low", "none"),
        ],
      });
    expect(total(log).findings.foundLate).toEqual({
      ...once,
      notRecorded: none,
    });
  });
});

describe("a task that went back after a review", () => {
  it("by the reviewer, and then approved: not after approval", () => {
    const log = refused()
      .work("implement")
      .review("approved", { minutes: 1 })
      .work("deliver")
      .end();
    expect(total(log).sentBackByReviewer).toEqual(once);
    expect(total(log).sentBackAfterApproval.count).toBe(0);
  });

  it("by an answer at a gate, of the review's stage or of a later one", () => {
    for (const log of [
      approved().answer("review", true),
      approved().work("ship").answer("ship", true),
    ]) {
      const { sentBackAfterApproval, sentBackByReviewer } = total(
        log.work("implement"),
      );
      expect(sentBackAfterApproval).toEqual({
        ...once,
        byGate: once,
        byOther: none,
      });
      expect(sentBackByReviewer.count).toBe(0);
    }
  });

  it("by a delivery after a gate let it go on: something else, and once for one approval", () => {
    const log = approved()
      .answer("review", false)
      .work("deliver")
      .work("implement")
      .work("deliver")
      .work("implement");
    expect(total(log).sentBackAfterApproval).toEqual({
      ...once,
      byGate: none,
      byOther: once,
    });
  });

  it("not by an answer to what an agent asked in the middle of its work", () => {
    const ask = { gateId: "g-2", gate: "blocked" };
    const log = approved()
      .enter("report")
      .add("gate.opened", "report", { ...ask, mode: "requested" })
      .add("gate.answered", "report", { ...ask, by: "human", channel: "cli" })
      .leave("report")
      .add("edge.chosen", "report", {
        kickback: true,
        afterGates: ["report/blocked"],
      })
      .work("implement");
    expect(total(log).sentBackAfterApproval.byOther).toEqual(once);
  });

  it("only to a stage before the review: from the delivery to the review itself is none", () => {
    const log = approved().work("deliver").startReview();
    expect(total(log).sentBackAfterApproval.count).toBe(0);
  });

  it("not by a review whose changes a person let go", () => {
    const log = refused()
      .answer("review", false)
      .work("deliver")
      .work("implement");
    expect(total(log).sentBackByReviewer.count).toBe(0);
    expect(total(log).sentBackAfterApproval.count).toBe(0);
  });
});

describe("what a log lacks", () => {
  it("a review from before findings said whether they blocked is read, without the numbers it cannot give", () => {
    const old = new ReviewLog()
      .enter("review")
      .add("review.assigned", "review", {
        adapter: "claude-code",
        model: OPUS,
      })
      .wait(3)
      .add("output.accepted", "review", {
        outputs: { verdict: "approved", findings: [finding(3, "high")] },
      })
      .leave("review")
      .end();
    const { total: numbers, tiers } = report({ "t-1": old });
    expect(numbers.time.first.mean).toBe(minutes(3));
    expect(numbers.cost.first.reported.mean).toBeNull();
    expect(numbers.findings.bySeverity).toEqual([
      {
        name: "high",
        ...once,
        blocked: { count: null, tasks: [], notRecorded: once },
      },
    ]);
    // A first review finds nothing late, whatever its findings leave out.
    expect(numbers.findings.foundLate).toEqual(noneKnown);
    expect(numbers.findings.byCategory[0]?.name).toBe("no category");
    expect(tiers.map(({ tier }) => tier)).toEqual(["not recorded"]);
  });

  it("a later review of an older version: what it newly raised is not known to be late, and not zero", () => {
    const lateOf = (...findings: ReturnType<typeof finding>[]) =>
      total(
        new ReviewLog()
          .work("implement")
          .review("changes_requested", {
            minutes: 1,
            findings: [finding(3, "high")],
          })
          .work("implement")
          .review("approved", { minutes: 1, findings }),
      ).findings.foundLate;
    expect(lateOf(finding(40, "high"))).toEqual({
      count: null,
      tasks: [],
      notRecorded: once,
    });
    // Listed before: not late, whether it blocked or not.
    expect(lateOf(finding(3, "high"))).toEqual(noneKnown);
    // Without a file nothing tells whether it was listed before.
    expect(
      lateOf({ severity: "high", description: "no", blocks: "criterion" }),
    ).toEqual({ count: null, tasks: [], notRecorded: once });
    expect(
      lateOf(finding(40, "high"), finding(50, "high", "security")),
    ).toEqual({ ...once, notRecorded: once });
  });

  it("a review skipped for low risk, one without a verdict and events of another version are no reviews", () => {
    const log = new ReviewLog()
      .add("something.new", "review", { any: 1 })
      .enter("review")
      .add("review.skipped", "review", { tier: "low" })
      .add("output.accepted", "review", {
        outputs: { verdict: "approved", findings: [], skipped: true },
      })
      .leave("review")
      .startReview()
      .end("failed");
    expect(total(log).reviews.count).toBe(0);
    expect(report({ "t-1": log }).models).toEqual([]);
  });

  it("names the model a turn was corrected to", () => {
    const events = TOTALS.steps.map(eventOf);
    const turn = events.find(({ type }) => type === "turn.completed");
    const corrected: NumbersEvent = {
      type: "turn.corrected",
      time: new Date(START + 2 * DAY).toISOString(),
      payload: { turn: turn?.id, model: "claude-opus-5-6" },
    };
    const { models } = reviewsReport(
      [taskReviews("t-1", [...events, corrected])],
      { factory: { id: "f-1", name: "shop" }, now: START + 3 * DAY },
    );
    expect(models.map(({ model }) => model)).toEqual(["claude-opus-5-6"]);
  });
});

it("docs/cli.md says of each number what the code says", () => {
  const doc = readFileSync(
    new URL("../../docs/cli.md", import.meta.url),
    "utf8",
  ).replace(/\s+/g, " ");
  for (const [key, definition] of Object.entries(REVIEW_DEFINITIONS))
    expect(doc, key).toContain(definition);
});
