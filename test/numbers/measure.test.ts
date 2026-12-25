/**
 * What the Measure view counts: a scorer's verdicts folded from a log, the state its agreement
 * record gives it, and the cost-against-pass-rate points of a benchmark run.
 */
import { describe, expect, it } from "vitest";
import { JUDGE_READS } from "../../src/measure/judge-reads.js";
import type { Json } from "../../src/model/types.js";
import {
  COST_NOT_REPORTED,
  costAgainstPassRate,
  emptyScorerTally,
  foldScore,
  LAST_VERDICTS,
  NO_PASS_RATE,
  readAgreementNumbers,
  scorerState,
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
  it("reads only score.recorded", () => {
    expect(SCORE_EVENT_TYPES).toEqual(["score.recorded"]);
  });

  it("counts the verdicts, the ones that passed and the pass rate, and names the scorer", () => {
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
    expect(tally.verdicts).toBe(3);
    expect(tally.passed).toBe(2);
    expect(tally.passRate).toBeCloseTo(2 / 3, 10);
    expect(tally.rubricDigest).toBe("digest-1");
  });

  it("keeps the verdicts newest first, with the task, the target and the reason", () => {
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
    expect(tallies.get("docs-quality")?.last).toEqual([
      {
        taskId: "t-bbbb22",
        target: "task",
        label: "weak",
        passed: false,
        reason: "No proof.",
        at: "2026-03-02T09:00:00.000Z",
      },
      {
        taskId: "t-aaaa11",
        target: "worker implementer",
        label: "solid",
        passed: true,
        reason: "The change is correct.",
        at: "2026-03-01T09:00:00.000Z",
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
    expect(tallies.get("docs-quality")?.last[0]).toMatchObject({
      independence: "different-family",
      code,
    });
  });

  it("keeps at most ten verdicts, the ten newest", () => {
    const events = Array.from({ length: 14 }, (_, i) =>
      recorded(
        `2026-03-01T09:00:${String(i).padStart(2, "0")}.000Z`,
        verdict({ label: `l${i}` }),
        `t-${i}`,
      ),
    );
    const tally = tallyScores(events).get("docs-quality")!;
    expect(tally.verdicts).toBe(14);
    expect(tally.last).toHaveLength(LAST_VERDICTS);
    expect(tally.last[0]?.label).toBe("l13");
    expect(tally.last[LAST_VERDICTS - 1]?.label).toBe("l4");
  });

  it("keeps one tally per scorer and takes the rubric digest of the latest verdict", () => {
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
    expect(tallies.get("docs-quality")?.rubricDigest).toBe("digest-2");
    expect(tallies.get("clarity")?.rubricDigest).toBe("digest-c");
  });
});

describe("a scorer’s verdicts", () => {
  it("a verdict that records no rubric clears the digest: an earlier one never stands in for it", () => {
    const tally = tallyScores([
      recorded("2026-03-01T09:00:00.000Z", verdict()),
      recorded(
        "2026-03-02T09:00:00.000Z",
        verdict({ rubricDigest: undefined }),
      ),
    ]).get("docs-quality")!;
    expect(tally.verdicts).toBe(2);
    expect(tally.rubricDigest).toBeUndefined();
    expect("rubricDigest" in tally).toBe(false);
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
    expect(tally.passed).toBe(0);
    expect(tally.passRate).toBe(0);
    expect(tally.last[0]).toEqual({
      taskId: "t-aaaa11",
      target: "task",
      label: "",
      passed: false,
      reason: "",
      at: "2026-03-01T09:00:00.000Z",
    });
  });

  it("an empty tally has no pass rate at all, not a zero", () => {
    expect(emptyScorerTally("clarity")).toEqual({
      slug: "clarity",
      name: "clarity",
      verdicts: 0,
      passed: 0,
      passRate: null,
      last: [],
    });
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
    expect(tallies.get("docs-quality")?.verdicts).toBe(2);
  });
});

/** What the log's latest verdict of the scorer says, as `scorerState` takes it. */
const latest = (rubricDigest?: string, verdicts = 2) =>
  rubricDigest === undefined ? { verdicts } : { verdicts, rubricDigest };

/** The agreement record the tests of the record start from. */
const record = {
  schemaVersion: 1,
  slug: "docs-quality",
  rubricDigest: "digest-1",
  judgeReads: JUDGE_READS,
  n: 20,
  agreement: 0.9,
  kappa: 0.78,
  thresholds: { minSamples: 20, minAgreement: 0.8 },
  validated: true,
  computedAt: "2026-03-02T09:00:00.000Z",
};

describe("the agreement record", () => {
  it("reads the numbers it holds", () => {
    expect(readAgreementNumbers(record)).toEqual({
      n: 20,
      agreement: 0.9,
      kappa: 0.78,
      minSamples: 20,
      minAgreement: 0.8,
      validated: true,
      computedAt: "2026-03-02T09:00:00.000Z",
      rubricDigest: "digest-1",
      judgeReads: JUDGE_READS,
    });
  });

  it("is undefined for a file that holds no record, and reads a missing number as missing", () => {
    for (const value of [undefined, null, "text", 42, ["a"]])
      expect(readAgreementNumbers(value)).toBeUndefined();
    expect(readAgreementNumbers({})).toEqual({
      n: 0,
      agreement: null,
      kappa: null,
      minSamples: null,
      minAgreement: null,
      validated: false,
    });
  });

  it("validates a scorer only with a record that passes under the rubric its verdicts were made with", () => {
    expect(
      scorerState(readAgreementNumbers(record), latest("digest-1")),
    ).toEqual({
      validated: true,
      reason: "agreement 90% on n=20 meets the thresholds",
    });
    // No record at all: the command that makes one is in the words.
    const none = scorerState(undefined, latest("digest-1"));
    expect(none.validated).toBe(false);
    expect(none.reason).toContain("ofs score agreement");
    // The rubric moved on since the record.
    const stale = scorerState(readAgreementNumbers(record), latest("digest-2"));
    expect(stale.validated).toBe(false);
    expect(stale.reason).toMatch(/rubric or the labels changed/);
    // A record from before the judge read the change, with verdicts as old as it is.
    const { judgeReads: _reads, ...old } = record;
    const before = scorerState(readAgreementNumbers(old), latest("digest-1"));
    expect(before.validated).toBe(false);
    expect(before.reason).toMatch(/what the judge reads changed/);
    // Below the thresholds.
    const low = scorerState(
      readAgreementNumbers({ ...record, n: 4, agreement: 0.5 }),
      latest("digest-1"),
    );
    expect(low).toEqual({
      validated: false,
      reason:
        "agreement 50% on n=4 does not meet the thresholds (needs n >= 20, agreement >= 80%)",
    });
  });
});

describe("the agreement record", () => {
  it("checks the numbers against the thresholds again, whatever the record claims", () => {
    // A record that claims to be validated without the numbers behind it validates nothing: not
    // an agreement of none, not too few samples, not an agreement under the threshold.
    for (const claim of [
      { n: 0, agreement: null },
      { n: 1, agreement: 1 },
      { n: 40, agreement: 0.5 },
    ]) {
      const state = scorerState(
        readAgreementNumbers({ ...record, ...claim, validated: true }),
        latest("digest-1"),
      );
      expect(state.validated, JSON.stringify(claim)).toBe(false);
      expect(state.reason, JSON.stringify(claim)).toMatch(
        /does not meet the thresholds/,
      );
    }
    // A record whose numbers pass is validated even when it does not claim to be, and the
    // thresholds are met exactly at their value.
    expect(
      scorerState(
        readAgreementNumbers({ ...record, validated: false }),
        latest("digest-1"),
      ).validated,
    ).toBe(true);
    expect(
      scorerState(
        readAgreementNumbers({ ...record, n: 20, agreement: 0.8 }),
        latest("digest-1"),
      ).validated,
    ).toBe(true);
  });

  it("a record with no thresholds validates nothing", () => {
    const noThresholds = scorerState(
      readAgreementNumbers({ ...record, thresholds: {} }),
      latest("digest-1"),
    );
    expect(noThresholds.validated).toBe(false);
    expect(noThresholds.reason).toMatch(/names no thresholds/);
    expect(
      scorerState(
        readAgreementNumbers({
          n: 3,
          agreement: 1,
          rubricDigest: "digest-1",
          validated: true,
        }),
        latest("digest-1"),
      ).validated,
    ).toBe(false);
  });

  it("needs the rubric named on both sides: a record of no stated rubric, or a verdict of none", () => {
    // The record does not say which rubric it was computed under.
    for (const verdicts of [
      latest("digest-1"),
      latest(undefined),
      { verdicts: 0 },
    ]) {
      const noDigest = scorerState(
        readAgreementNumbers({ ...record, rubricDigest: undefined }),
        verdicts,
      );
      expect(noDigest.validated, JSON.stringify(verdicts)).toBe(false);
      expect(noDigest.reason).toMatch(/record does not say which rubric/);
    }
    // The scorer has verdicts, but the latest one records no rubric: it cannot be tied to the
    // record, so the scorer stays unvalidated however good the record looks.
    const noVerdictDigest = scorerState(
      readAgreementNumbers(record),
      latest(undefined),
    );
    expect(noVerdictDigest.validated).toBe(false);
    expect(noVerdictDigest.reason).toMatch(
      /latest score does not say which rubric/,
    );
  });

  it("a scorer with a record but no verdict in the log at all is judged on the record alone", () => {
    expect(scorerState(readAgreementNumbers(record), { verdicts: 0 })).toEqual({
      validated: true,
      reason: "agreement 90% on n=20 meets the thresholds",
    });
    // An empty tally is exactly that case.
    expect(
      scorerState(
        readAgreementNumbers(record),
        emptyScorerTally("docs-quality"),
      ).validated,
    ).toBe(true);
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
