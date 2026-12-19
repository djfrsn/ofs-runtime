/**
 * Eval: fixture logs give the exact signals, patterns and counts; the threshold; `--task`;
 * `--since`; used signals; unvalidated scores left out, and labelled when included.
 */
import { describe, expect, it } from "vitest";
import {
  buildReport,
  commandClass,
  extractSignals,
  parseSince,
  patternId,
  reasonClass,
  type Signal,
} from "../../src/improve/index.js";
import { ev } from "./helpers.js";

const OPTS = { improveScorers: new Set(["quality"]) };
const T = (d: number) => `2026-12-${String(d).padStart(2, "0")}T10:00:00.000Z`;

/** Three tasks with the same failed check, a kickback, permission denials, judges and more. */
function fixtureLog() {
  return [
    ev("t-aaaaaa", "task.created", { request: "one" }, { time: T(1) }),
    ev(
      "t-aaaaaa",
      "stage.started",
      { visit: 1 },
      { stage: "implement", worker: "implementer", time: T(1) },
    ),
    ev(
      "t-aaaaaa",
      "check.ran",
      {
        visit: 1,
        attempt: 1,
        name: "tests",
        command: "npm test",
        passed: false,
        exitCode: 1,
        timedOut: false,
        durationMs: 5,
        output: { sha256: "x", size: 4, text: "FAIL" },
      },
      { stage: "implement", worker: "implementer", time: T(1) },
    ),
    ev(
      "t-aaaaaa",
      "output.rejected",
      {
        visit: 1,
        attempt: 1,
        reason: "check tests failed: `npm test` exited with 1",
      },
      { stage: "implement", worker: "implementer", time: T(1) },
    ),
    ev(
      "t-aaaaaa",
      "permission.decided",
      {
        tool: "Bash",
        toolKind: "execute",
        command: "git push origin main",
        decision: "denied",
      },
      { stage: "implement", worker: "implementer", time: T(1) },
    ),
    ev(
      "t-aaaaaa",
      "permission.decided",
      { tool: "Bash", toolKind: "execute", command: "ls", decision: "allowed" },
      { stage: "implement", worker: "implementer", time: T(1) },
    ),
    ev(
      "t-aaaaaa",
      "gate.answered",
      {
        gateId: "g-aaaaaa",
        gate: "ship",
        choice: "reject",
        text: "the tests are thin",
        by: "human",
        channel: "cli",
      },
      { stage: "implement", time: T(2), id: "e-answer0001" },
    ),
    ev(
      "t-aaaaaa",
      "edge.chosen",
      {
        scope: "root",
        from: "review",
        to: "implement",
        how: "model",
        options: [],
        kickback: true,
        afterGates: ["review/ship"],
      },
      { stage: "review", worker: "foreman", time: T(2), id: "e-kickback01" },
    ),
    ev(
      "t-aaaaaa",
      "edge.chosen",
      {
        scope: "root",
        from: "implement",
        to: "review",
        how: "code",
        options: [],
        kickback: false,
      },
      { stage: "implement", worker: "foreman", time: T(2) },
    ),
    ev(
      "t-aaaaaa",
      "visit.counted",
      { visit: 2, maxVisits: 5 },
      { stage: "implement", worker: "implementer", time: T(2) },
    ),
    ev(
      "t-aaaaaa",
      "visit.counted",
      { visit: 1, maxVisits: 5 },
      { stage: "review", worker: "reviewer", time: T(2) },
    ),

    ev(
      "t-bbbbbb",
      "stage.started",
      { visit: 1 },
      { stage: "implement", worker: "implementer", time: T(3) },
    ),
    ev(
      "t-bbbbbb",
      "check.ran",
      {
        visit: 1,
        attempt: 1,
        name: "tests",
        command: "npm test",
        passed: false,
        exitCode: 2,
        timedOut: false,
        durationMs: 5,
        output: { sha256: "y", size: 4, text: "FAIL" },
      },
      { stage: "implement", worker: "implementer", time: T(3) },
    ),
    ev(
      "t-bbbbbb",
      "output.rejected",
      {
        visit: 1,
        attempt: 1,
        reason: "check tests failed: `npm test` exited with 2",
      },
      { stage: "implement", worker: "implementer", time: T(3) },
    ),
    ev(
      "t-bbbbbb",
      "output.rejected",
      {
        visit: 1,
        attempt: 2,
        reason:
          "outputs do not match the output schema: outputs must have required property 'summary'",
      },
      { stage: "implement", worker: "implementer", time: T(3) },
    ),
    ev(
      "t-bbbbbb",
      "check.ran",
      {
        visit: 1,
        attempt: 3,
        name: "lint",
        command: "npm run lint",
        passed: true,
        exitCode: 0,
        timedOut: false,
        durationMs: 5,
        output: { sha256: "z", size: 0, text: "" },
      },
      { stage: "implement", worker: "implementer", time: T(3) },
    ),
    ev(
      "t-bbbbbb",
      "permission.decided",
      {
        tool: "Bash",
        toolKind: "execute",
        command: "git push --force",
        decision: "denied",
      },
      { stage: "implement", worker: "implementer", time: T(3) },
    ),
    ev(
      "t-bbbbbb",
      "visit.limit",
      { visit: 4, maxVisits: 3 },
      { stage: "implement", worker: "implementer", time: T(4) },
    ),
    ev(
      "t-bbbbbb",
      "task.failed",
      { reason: "visit limit", step: "enter" },
      { worker: "foreman", time: T(4) },
    ),
    ev(
      "t-bbbbbb",
      "task.retried",
      {
        by: "human",
        channel: "cli",
        previousFailure: "visit limit",
        note: "try again with a smaller change",
        position: {},
      },
      { time: T(4) },
    ),

    ev(
      "t-cccccc",
      "stage.started",
      { visit: 1 },
      { stage: "implement", worker: "implementer", time: T(5) },
    ),
    ev(
      "t-cccccc",
      "check.ran",
      {
        visit: 1,
        attempt: 1,
        name: "tests",
        command: "npm test",
        passed: false,
        exitCode: null,
        timedOut: true,
        durationMs: 5,
        output: { sha256: "w", size: 4, text: "slow" },
      },
      { stage: "implement", worker: "implementer", time: T(5) },
    ),
    ev(
      "t-cccccc",
      "output.rejected",
      {
        visit: 1,
        attempt: 1,
        reason: "check tests failed: `npm test` timed out",
      },
      { stage: "implement", worker: "implementer", time: T(5) },
    ),
    ev(
      "t-cccccc",
      "permission.decided",
      { tool: "WebFetch", toolKind: "fetch", decision: "denied" },
      { stage: "implement", worker: "implementer", time: T(5) },
    ),
    ev(
      "t-cccccc",
      "edge.rejected",
      {
        scope: "root",
        from: "review",
        attempt: 1,
        reason: '"edge" must be a whole number from 1 to 2, got 3',
        options: [],
      },
      { stage: "review", worker: "foreman", time: T(5) },
    ),
    ev(
      "t-cccccc",
      "gate.rejected",
      { gate: "ship", attempt: 1, reason: '"open" must be true or false' },
      { stage: "implement", worker: "foreman", time: T(5) },
    ),
    ev(
      "t-cccccc",
      "error",
      { during: "turn", message: "adapter crashed" },
      { stage: "implement", worker: "implementer", time: T(5) },
    ),
    ev(
      "t-cccccc",
      "task.cancelled",
      { reason: "not needed any more", by: "human", channel: "cli" },
      { time: T(6) },
    ),
    ev(
      "t-cccccc",
      "score.recorded",
      {
        scorer: "Quality",
        slug: "quality",
        target: { kind: "worker", name: "implementer" },
        label: "bad",
        score: 0,
        passingScore: 0.5,
        passed: false,
        reason: "no tests",
        validated: true,
        rubricDigest: "d",
        attempts: 1,
      },
      { time: T(6) },
    ),
    ev(
      "t-cccccc",
      "score.recorded",
      {
        scorer: "Quality",
        slug: "quality",
        target: { kind: "worker", name: "implementer" },
        label: "bad",
        score: 0,
        passingScore: 0.5,
        passed: false,
        reason: "still no tests",
        validated: false,
        rubricDigest: "d",
        attempts: 1,
      },
      { time: T(6) },
    ),
    ev(
      "t-cccccc",
      "score.recorded",
      {
        scorer: "Other",
        slug: "other",
        target: { kind: "task" },
        label: "bad",
        score: 0,
        passingScore: 0.5,
        passed: false,
        reason: "x",
        validated: true,
        rubricDigest: "d",
        attempts: 1,
      },
      { time: T(6) },
    ),
    ev(
      "t-cccccc",
      "score.recorded",
      {
        scorer: "Quality",
        slug: "quality",
        target: { kind: "worker", name: "implementer" },
        label: "good",
        score: 1,
        passingScore: 0.5,
        passed: true,
        reason: "ok",
        validated: true,
        rubricDigest: "d",
        attempts: 1,
      },
      { time: T(6) },
    ),
  ];
}

const summary = (signals: Signal[]) =>
  signals.map((s) => [s.kind, s.taskId, s.stage ?? null, s.detail ?? null]);

describe("signals from a fixture log", () => {
  it("finds exactly the signals of the table, with task and event ids", () => {
    const signals = extractSignals(fixtureLog(), OPTS);
    expect(summary(signals)).toEqual([
      ["check-failed", "t-aaaaaa", "implement", "tests"],
      // the output.rejected right after the failed check is the same problem: not counted twice
      ["permission-denied", "t-aaaaaa", "implement", "git push"],
      ["kickback", "t-aaaaaa", "review", "back to implement"],
      ["rework", "t-aaaaaa", "implement", null],
      ["check-failed", "t-bbbbbb", "implement", "tests"],
      [
        "output-rejected",
        "t-bbbbbb",
        "implement",
        "outputs do not match the output schema: outputs must have required property …",
      ],
      ["permission-denied", "t-bbbbbb", "implement", "git push"],
      ["visit-limit", "t-bbbbbb", "implement", null],
      // no envelope stage: the stage last entered
      ["task-failed", "t-bbbbbb", "implement", "enter"],
      ["retried", "t-bbbbbb", "implement", null],
      ["check-failed", "t-cccccc", "implement", "tests"],
      ["permission-denied", "t-cccccc", "implement", "tool WebFetch, no path"],
      [
        "edge-rejected",
        "t-cccccc",
        "review",
        "… must be a whole number from # to #, got #",
      ],
      ["gate-rejected", "t-cccccc", "implement", "… must be true or false"],
      ["error", "t-cccccc", "implement", "turn"],
      ["cancelled", "t-cccccc", "implement", null],
      // validated, opted-in scorer only; the unvalidated one, the other scorer and the pass are left out
      ["judge-failed", "t-cccccc", "implement", "quality"],
    ]);
    const kickback = signals.find((s) => s.kind === "kickback");
    expect(kickback).toMatchObject({
      eventId: "e-kickback01",
      related: ["e-answer0001"],
      excerpt: 'answer "reject": the tests are thin',
    });
    expect(signals.find((s) => s.kind === "retried")?.excerpt).toContain(
      "try again with a smaller change",
    );
    expect(signals.find((s) => s.kind === "cancelled")?.excerpt).toBe(
      "not needed any more",
    );
    expect(signals.find((s) => s.kind === "judge-failed")).toMatchObject({
      worker: "implementer",
      excerpt: 'label "bad": no tests',
    });
    expect(
      signals.find((s) => s.kind === "judge-failed")?.unvalidated,
    ).toBeUndefined();
    expect(
      signals.filter((s) => s.kind === "check-failed").map((s) => s.excerpt),
    ).toEqual([
      "`npm test` exit 1\nFAIL",
      "`npm test` exit 2\nFAIL",
      "`npm test` timed out\nslow",
    ]);
  });

  it("an unvalidated score is left out, and included with a label on request", () => {
    const without = extractSignals(fixtureLog(), OPTS).filter(
      (s) => s.kind === "judge-failed",
    );
    expect(without).toHaveLength(1);
    const withIt = extractSignals(fixtureLog(), {
      ...OPTS,
      includeUnvalidated: true,
    }).filter((s) => s.kind === "judge-failed");
    expect(withIt.map((s) => s.unvalidated ?? false)).toEqual([false, true]);
    const report = buildReport(
      extractSignals(fixtureLog(), { ...OPTS, includeUnvalidated: true }),
      { settings: { minSignals: 1, minTasks: 1 } },
    );
    const judges = report.patterns.filter((p) => p.key.kind === "judge-failed");
    // Validated and unvalidated verdicts never share a pattern; the unvalidated one says so.
    expect(judges.map((p) => p.label).sort()).toEqual([
      "judge failed the run: quality (stage implement, worker implementer)",
      "judge failed the run: quality (stage implement, worker implementer) [unvalidated judge]",
    ]);
    // A scorer without x-improve never counts.
    expect(
      extractSignals(fixtureLog(), {
        improveScorers: new Set(),
        includeUnvalidated: true,
      }).some((s) => s.kind === "judge-failed"),
    ).toBe(false);
  });

  it("normalises reasons and commands for grouping", () => {
    expect(reasonClass("check tests failed: `npm test` exited with 12")).toBe(
      "check tests failed: … exited with #",
    );
    expect(reasonClass("Stage gave up after 3 attempts\nmore text")).toBe(
      "stage gave up after # attempts",
    );
    expect(commandClass("git push origin main")).toBe("git push");
    expect(commandClass("FOO=1 /usr/bin/rm -rf /tmp/x")).toBe("rm");
    expect(commandClass("  ")).toBe("(empty command)");
  });
});

describe("the report", () => {
  const signals = () => extractSignals(fixtureLog(), OPTS);

  it("groups by kind, stage, worker and detail, with stable ids, counts and task ids; the threshold makes candidates", () => {
    const report = buildReport(signals(), {
      settings: { minSignals: 3, minTasks: 2 },
    });
    expect(report.signals).toBe(17);
    const candidates = report.patterns.filter((p) => p.candidate);
    expect(
      candidates.map((p) => [p.label, p.count, p.taskCount, p.taskIds, p.why]),
    ).toEqual([
      // `git push` twice and WebFetch once in implement: 3 denials from 3 tasks together.
      [
        "permission denied, every kind together (stage implement) [roll-up of 2 patterns]",
        3,
        3,
        ["t-aaaaaa", "t-bbbbbb", "t-cccccc"],
        "rollup",
      ],
      [
        "check failed: tests (stage implement, worker implementer)",
        3,
        3,
        ["t-aaaaaa", "t-bbbbbb", "t-cccccc"],
        "threshold",
      ],
    ]);
    const tests = candidates[1];
    expect(tests?.id).toBe(
      patternId({
        kind: "check-failed",
        stage: "implement",
        worker: "implementer",
        detail: "tests",
      }),
    );
    expect(tests?.id).toMatch(/^p-[0-9a-f]{8}$/);
    expect(tests?.eventIds).toHaveLength(3);
    // 2 denials of `git push` from 2 tasks: under the threshold of 3 signals.
    const push = report.patterns.find((p) => p.key.detail === "git push");
    expect([push?.count, push?.taskCount, push?.candidate]).toEqual([
      2,
      2,
      false,
    ]);
    // The id does not depend on the log: same key, same id.
    expect(
      buildReport(signals(), {
        settings: { minSignals: 3, minTasks: 2 },
      }).patterns.map((p) => p.id),
    ).toEqual(report.patterns.map((p) => p.id));
    // Thresholds are settings: 2 signals from 2 tasks makes `git push` a candidate; 3 tasks needed leaves only `tests`.
    const plain = (r: ReturnType<typeof buildReport>) =>
      r.patterns
        .filter((p) => p.candidate && !p.rollup)
        .map((p) => p.key.detail);
    expect(
      plain(
        buildReport(signals(), { settings: { minSignals: 2, minTasks: 2 } }),
      ),
    ).toEqual(["tests", "git push"]);
    expect(
      plain(
        buildReport(signals(), { settings: { minSignals: 2, minTasks: 3 } }),
      ),
    ).toEqual(["tests"]);
    // Many signals from one task are not a candidate.
    const one = Array.from({ length: 5 }, (_, i) => ({
      ...(signals()[0] as Signal),
      eventId: `e-${i}`,
    }));
    expect(
      buildReport(one, { settings: { minSignals: 3, minTasks: 2 } }).patterns[0]
        ?.candidate,
    ).toBe(false);
  });

  it("--task makes every pattern of one task a candidate, without the threshold", () => {
    const report = buildReport(signals(), {
      settings: { minSignals: 3, minTasks: 2 },
      task: "t-bbbbbb",
    });
    expect(report.excluded.otherTasks).toBe(11);
    expect(
      report.patterns.every(
        (p) =>
          p.candidate && p.why === "task" && p.taskIds.join() === "t-bbbbbb",
      ),
    ).toBe(true);
    expect(report.patterns.map((p) => p.key.kind).sort()).toEqual([
      "check-failed",
      "output-rejected",
      "permission-denied",
      "retried",
      "task-failed",
      "visit-limit",
    ]);
    // A --task pattern has its own id: it is about one task.
    const global = buildReport(signals(), {
      settings: { minSignals: 3, minTasks: 2 },
    }).patterns.find((p) => p.key.detail === "tests");
    expect(report.patterns.find((p) => p.key.detail === "tests")?.id).not.toBe(
      global?.id,
    );
  });

  it("--since leaves out older signals", () => {
    const since = parseSince("2026-12-03", 0) as number;
    const report = buildReport(signals(), {
      settings: { minSignals: 2, minTasks: 2 },
      since,
    });
    expect(report.excluded.beforeSince).toBe(4);
    expect(report.signals).toBe(13);
    expect(report.since).toBe("2026-12-03T00:00:00.000Z");
    const tests = report.patterns.find((p) => p.key.detail === "tests");
    expect([tests?.count, tests?.taskIds]).toEqual([
      2,
      ["t-bbbbbb", "t-cccccc"],
    ]);
    expect(parseSince("7d", Date.parse("2026-12-10T00:00:00Z"))).toBe(
      Date.parse("2026-12-03T00:00:00Z"),
    );
    expect(parseSince("90m", 6_000_000)).toBe(600_000);
    expect(parseSince("yesterday", 0)).toBeUndefined();
  });

  it("signals used by a merged or dismissed proposal are not counted again", () => {
    const log = signals();
    const first = buildReport(log, {
      settings: { minSignals: 3, minTasks: 2 },
    });
    const used = new Set(
      first.patterns.find((p) => p.key.detail === "tests")?.eventIds,
    );
    const again = buildReport(log, {
      settings: { minSignals: 3, minTasks: 2 },
      used,
    });
    expect(again.excluded.used).toBe(3);
    expect(again.patterns.some((p) => p.key.detail === "tests")).toBe(false);
    expect(again.patterns.filter((p) => p.candidate).map((p) => p.why)).toEqual(
      ["rollup"],
    );
  });
});
