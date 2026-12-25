/**
 * The evidence a scorer's judge reads: what belongs to a worker, a stage (with the stages inside a
 * nested scope) or the whole task; judge turns are never evidence; a transcript whose blob is gone
 * falls back to its excerpt; checks, benchmark checks and gate answers say what happened.
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  newEvent,
  type PayloadMap,
  type TextRef,
} from "../../src/exec/events.js";
import { rootRunId } from "../../src/exec/ids.js";
import { Store } from "../../src/exec/store.js";
import { buildEvidence, targetApplies } from "../../src/measure/evidence.js";
import { makeFactory } from "../exec/helpers.js";
import { present } from "../runtime/helpers.js";

const root = realpathSync.native(mkdtempSync(join(tmpdir(), "ofs-evidence-")));
const store = Store.open(
  { name: "evidence-factory", root: join(root, "factory") },
  { env: { OFS_HOME: join(root, "home") } },
);
afterAll(() => {
  store.close();
  rmSync(root, { recursive: true, force: true });
});

/** root: plan -> build (a scope: code -> test) -> end. */
const factory = makeFactory({
  name: "evidence-factory",
  root: join(root, "factory"),
  workers: { foreman: { role: "foreman" }, coder: {}, tester: {} },
  blueprint: {
    worker: "foreman",
    start: "plan",
    stages: {
      plan: { worker: "foreman", to: "build" },
      build: {
        worker: "coder",
        to: "end",
        scope: {
          start: "code",
          stages: {
            code: { worker: "coder", to: "test" },
            test: { worker: "tester", to: "end" },
          },
        },
      },
    },
  },
});

const zero = "0".repeat(64);
/** A transcript whose blob file is missing: only its excerpt is left. */
const lostBlob: TextRef = {
  sha256: zero,
  size: 9000,
  blob: `blobs/${zero}`,
  excerpt: { head: "HEAD-OF-REPLY", tail: "TAIL-OF-REPLY" },
};
const inline = (text: string): TextRef => ({
  sha256: zero,
  size: text.length,
  text,
});
const turn = (
  kind: "stage" | "gate" | "judge" | "title",
  reply: TextRef,
  gate?: string,
) => {
  const payload: PayloadMap["turn.completed"] = {
    kind,
    sessionKey: "k",
    attempt: 1,
    prompt: { sha256: zero, size: 0 },
    reply,
    toolCalls: 0,
  };
  if (gate !== undefined) payload.gate = gate;
  return newEvent("turn.completed", payload);
};

const taskId = "t-evid01";
const done = { stack: [], phase: { kind: "done" as const } };
store.append(
  taskId,
  [newEvent("task.created", { request: "Build it.", position: done })],
  {
    runId: rootRunId(taskId),
  },
);
const at = (stage: string, worker: string) => ({
  runId: rootRunId(taskId),
  stage,
  worker,
});
store.append(
  taskId,
  [
    newEvent("stage.started", {
      visit: 1,
      kind: "leaf",
      mode: "inline",
      headCommit: null,
      baseCommit: null,
    }),
    turn("stage", lostBlob),
  ],
  at("code", "coder"),
);
store.append(
  taskId,
  [
    turn("gate", inline("open it"), "ship"),
    turn("judge", inline("JUDGE-REPLY")),
    turn("title", inline("TITLE-REPLY")),
    newEvent("check.ran", {
      visit: 1,
      attempt: 1,
      name: "unit",
      command: "npm test",
      passed: false,
      exitCode: null,
      timedOut: true,
      durationMs: 1,
      output: inline("slow"),
    }),
    // An earlier pass counted again: nothing ran, so a judge is not told of a run.
    newEvent("check.ran", {
      visit: 1,
      attempt: 2,
      name: "counted-again",
      command: "npm test",
      passed: true,
      exitCode: 0,
      timedOut: false,
      durationMs: 0,
      output: inline(""),
      passedBefore: "e-earlier",
    }),
    newEvent("bench.check.ran", {
      name: "file",
      command: "test -f x",
      passed: false,
      exitCode: null,
      timedOut: false,
      durationMs: 1,
      output: inline(""),
    }),
    newEvent("bench.check.ran", {
      name: "other",
      command: "true",
      passed: true,
      exitCode: 0,
      timedOut: false,
      durationMs: 1,
      output: inline(""),
    }),
    newEvent("output.rejected", {
      visit: 1,
      attempt: 1,
      reason: "missing summary",
    }),
    newEvent("gate.opened", {
      gateId: "g-1",
      gate: "ship",
      mode: "completion",
      prompt: "Ship it?",
      expectedOutputs: "yes or no",
      presented: "",
    }),
    newEvent("gate.answered", {
      gateId: "g-1",
      gate: "ship",
      choice: "yes",
      text: "looks fine",
      by: "dana",
      channel: "cli",
    }),
  ],
  at("test", "tester"),
);
store.append(
  taskId,
  [
    newEvent("task.failed", { reason: "check failed", step: "test" }),
    newEvent("step.committed", {
      step: "task.failed",
      status: "failed",
      position: done,
    }),
  ],
  { runId: rootRunId(taskId) },
);
const task = present(store.getTask(taskId), "the task");

describe("what belongs to a target", () => {
  it("a stage target covers the stages inside a nested scope; an unknown stage covers only its name", () => {
    expect(
      targetApplies(factory, store.events(taskId), {
        kind: "stage",
        name: "build",
      }),
    ).toBe(true);
    expect(
      targetApplies(factory, store.events(taskId), {
        kind: "stage",
        name: "nowhere",
      }),
    ).toBe(false);
    const { blueprint: _blueprint, ...noBlueprint } = factory;
    expect(
      targetApplies(noBlueprint, store.events(taskId), {
        kind: "stage",
        name: "code",
      }),
    ).toBe(true);
  });

  it("a worker target with no turn of that worker has nothing to judge", () => {
    const evidence = buildEvidence({
      factory,
      store,
      task,
      target: { kind: "worker", name: "foreman" },
    });
    expect(evidence).toContain(
      "You are judging worker `foreman` of task t-evid01.",
    );
    expect(evidence).toContain(
      "(There are no words of an agent to give for this target.)",
    );
    // How the task ended is a verdict on the work, and not for a judge.
    expect(evidence).not.toContain("failed");
  });
});

describe("the evidence of a stage", () => {
  const evidence = buildEvidence({
    factory,
    store,
    task,
    target: { kind: "stage", name: "build" },
  });

  it("holds the stage turns of the stages inside the scope, never a judge's or a gate decision's", () => {
    expect(evidence).toContain(
      "### Turn 1: stage `code` by worker `coder` (attempt 1)",
    );
    expect(evidence).not.toContain("JUDGE-REPLY");
    expect(evidence).not.toContain("open it");
  });

  it("falls back to the excerpt of a transcript whose blob is gone", () => {
    expect(evidence).toContain("HEAD-OF-REPLY\n[...]\nTAIL-OF-REPLY");
  });

  it("says how each check, benchmark check and rejected result went, and nothing of a gate", () => {
    expect(evidence).toContain(
      "### Check `unit` of stage `test`: failed (exit none, timed out)",
    );
    expect(evidence).toContain(
      "### Benchmark check `file`: failed (exit none)",
    );
    expect(evidence).toContain("### Benchmark check `other`: passed");
    expect(evidence).not.toContain("counted-again");
    expect(evidence).toContain(
      "- Result of stage `test` rejected (attempt 1): missing summary",
    );
    expect(evidence).not.toMatch(/\bgate\b|Ship it|dana|looks fine/i);
  });
});

describe("the evidence of the whole task", () => {
  it("holds the turns of the stages, and no gate decision's, judge's or title's", () => {
    const evidence = buildEvidence({
      factory,
      store,
      task,
      target: { kind: "task" },
    });
    expect(evidence).toContain(
      "You are judging the whole task of task t-evid01.",
    );
    expect(evidence).toContain("### Turn 1: stage `code` by worker `coder`");
    expect(evidence).not.toContain("### Turn 2");
    expect(evidence).not.toContain("open it");
    expect(evidence).not.toContain("TITLE-REPLY");
    expect(evidence).not.toContain("JUDGE-REPLY");
  });
});
