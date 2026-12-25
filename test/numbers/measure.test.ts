/**
 * What the Measure view counts: a scorer's verdicts, cost and second judgements folded from a log,
 * and the cost-against-pass-rate points of a benchmark run.
 */
import { describe, expect, it } from "vitest";
import type { Json } from "../../src/model/types.js";
import {
  averageCost,
  COST_NOT_REPORTED,
  costAgainstPassRate,
  emptyScorerTally,
  foldScore,
  NO_PASS_RATE,
  SCORE_EVENT_TYPES,
  tallyScores,
  targetLabel,
  type NumbersEvent,
  type ScorerTally,
} from "../../src/numbers/index.js";

/** A payload as a test writes it: a field set to undefined is a field the log leaves out. */
type Fields = { [key: string]: Json | undefined };

const recorded = (
  at: string,
  payload: Fields,
  taskId = "t-aaaa11",
): NumbersEvent => ({ type: "score.recorded", time: at, taskId, payload });

const turn = (sessionKey: string, usage?: Json): NumbersEvent => ({
  type: "turn.completed",
  time: "2026-03-01T09:00:00.000Z",
  taskId: "t-aaaa11",
  payload: usage === undefined ? { sessionKey } : { sessionKey, usage },
});

const verdict = (overrides: Fields = {}) => ({
  scorer: "Docs quality",
  slug: "docs-quality",
  target: { kind: "worker", name: "implementer" },
  label: "solid",
  score: 1,
  passingScore: 0.75,
  passed: true,
  reason: "The change is correct.",
  validated: false,
  rubricDigest: "digest-1",
  ...overrides,
});

describe("a scorer’s verdicts", () => {
  it("reads the scores, the second judgements and the turns, which have the cost", () => {
    expect(SCORE_EVENT_TYPES).toEqual([
      "score.recorded",
      "score.repeated",
      "turn.completed",
    ]);
  });

  it("keeps the verdicts and the tasks they are of, and names the scorer", () => {
    const tallies = tallyScores([
      recorded("2026-03-01T09:00:00.000Z", verdict()),
      recorded(
        "2026-03-02T09:00:00.000Z",
        verdict({ label: "weak", passed: false, reason: "Unverified." }),
        "t-bbbb22",
      ),
      recorded("2026-03-03T09:00:00.000Z", verdict(), "t-cccc33"),
    ]);
    const tally = tallies.get("docs-quality")!;
    expect(tally.name).toBe("Docs quality");
    expect(tally.given.map(({ verdict: one }) => one.passed)).toEqual([
      true,
      false,
      true,
    ]);
    expect(tally.tasks.size).toBe(3);
    expect(tally.given[0]?.source).toEqual({ rubricDigest: "digest-1" });
  });

  it("keeps the verdicts in the order of the log, with the task, the target and the reason", () => {
    const tallies = tallyScores([
      recorded("2026-03-01T09:00:00.000Z", verdict()),
      recorded(
        "2026-03-02T09:00:00.000Z",
        verdict({
          target: { kind: "task" },
          label: "weak",
          passed: false,
          reason: "No proof.",
        }),
        "t-bbbb22",
      ),
    ]);
    expect(tallies.get("docs-quality")?.given.map((g) => g.verdict)).toEqual([
      {
        taskId: "t-aaaa11",
        target: "worker implementer",
        label: "solid",
        passed: true,
        reason: "The change is correct.",
        at: "2026-03-01T09:00:00.000Z",
      },
      {
        taskId: "t-bbbb22",
        target: "task",
        label: "weak",
        passed: false,
        reason: "No proof.",
        at: "2026-03-02T09:00:00.000Z",
      },
    ]);
  });

  it("passes on whose model judged and whether the code was read, where the score says so", () => {
    const code = { given: false, reason: "the task has no repository" };
    const tallies = tallyScores([
      recorded(
        "2026-03-01T09:00:00.000Z",
        verdict({ independence: "different-family", code }),
      ),
    ]);
    expect(tallies.get("docs-quality")?.given[0]?.verdict).toMatchObject({
      independence: "different-family",
      code,
    });
  });

  it("keeps one tally per scorer, and with each verdict the rubric and the model it was made with", () => {
    const tallies = tallyScores([
      recorded("2026-03-01T09:00:00.000Z", verdict()),
      recorded(
        "2026-03-01T09:00:01.000Z",
        verdict({
          scorer: "Clarity",
          slug: "clarity",
          label: "clear",
          rubricDigest: "digest-c",
        }),
      ),
      recorded(
        "2026-03-04T09:00:00.000Z",
        verdict({ rubricDigest: "digest-2" }),
      ),
    ]);
    expect([...tallies.keys()].toSorted()).toEqual(["clarity", "docs-quality"]);
    const sources = (slug: string) =>
      tallies.get(slug)?.given.map(({ source }) => source.rubricDigest);
    expect(sources("docs-quality")).toEqual(["digest-1", "digest-2"]);
    expect(sources("clarity")).toEqual(["digest-c"]);
  });
});

describe("a scorer’s verdicts", () => {
  it("a verdict that records no rubric has none: an earlier one never stands in for it", () => {
    const tally = tallyScores([
      recorded("2026-03-01T09:00:00.000Z", verdict()),
      recorded(
        "2026-03-02T09:00:00.000Z",
        verdict({ rubricDigest: undefined }),
      ),
    ]).get("docs-quality")!;
    expect(tally.given.map(({ source }) => source)).toEqual([
      { rubricDigest: "digest-1" },
      {},
    ]);
  });

  it("skips another event type, a payload that is not an object and a verdict with no slug", () => {
    const tallies = tallyScores([
      {
        type: "turn.completed",
        time: "2026-03-01T09:00:00.000Z",
        payload: verdict(),
      },
      {
        type: "score.recorded",
        time: "2026-03-01T09:00:01.000Z",
        payload: "not an object",
      },
      recorded("2026-03-01T09:00:02.000Z", verdict({ slug: "" })),
      recorded("2026-03-01T09:00:03.000Z", verdict({ slug: 42 })),
    ]);
    expect(tallies.size).toBe(0);
  });

  it("reads a field of the wrong type as missing, and never as a pass", () => {
    const tally = tallyScores([
      recorded("2026-03-01T09:00:00.000Z", {
        slug: "x",
        label: 7,
        passed: "yes",
        reason: null,
      }),
    ]).get("x")!;
    expect(tally.name).toBe("x");
    expect(tally.given[0]?.verdict).toEqual({
      taskId: "t-aaaa11",
      target: "task",
      label: "",
      passed: false,
      reason: "",
      at: "2026-03-01T09:00:00.000Z",
    });
  });

  it("an empty tally has no average cost, not a zero", () => {
    const tally = emptyScorerTally("clarity");
    expect(tally).toMatchObject({
      slug: "clarity",
      name: "clarity",
      given: [],
    });
    expect(averageCost(tally.cost)).toBeNull();
  });

  it("sums what every call of the judge cost, and says apart how many reported nothing", () => {
    const tallies = tallyScores([
      turn("t-aaaa11:score:docs-quality:implementer:j-1", { costUsd: 0.01 }),
      turn("t-aaaa11:score:docs-quality:implementer:j-1", { costUsd: 0.03 }),
      turn("t-bbbb22:score:docs-quality:implementer:j-2"),
      // The task's own turn is no judge's.
      turn("t-aaaa11:implement", { costUsd: 5 }),
    ]);
    expect([...tallies.keys()]).toEqual(["docs-quality"]);
    const cost = tallies.get("docs-quality")!.cost;
    expect(cost).toMatchObject({ reported: 2, notReported: 1 });
    expect(cost.usd).toBeCloseTo(0.04, 10);
    expect(averageCost(cost)?.usd).toBeCloseTo(0.02, 10);
  });

  it("keeps each run of a second judgement, one answer for each target", () => {
    const repeated = (run: string, same: boolean, taskId: string) => ({
      type: "score.repeated",
      time: "2026-03-01T09:00:00.000Z",
      taskId,
      model: "judge",
      payload: { ...verdict(), run, of: 10, same },
    });
    const tally = tallyScores([
      repeated("r-1", true, "t-a"),
      repeated("r-1", false, "t-b"),
      repeated("r-1", true, "t-b"),
      repeated("r-2", true, "t-a"),
    ]).get("docs-quality")!;
    expect(tally.given).toEqual([]);
    expect(
      tally.repeats.map(({ run, of, same }) => [run, of, [...same.values()]]),
    ).toEqual([
      ["r-1", 10, [true, false]],
      ["r-2", 10, [true]],
    ]);
  });

  it("names a target as the log holds it", () => {
    expect(targetLabel({ kind: "worker", name: "implementer" })).toBe(
      "worker implementer",
    );
    expect(targetLabel({ kind: "stage", name: "review" })).toBe("stage review");
    expect(targetLabel({ kind: "task" })).toBe("task");
    expect(targetLabel(undefined)).toBe("task");
    expect(targetLabel({ kind: "worker" })).toBe("worker");
  });

  it("folds into a tally that is already there", () => {
    const tallies = new Map<string, ScorerTally>();
    foldScore(tallies, recorded("2026-03-01T09:00:00.000Z", verdict()));
    foldScore(tallies, recorded("2026-03-02T09:00:00.000Z", verdict()));
    expect(tallies.get("docs-quality")?.given).toHaveLength(2);
  });
});

describe("cost against pass rate", () => {
  it("draws a point per configuration that reported both", () => {
    const chart = costAgainstPassRate([
      { configuration: "careful", costUsd: 0.04, passRate: 1, ran: 2 },
      { configuration: "thrifty", costUsd: 0.013, passRate: 0.5, ran: 2 },
    ]);
    expect(chart.points).toEqual([
      { configuration: "careful", costUsd: 0.04, passRate: 1, ran: 2 },
      { configuration: "thrifty", costUsd: 0.013, passRate: 0.5, ran: 2 },
    ]);
    expect(chart.omitted).toEqual([]);
  });

  it("never draws a cost nobody reported at zero: it lists the configuration instead", () => {
    const chart = costAgainstPassRate([
      { configuration: "fast", costUsd: null, passRate: 1, ran: 1 },
      { configuration: "broken", costUsd: 0.02, passRate: null, ran: 0 },
      { configuration: "careful", costUsd: 0.04, passRate: 1, ran: 2 },
    ]);
    expect(chart.points.map((p) => p.configuration)).toEqual(["careful"]);
    expect(chart.omitted).toEqual([
      { configuration: "fast", reason: COST_NOT_REPORTED },
      { configuration: "broken", reason: NO_PASS_RATE },
    ]);
    expect(COST_NOT_REPORTED).toBe("cost not reported");
  });

  it("a run with no configuration has no point and nothing to list", () => {
    expect(costAgainstPassRate([])).toEqual({ points: [], omitted: [] });
  });
});
