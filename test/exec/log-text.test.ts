/**
 * The text log (`ofs log`) on events the end-to-end traces do not produce: people's
 * interventions, runner and error events, scorers and benchmarks, proof bookkeeping, and fields
 * that are absent or null. Each line says what happened; nothing renders as `undefined`.
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  newEvent,
  type NewEvent,
  type PayloadMap,
  type TextRef,
} from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import {
  normalizeEvents,
  renderLogJsonl,
  renderLogText,
  renderTrace,
} from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import {
  costTotalsText,
  sumTurnCosts,
  turnCostText,
} from "../../src/exec/turn-cost.js";

const root = realpathSync.native(mkdtempSync(join(tmpdir(), "ofs-log-text-")));
const store = Store.open(
  { name: "log-factory", root: join(root, "factory") },
  { env: { OFS_HOME: join(root, "home") } },
);
afterAll(() => {
  store.close();
  rmSync(root, { recursive: true, force: true });
});

let n = 0;
/** Appends the events to a new task's log and renders them as text, deterministic or not. */
function render(events: NewEvent[], deterministic = true): string[] {
  n += 1;
  const taskId = `t-log${String(n).padStart(3, "0")}`;
  const stored = store.append(taskId, events, {
    runId: rootRunId(taskId),
    stage: "build",
    worker: "builder",
  });
  return renderLogText(stored, { deterministic }).trimEnd().split("\n");
}

const ref = (text?: string): TextRef =>
  text === undefined
    ? { sha256: "0".repeat(64), size: 0 }
    : { sha256: "0".repeat(64), size: text.length, text };
const done = { stack: [], phase: { kind: "done" as const } };

describe("people's interventions and the runtime's own events", () => {
  it("renders cancels, retries, overrides, runners and errors", () => {
    expect(
      render(
        [
          newEvent("task.created", {
            request: "Add a  greeting",
            position: done,
          }),
          newEvent("task.cancelled", {
            reason: "not needed",
            by: "dana",
            channel: "ui",
          }),
          newEvent("task.retried", {
            by: "dana",
            channel: "cli",
            previousFailure: "x",
            position: done,
          }),
          newEvent("task.override", {
            by: "dana",
            channel: "cli",
            text: "skip it",
            change: null,
          }),
          newEvent("runner.started", {
            runner: "r1",
            takeover: { previousRunner: "r0" },
          }),
          newEvent("slot.waited", { waitedMs: 221_040 }),
          newEvent("runner.handover", {
            from: { pid: 11, version: "1.0.0" },
            to: { pid: 12, version: "2.0.0" },
            steps: 1,
          }),
          newEvent("runner.handover", {
            from: { pid: 12, version: "2.0.0" },
            to: { pid: 11, version: "1.0.0" },
            steps: 0,
            died: true,
          }),
          newEvent("runner.stopped", { runner: "r1", status: "completed" }),
          newEvent("error", { during: "turn", message: "boom" }),
          newEvent("work.stopped", { during: "turn", reason: "cancelled" }),
          newEvent("work.stopped", { during: "turn", reason: "quit" }),
        ],
        false,
      ).map((l) => l.replace(/^\S+ #\d+ /, "")),
    ).toEqual([
      'task created: "Add a greeting"',
      'task cancelled by dana via ui: "not needed"',
      "task retried by dana via cli",
      'task overridden by dana via cli: "skip it"',
      "runner started (took over a stale lease)",
      "waited 221.0s for a run slot",
      "runner 12 (version 2.0.0) took over from runner 11 (version 1.0.0)",
      "runner 12 (version 2.0.0) died, and runner 11 (version 1.0.0), from which it had taken over, starts steps again",
      "runner stopped (completed)",
      "error during turn: boom",
      "turn stopped: the task was cancelled",
      "turn stopped: the runner was told to quit",
    ]);
  });

  it("leaves the runtime's bookkeeping out of a deterministic trace", () => {
    expect(
      render([
        newEvent("task.created", { request: "x", position: done }),
        newEvent("runner.started", { runner: "r1" }),
        newEvent("slot.waited", { waitedMs: 1 }),
        newEvent("error", { during: "turn", message: "boom" }),
        newEvent("task.completed", { result: null }),
      ]),
    ).toEqual(['task created: "x"', "task completed"]);
  });
});

describe("turns, checks and gates with fields absent", () => {
  it("names what is missing instead of printing undefined", () => {
    const lines = render(
      [
        newEvent("session.resumed", {
          sessionKey: "t-x:builder",
          sessionId: null,
        }),
        newEvent(
          "turn.started",
          { kind: "edge", sessionKey: "k", attempt: 1 },
          { adapter: "claude-code" },
        ),
        newEvent("turn.completed", {
          kind: "gate",
          sessionKey: "k",
          attempt: 2,
          prompt: ref(),
          reply: ref(),
          toolCalls: 0,
        }),
        newEvent("turn.completed", {
          kind: "edge",
          sessionKey: "k",
          attempt: 1,
          afterGate: "ship",
          prompt: ref(),
          reply: ref("```ofs-result\n{}\n```"),
          toolCalls: 0,
        }),
        newEvent("permission.decided", {
          tool: "WebFetch",
          toolKind: "fetch",
          decision: "denied",
        }),
        newEvent("check.ran", {
          visit: 1,
          attempt: 1,
          name: "slow",
          command: "x",
          passed: false,
          exitCode: null,
          timedOut: true,
          durationMs: 1,
          output: ref(),
        }),
        newEvent("check.ran", {
          visit: 1,
          attempt: 1,
          name: "odd",
          command: "x",
          passed: false,
          exitCode: null,
          timedOut: false,
          durationMs: 1,
          output: ref(),
        }),
        newEvent("gate.evaluated", { gate: "a", open: false, how: "openIf" }),
        newEvent("gate.evaluated", { gate: "b", open: true, how: "model" }),
        newEvent("gate.opened", {
          gateId: "g-1",
          gate: "c",
          mode: "completion",
          prompt: "p",
          expectedOutputs: "o",
          presented: "",
        }),
        newEvent("gate.answer_rejected", {
          gateId: "g-1",
          gate: "c",
          by: "dana",
          channel: "cli",
          reason: "no answer",
        }),
        newEvent("gate.answered", {
          gateId: "g-1",
          gate: "c",
          text: "fine",
          by: "dana",
          channel: "cli",
        }),
      ],
      false,
    ).map((l) => l.replace(/^\S+ #\d+ /, ""));
    expect(lines).toEqual([
      "session t-x:builder resumed",
      "turn edge started by builder, attempt 1 (claude-code/?)",
      // A turn with no usage at all reported no cost either; it is never shown as $0.00. One with
      // no reasoning level reported none, and none is guessed.
      'turn gate ? by builder, attempt 2: "" · effort not reported · cost not reported',
      'turn edge by builder, attempt 1 after gate ship: "{}" · effort not reported · cost not reported',
      "permission denied: fetch WebFetch",
      "check slow: timed out",
      "check odd: failed (exit none)",
      "gate a stays closed (openIf exit none)",
      "gate b opens (decided by builder)",
      "gate c opened (completion)",
      "gate c answer refused (empty) from dana via cli: no answer",
      'gate c answered by dana via cli: text "fine"',
    ]);
    expect(lines.join("\n")).not.toContain("undefined");
  });
});

describe("scorers, benchmarks and proof", () => {
  it("renders each measure and proof event", () => {
    const target = { kind: "task" as const };
    expect(
      render([
        newEvent("score.rejected", {
          scorer: "Quality",
          slug: "q",
          target,
          attempt: 1,
          reason: "bad label",
        }),
        newEvent("score.recorded", {
          scorer: "Quality",
          slug: "q",
          target: { kind: "worker", name: "builder" },
          label: "good",
          score: 1,
          passingScore: 0.5,
          passed: true,
          reason: "r",
          validated: false,
          rubricDigest: "d",
          attempts: 1,
        }),
        newEvent("score.failed", {
          scorer: "Quality",
          slug: "q",
          target,
          attempts: 2,
          reason: "no label",
        }),
        newEvent("bench.setup.ran", {
          copy: "agent",
          step: "install",
          command: "x",
          result: "success",
          exitCode: 0,
          timedOut: false,
          durationMs: 1,
          output: ref(),
        }),
        newEvent("bench.check.ran", {
          name: "file",
          command: "x",
          passed: true,
          exitCode: 0,
          timedOut: false,
          durationMs: 1,
          output: ref(),
        }),
        newEvent("bench.check.ran", {
          name: "slow",
          command: "x",
          passed: false,
          exitCode: null,
          timedOut: true,
          durationMs: 1,
          output: ref(),
        }),
        newEvent("bench.check.ran", {
          name: "odd",
          command: "x",
          passed: false,
          exitCode: null,
          timedOut: false,
          durationMs: 1,
          output: ref(),
        }),
        newEvent("bench.trial.ended", {
          runId: "b",
          suite: "core",
          configuration: "base",
          task: "write",
          trial: 1,
          outcome: "failed",
          reason: "check failed",
        }),
        newEvent("bench.trial.ended", {
          runId: "b",
          suite: "core",
          configuration: "base",
          task: "write",
          trial: 2,
          outcome: "passed",
        }),
        newEvent("proof.agent_evidence.ignored", {
          visit: 1,
          attempt: 1,
          keys: ["outputs.evidence"],
          digest: "d",
        }),
        newEvent("proof.evidence.collected", {
          visit: 1,
          attempt: 1,
          planDigest: "d",
          criterion: "c1",
          text: "t",
          type: null,
          status: "needs_human",
          reason: "r",
          repository: null,
          baseCommit: null,
          headCommit: null,
          runs: [],
          files: [],
        }),
        newEvent("proof.tamper.flagged", {
          visit: 1,
          attempt: 1,
          criterion: "c1",
          repository: "a/b",
          file: "t.test.js",
          change: "deleted",
          baseCommit: "b",
          headCommit: "h",
        }),
      ]),
    ).toEqual([
      "score Quality on task: judge answer rejected (attempt 1): bad label",
      "score Quality on worker builder: good (1, pass, unvalidated)",
      "score Quality on task failed: no label",
      "benchmark setup step install (agent copy): success",
      "benchmark check file: passed",
      "benchmark check slow: timed out",
      "benchmark check odd: failed (exit none)",
      "benchmark trial base/write#1: failed (check failed)",
      "benchmark trial base/write#2: passed",
      "evidence from the agent ignored: outputs.evidence",
      "proof c1: needs human",
      "tamper flag: c1 test file t.test.js deleted",
    ]);
  });
});

describe("the other renderings", () => {
  it("an empty log is empty in every form", () => {
    expect(renderLogText([])).toBe("");
    expect(renderTrace([])).toBe("");
    expect(renderLogJsonl([])).toBe("");
  });

  it("normalising a log replaces runner names and a takeover's previous runner", () => {
    const taskId = "t-lognorm";
    const stored = store.append(
      taskId,
      [
        newEvent("runner.started", {
          runner: "r-9",
          takeover: { previousRunner: "r-8" },
        }),
        newEvent("runner.stopped", { runner: "r-9", status: "failed" }),
      ],
      { runId: rootRunId(taskId) },
    );
    expect(normalizeEvents(stored)).toMatchObject([
      {
        n: 1,
        type: "runner.started",
        payload: { runner: "R", takeover: { previousRunner: "R" } },
      },
      {
        n: 2,
        type: "runner.stopped",
        payload: { runner: "R", status: "failed" },
      },
    ]);
  });
});

describe("how an edge was chosen", () => {
  /** One `edge.chosen` the runtime followed itself, rendered as its log line. */
  function edge(
    condition: PayloadMap["edge.chosen"]["condition"],
    reason?: string,
  ): string {
    const payload: PayloadMap["edge.chosen"] = {
      scope: "root",
      from: "ship",
      to: "implement",
      how: "output",
      choice: 1,
      options: [{ to: "implement", when: "Rework." }, { to: "end" }],
      kickback: false,
    };
    if (condition !== undefined) payload.condition = condition;
    if (reason !== undefined) payload.reason = reason;
    return render([newEvent("edge.chosen", payload)])[0] ?? "";
  }

  it("names the gate and the answer for a condition on a gate", () => {
    expect(edge({ gate: "ship", of: "ship", value: "rework" })).toBe(
      'edge ship -> implement (by gate ship = "rework")',
    );
  });

  it("names the stage and the key for a condition on an output", () => {
    expect(edge({ output: "verdict", of: "review", value: "approved" })).toBe(
      'edge ship -> implement (by output review.verdict = "approved")',
    );
  });

  it("says that none held for the edge that carries no condition", () => {
    expect(edge(undefined, "no condition held; this edge carries none")).toBe(
      "edge ship -> implement (by condition: none held)",
    );
  });
});

describe("what a turn cost, in words", () => {
  it("names a reported cost, an estimate and a gap, and never a zero for a gap", () => {
    expect(turnCostText({ costUsd: 0.0124 })).toBe("$0.0124");
    // An estimate always carries the `~` and the word: it is not a figure an adapter reported.
    expect(turnCostText({ estimatedCostUsd: 0.00031 })).toBe(
      "~$0.0003 estimated",
    );
    // A reported cost wins, so an estimate can never be read as one.
    expect(turnCostText({ costUsd: 0.5, estimatedCostUsd: 9 })).toBe("$0.5000");
    expect(turnCostText({ inputTokens: 10 })).toBe("cost not reported");
    expect(turnCostText(undefined)).toBe("cost not reported");
  });

  it("sums the reported and the estimated apart, and counts only real gaps", () => {
    const totals = sumTurnCosts([
      { costUsd: 0.25 },
      { estimatedCostUsd: 0.002, inputTokens: 1000 },
      { estimatedCostUsd: 0.008 },
      { inputTokens: 5 },
      undefined,
    ]);
    expect(totals).toEqual({
      turns: 5,
      reportedUsd: 0.25,
      estimatedUsd: 0.01,
      reported: 1,
      estimated: 2,
      notReported: 2,
    });
    expect(costTotalsText(totals)).toBe(
      "$0.2500 reported; ~$0.0100 estimated over 2 turns; 2 turns reported no cost",
    );
  });

  it("says “not reported” for turns that reported nothing at all", () => {
    const totals = sumTurnCosts([undefined, { inputTokens: 5 }]);
    expect(totals.reportedUsd).toBeUndefined();
    expect(totals.estimatedUsd).toBeUndefined();
    expect(costTotalsText(totals)).toBe("not reported (2 turns)");
    expect(costTotalsText(sumTurnCosts([]))).toBe("not reported (0 turns)");
  });
});
