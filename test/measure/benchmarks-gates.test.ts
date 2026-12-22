import { describe, expect, it } from "vitest";
import { Store } from "../../src/exec/store.js";
import { openBenchStore, runBenchmark } from "../../src/measure/index.js";
import { useTempHome } from "../exec/helpers.js";
import { gateSuites, trial } from "./bench-run.js";
import { defined, loadBenchFactory, useFixtureRepo } from "./helpers.js";

describe("benchmarks with gates and stage targets", () => {
  useTempHome();
  const repo = useFixtureRepo();

  it("answers gates from the task script, stops at an unscripted gate, and runs stage and whole-task targets", async () => {
    const factory = await loadBenchFactory();
    const options = gateSuites(factory, repo);

    const whole = await runBenchmark(options("whole"));
    const scripted = trial(whole.report, "default", "scripted");
    expect(whole.report.configurations).toEqual([
      { name: "default", overrides: [], selected: true },
    ]);
    expect(scripted).toMatchObject({
      outcome: "pass",
      runStatus: "completed",
      gateAnswers: [{ stage: "plan", gate: "approve", answer: "yes" }],
    });
    expect(scripted.judge).toMatchObject({ label: "fail", passed: false });
    const bench = openBenchStore(factory);
    const answered = bench
      .events(defined(scripted.taskId))
      .filter((e) => e.type === "gate.answered");
    expect(answered.map((e) => e.payload)).toEqual([
      {
        gateId: expect.any(String),
        gate: "approve",
        choice: "yes",
        by: "benchmark-script",
        channel: "benchmark",
        actor: { kind: "runtime", name: "runtime", via: "runtime" },
      },
    ]);
    const turned = bench
      .events(defined(scripted.taskId))
      .filter((e) => e.type === "turn.completed")
      .map((e) => e.stage ?? "judge");
    expect(turned).toEqual(["plan", "implement", "review", "judge"]);

    const unscripted = trial(whole.report, "default", "unscripted");
    expect(unscripted).toMatchObject({
      outcome: "needs_human",
      runStatus: "cancelled",
      openGate: { stage: "plan", gate: "approve" },
      reason: "gate plan/approve opened and the task has no scripted answer",
      checks: [],
    });
    expect(unscripted.judge.notRun).toBe("the run ended as needs_human");
    expect(whole.report.summary[0]).toMatchObject({
      pass: 1,
      needsHuman: 1,
      codePassRate: 1,
    });

    const stage = await runBenchmark(options("one-stage"));
    const only = trial(stage.report, "default", "only");
    expect(only).toMatchObject({
      outcome: "pass",
      runStatus: "completed",
      turns: 1,
    });
    const task = bench.getTask(defined(only.taskId));
    expect(task?.entryStage).toBe("implement");
    expect(task?.result).toEqual({
      stages: { implement: { summary: "fixed fix-median" } },
      endedAt: "implement",
    });
    expect(
      bench.events(defined(only.taskId)).some((e) => e.stage === "review"),
    ).toBe(false);

    // Still nothing in the factory's own store.
    const main = Store.open(factory);
    expect(main.listTasks()).toEqual([]);
    expect(main.listGates()).toEqual([]);
    main.close();
    bench.close();
  });
});
