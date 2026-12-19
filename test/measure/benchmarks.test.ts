import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  FakeAgent,
  reply,
  type FakeScript,
} from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import type { EffectiveFactory, TurnRequest } from "../../src/model/types.js";
import {
  FAST_TURN_MS,
  openBenchStore,
  runBenchmark,
  type BenchReport,
  type RunBenchmarkOptions,
  type TrialRecord,
} from "../../src/measure/index.js";
import { useTempHome } from "../exec/helpers.js";
import {
  addSuite,
  claim,
  FIXTURE_KEY,
  loadBenchFactory,
  readJson,
  taskMemory,
  useFixtureRepo,
  worktrees,
} from "./helpers.js";

const SONNET = "sonnet";

/**
 * The implementer fixes the code only when it runs on the `sonnet` configuration's model; on the
 * other it claims success without changing anything. The judge always says `pass`.
 */
const agentScript: FakeScript = (turn: TurnRequest) => {
  if (turn.kind === "judge")
    return {
      result: { label: "pass", reason: "the agent says the tests pass" },
      usage: { inputTokens: 50, costUsd: 0.5 },
    };
  if (turn.kind === "stage")
    return claim(turn, turn.worker.harness.model === SONNET);
  throw new Error(`unexpected ${turn.kind} turn`);
};

/** The implementer fixes the code, every other stage says it is done, and the judge says `fail`. */
const stageScript: FakeScript = (turn) => {
  if (turn.kind === "judge")
    return { result: { label: "fail", reason: "scripted" } };
  if (turn.meta.stage === "implement") return claim(turn, true);
  return reply.done({ note: `${turn.meta.stage ?? ""} done` });
};

/** A clock that advances one step (a second by default) per reading; a trial's run is one step. */
function ticking(stepMs = 1000): () => number {
  let t = Date.UTC(2026, 0, 1);
  return () => (t += stepMs);
}

function trial(
  report: BenchReport,
  configuration: string,
  task: string,
): TrialRecord {
  const found = report.trials.find(
    (t) => t.configuration === configuration && t.task === task,
  );
  if (!found) throw new Error(`no trial ${configuration}/${task}`);
  return found;
}

describe("benchmarks on the fixture repository", () => {
  const home = useTempHome();
  const repo = useFixtureRepo();

  async function run(
    factory: EffectiveFactory,
    extra: Partial<RunBenchmarkOptions> = {},
  ): Promise<{
    report: BenchReport;
    bench: Store;
    files?: { json: string; markdown: string } | undefined;
    agents: FakeAgent[];
    judge: FakeAgent;
  }> {
    const bench = openBenchStore(factory);
    const agents: FakeAgent[] = [];
    const judge = new FakeAgent(agentScript);
    const result = await runBenchmark({
      factory,
      suite: "fixture",
      store: bench,
      driverFor: () => {
        const agent = new FakeAgent(agentScript, { sessions: bench.sessions });
        agents.push(agent);
        return agent;
      },
      judgeDriver: judge,
      checkouts: { [FIXTURE_KEY]: repo.dir },
      now: ticking(),
      ...extra,
    });
    return { report: result.report, bench, files: result.files, agents, judge };
  }

  it("compares two configurations; outcomes come from the checks, not from the agent or the judge", async () => {
    const factory = await loadBenchFactory();
    const { report, bench, files, agents } = await run(factory);

    // Each configuration got its own driver, and the override reached the worker.
    expect(
      agents.map((a) => [
        ...new Set(a.calls.map((c) => c.worker.harness.model)),
      ]),
    ).toEqual([["claude-haiku-4-5"], [SONNET]]);
    expect(
      agents[0]?.calls.every((c) => c.worker.harness.type === "claude-code"),
    ).toBe(true);

    const [haiku, sonnet] = report.summary;
    expect(haiku).toMatchObject({
      configuration: "haiku",
      trials: 3,
      ran: 3,
      pass: 0,
      fail: 3,
      codePassRate: 0,
    });
    expect(sonnet).toMatchObject({
      configuration: "sonnet",
      trials: 3,
      ran: 3,
      pass: 3,
      fail: 0,
      codePassRate: 1,
    });
    // The judge was fooled by the claim on every trial: it is reported separately, unvalidated.
    expect(haiku?.judge).toEqual({
      passed: 3,
      judged: 3,
      rate: 1,
      validated: false,
    });
    // Agent usage only (the judge reported 0.5 USD per verdict, which must not be counted).
    expect(haiku?.tokens).toEqual({ input: 3000, output: 600, reported: 3 });
    expect(haiku?.cost.usd).toBeCloseTo(0.03, 10);
    expect(haiku?.meanDurationMs).toBeGreaterThan(0);

    const unfixed = trial(report, "haiku", "fix-median");
    expect(unfixed.outcome).toBe("fail");
    expect(unfixed.runStatus).toBe("completed");
    expect(unfixed.checks.map((c) => [c.name, c.passed, c.exitCode])).toEqual([
      ["tests", false, 1],
      ["hidden-cases", false, 1],
    ]);
    expect(unfixed.judge).toMatchObject({
      label: "pass",
      passed: true,
      validated: false,
      model: "claude-haiku-4-5",
    });
    expect(unfixed.repos).toEqual([
      {
        repo: FIXTURE_KEY,
        startCommit: repo.shas["fix-median"],
        finalCommit: repo.shas["fix-median"],
        changed: false,
      },
    ]);
    // Existing tests pass in the refactor task; the outcome check on the new export fails.
    expect(
      trial(report, "haiku", "extract-discount").checks.map((c) => c.passed),
    ).toEqual([true, false]);

    const fixed = trial(report, "sonnet", "add-word-count");
    expect(fixed).toMatchObject({
      outcome: "pass",
      ran: true,
      turns: 1,
      usage: { inputTokens: 1000, outputTokens: 200, costUsd: 0.01 },
    });
    expect(fixed.repos[0]?.changed).toBe(true);

    // The report files, and the markdown labels the judge as unvalidated.
    expect(files?.json).toBeDefined();
    expect(readJson<BenchReport>(files?.json as string).summary).toEqual(
      report.summary,
    );
    const md = readFileSync(files?.markdown as string, "utf8");
    expect(md).toContain(
      "| haiku | implementer: claude-haiku-4-5 | 0/3 (0%) | 3/3 (100%) unvalidated |",
    );
    expect(md).toContain(
      "| sonnet | implementer: sonnet | 3/3 (100%) | 3/3 (100%) unvalidated |",
    );
    expect(md).toContain(
      "| haiku | 1 | fail | tests: fail (exit 1), hidden-cases: fail (exit 1) | pass, unvalidated |",
    );
    expect(md).toContain(
      "Judge usage (not included in the figures above): 6 verdict(s), cost 3.0000 USD.",
    );
    expect(md).not.toMatch(/\/Users\/|\/home\//);
    expect(files?.json.startsWith(home.home)).toBe(true);

    // Trials live in the benchmark store only; the factory's task list and inbox stay empty.
    const main = Store.open(factory);
    expect(main.listTasks()).toEqual([]);
    expect(main.listGates()).toEqual([]);
    main.close();
    const trials = bench.listTasks();
    expect(trials).toHaveLength(6);
    for (const t of trials) {
      const events = bench.events(t.id);
      expect(rebuildTaskState(events)).toEqual(bench.taskState(t.id));
      expect(events.filter((e) => e.type === "bench.check.ran")).toHaveLength(
        2,
      );
      expect(
        events.some(
          (e) => e.type === "score.recorded" && e.payload.validated === false,
        ),
      ).toBe(true);
      expect(events[events.length - 1]?.type).toBe("bench.trial.ended");
    }
    bench.close();

    // Worktrees were removed from the checkout.
    expect(worktrees(repo.dir)).toHaveLength(1);
    expect(readdirSync(repo.dir)).toContain("tasks");
  });

  it("labels what did not run: filters, unmapped repositories and missing commits", async () => {
    const factory = await loadBenchFactory();
    addSuite(
      factory,
      "edges",
      {
        name: "Edges",
        worker: "implementer",
        configurations: [
          { name: "a" },
          { name: "b", workers: [{ worker: "implementer", model: SONNET }] },
        ],
      },
      {
        unmapped: {
          title: "Unmapped",
          prompt: "Work in tasks/fix-median/.",
          successCriteria: "x",
          startingRepoRefs: [`github.com:example/elsewhere@${"a".repeat(40)}`],
        },
        missing: {
          title: "Missing",
          prompt: "Work in tasks/fix-median/.",
          successCriteria: "x",
          startingRepoRefs: [`github.com:${FIXTURE_KEY}@${"f".repeat(40)}`],
        },
        empty: {
          title: "No repository, no checks",
          prompt: "Work in tasks/fix-median/.",
          successCriteria: "x",
        },
        skipped: { title: "Filtered", prompt: "x", successCriteria: "x" },
      },
    );
    const { report } = await run(factory, {
      suite: "edges",
      configurations: ["b"],
      tasks: ["unmapped", "missing", "empty"],
      trials: 2,
    });

    expect(
      report.trials
        .filter((t) => t.configuration === "a")
        .map((t) => [t.task, t.outcome, t.reason]),
    ).toEqual([
      ["unmapped", "not-run", "filtered: configuration not selected"],
      ["missing", "not-run", "filtered: configuration not selected"],
      ["empty", "not-run", "filtered: configuration not selected"],
      ["skipped", "not-run", "filtered: configuration not selected"],
    ]);
    const b = report.trials.filter((t) => t.configuration === "b");
    expect(b.map((t) => [t.task, t.trial, t.outcome, t.ran])).toEqual([
      ["unmapped", 1, "error", false],
      ["unmapped", 2, "error", false],
      ["missing", 1, "error", false],
      ["missing", 2, "error", false],
      ["empty", 1, "judge-only", true],
      ["empty", 2, "judge-only", true],
      ["skipped", 1, "not-run", false],
    ]);
    expect(b[0]?.reason).toBe(
      "repository example/elsewhere is not mapped to a local checkout",
    );
    expect(b[2]?.reason).toBe(
      `commit ${"f".repeat(40)} of ${FIXTURE_KEY} is not in its local checkout (fetch it first)`,
    );
    expect(b[4]?.repos).toEqual([]);
    expect(report.summary[1]).toMatchObject({
      trials: 7,
      ran: 2,
      pass: 0,
      fail: 0,
      judgeOnly: 2,
      error: 4,
      notRun: 1,
      codePassRate: null,
    });
    expect(report.summary[1]?.judge).toMatchObject({ passed: 2, judged: 2 });
    expect(report.summary[0]).toMatchObject({
      ran: 0,
      notRun: 4,
      meanDurationMs: null,
      codePassRate: null,
    });

    const md = readFileSync(
      `${openBenchStore(factory).paths.dir}/runs/${report.runId}/report.md`,
      "utf8",
    );
    expect(md).toContain(
      "| a | 1 | not run (filtered: configuration not selected) |",
    );
    expect(md).toContain(
      "error, not run (repository example/elsewhere is not mapped to a local checkout)",
    );
    expect(md).toContain(
      "This task has no code checks: its outcome is `judge-only`.",
    );
    expect(md).toMatch(
      /\| a \| factory as declared \| n\/a \| n\/a \| n\/a \| not reported \| not reported \| 4 not run \|/,
    );
  });

  describe("a configuration the provider refused", () => {
    /** What Codex returns when the account cannot use the model id: the provider's error as the reply. */
    const PROVIDER_ERROR = JSON.stringify({
      error: {
        code: "model_not_found",
        message: "The model `gpt-6.3-sol` does not exist.",
      },
    });

    it("is reported as not run with the reason, and not as failed attempts of the tasks", async () => {
      const factory = await loadBenchFactory();
      const { report, files } = await run(factory, {
        configurations: ["haiku"],
        driverFor: () =>
          new FakeAgent((turn) =>
            turn.kind === "judge"
              ? { result: { label: "pass", reason: "x" } }
              : { raw: PROVIDER_ERROR },
          ),
      });

      const haiku = report.summary[0];
      expect(haiku).toMatchObject({
        configuration: "haiku",
        trials: 3,
        ran: 0,
        pass: 0,
        fail: 0,
        error: 3,
        codePassRate: null,
      });
      expect(haiku?.notRunReason).toContain("model_not_found");
      expect(haiku?.judge).toEqual({
        passed: 0,
        judged: 0,
        rate: null,
        validated: false,
      });
      for (const t of report.trials.filter(
        (x) => x.configuration === "haiku",
      )) {
        expect(t).toMatchObject({
          outcome: "error",
          ran: false,
          runStatus: "failed",
          checks: [],
        });
        expect(t.reason).toContain(
          "the agent did no work and the adapter reported an error on every turn",
        );
        expect(t.reason).toContain("model_not_found");
        expect(t.judge).toEqual({
          validated: false,
          notRun: "the trial did not run",
        });
        expect(t.work).toMatchObject({
          toolCalls: 0,
          result: false,
          changed: false,
        });
        expect(t.work?.turns).toBeGreaterThan(1);
      }
      // The report says so in the table, and the JSON carries the same reason.
      const md = readFileSync(files?.markdown as string, "utf8");
      expect(md).toContain(
        "| haiku | implementer: claude-haiku-4-5 | not run |",
      );
      expect(md).toContain("Not run: `haiku` —");
      expect(md).toContain("Its rows below are not failures of the tasks.");
      expect(md).toContain(
        "| haiku | 1 | error, not run (the agent did no work",
      );
      expect(
        readJson<BenchReport>(files?.json as string).summary[0]?.notRunReason,
      ).toBe(haiku?.notRunReason);
    });

    it("is reported as not run when the adapter only says the turn did not end normally", async () => {
      const factory = await loadBenchFactory();
      const { report } = await run(factory, {
        configurations: ["haiku"],
        driverFor: () =>
          new FakeAgent((turn) =>
            turn.kind === "judge"
              ? { result: { label: "pass", reason: "x" } }
              : {
                  raw: "stream error: unexpected status 400",
                  stopReason: "refusal",
                },
          ),
      });
      expect(report.summary[0]?.notRunReason).toContain("stop reason refusal");
      expect(
        report.trials
          .filter((t) => t.configuration === "haiku")
          .map((t) => t.outcome),
      ).toEqual(["error", "error", "error"]);
    });

    it("is reported as not run when every trial of every task ended at once with nothing, without an error of its own", async () => {
      const factory = await loadBenchFactory();
      // An HTTP error as prose: no error field, no stop reason. Only the whole configuration shows it.
      const { report } = await run(factory, {
        configurations: ["haiku"],
        driverFor: () =>
          new FakeAgent((turn) =>
            turn.kind === "judge"
              ? { result: { label: "fail", reason: "x" } }
              : { raw: "HTTP 400 Bad Request" },
          ),
      });
      const haiku = report.summary[0];
      expect(haiku).toMatchObject({
        ran: 0,
        pass: 0,
        fail: 0,
        error: 3,
        codePassRate: null,
      });
      expect(haiku?.notRunReason).toBe(
        "no trial of this configuration made a tool call, returned a result or changed anything, and every turn ended at once: the configuration did not run (check the model id and the agent's sign-in)",
      );
      // The checks did run before the configuration was judged as a whole; their results are kept,
      // but the trial counts as not run and the judge's verdict is dropped.
      const first = trial(report, "haiku", "fix-median");
      expect(first.checks.map((c) => c.passed)).toEqual([false, false]);
      expect(first.judge.notRun).toBe("the trial did not run");
      expect(first.judge.label).toBeUndefined();
    });

    it("does not hide a real failure: checks that fail, and a trial that did nothing beside trials that worked", async () => {
      const factory = await loadBenchFactory();
      const taskOfTurn = taskMemory();
      const { report } = await run(factory, {
        configurations: ["sonnet"],
        driverFor: () =>
          new FakeAgent((turn) => {
            if (turn.kind === "judge")
              return { result: { label: "fail", reason: "x" } };
            // Claims success without changing anything (a result block, so it answered),
            // except on add-word-count, where it answers nothing at all.
            const slug = taskOfTurn(turn);
            if (slug === "add-word-count")
              return { raw: "I could not find the file." };
            return claim(turn, slug === "extract-discount");
          }),
      });
      const sonnet = report.summary[1];
      expect(sonnet).toMatchObject({
        configuration: "sonnet",
        ran: 3,
        pass: 1,
        fail: 2,
        error: 0,
      });
      expect(sonnet?.notRunReason).toBeUndefined();
      expect(trial(report, "sonnet", "fix-median")).toMatchObject({
        outcome: "fail",
        ran: true,
      });
      // The silent trial did nothing and ended at once, but the configuration did work elsewhere.
      const silent = trial(report, "sonnet", "add-word-count");
      expect(silent).toMatchObject({
        outcome: "fail",
        ran: true,
        reason: "failed checks: tests, hidden-cases",
      });
      expect(silent.work).toMatchObject({
        toolCalls: 0,
        result: false,
        changed: false,
        signals: [],
      });
    });

    it("is not run however long the provider took to answer with its error", async () => {
      const factory = await loadBenchFactory();
      // Five minutes per trial: far over FAST_TURN_MS, which bounds the per-configuration rule only.
      const { report } = await run(factory, {
        configurations: ["haiku"],
        now: ticking(300_000),
        driverFor: () =>
          new FakeAgent((turn) =>
            turn.kind === "judge"
              ? { result: { label: "pass", reason: "x" } }
              : { raw: PROVIDER_ERROR },
          ),
      });
      const slow = trial(report, "haiku", "fix-median");
      expect(slow.work?.meanTurnMs).toBeGreaterThan(FAST_TURN_MS);
      expect(slow).toMatchObject({ outcome: "error", ran: false });
      expect(report.summary[0]?.notRunReason).toContain("model_not_found");
    });

    it("stays a failure when nothing was done but the turns were not quick and nothing reported an error", async () => {
      const factory = await loadBenchFactory();
      // The same silent configuration as above, at five minutes a trial: without a signal of its
      // own, only speed told a refused provider from a model that worked and gave nothing.
      const { report } = await run(factory, {
        configurations: ["haiku"],
        now: ticking(300_000),
        driverFor: () =>
          new FakeAgent((turn) =>
            turn.kind === "judge"
              ? { result: { label: "fail", reason: "x" } }
              : { raw: "HTTP 400 Bad Request" },
          ),
      });
      const haiku = report.summary[0];
      expect(haiku).toMatchObject({
        ran: 3,
        pass: 0,
        fail: 3,
        error: 0,
        codePassRate: 0,
      });
      expect(haiku?.notRunReason).toBeUndefined();
      expect(
        trial(report, "haiku", "fix-median").work?.meanTurnMs,
      ).toBeGreaterThan(FAST_TURN_MS);
    });

    it("does not hide an attempt the model itself cut short: max_tokens is not a provider error", async () => {
      const factory = await loadBenchFactory();
      const taskOfTurn = taskMemory();
      const { report } = await run(factory, {
        configurations: ["sonnet"],
        driverFor: () =>
          new FakeAgent((turn) => {
            if (turn.kind === "judge")
              return { result: { label: "fail", reason: "x" } };
            const slug = taskOfTurn(turn);
            // The model answered and ran out of room; the other tasks work, so the configuration ran.
            if (slug === "fix-median")
              return {
                raw: "Let me start by reading the file",
                stopReason: "max_tokens",
              };
            return claim(turn, true);
          }),
      });
      const cutShort = trial(report, "sonnet", "fix-median");
      expect(cutShort).toMatchObject({
        outcome: "fail",
        ran: true,
        reason: "failed checks: tests, hidden-cases",
      });
      // The stop reason is not an adapter error, so this trial carries no signal at all.
      expect(cutShort.work?.signals).toEqual([]);
      expect(report.summary[1]).toMatchObject({
        configuration: "sonnet",
        ran: 3,
        pass: 2,
        fail: 1,
        error: 0,
      });
    });

    it("reports the refused configuration as not run and the other one as it ran", async () => {
      const factory = await loadBenchFactory();
      const { report } = await run(factory, {
        driverFor: (c) =>
          new FakeAgent((turn) => {
            if (turn.kind === "judge")
              return { result: { label: "pass", reason: "x" } };
            if (c.name === "haiku") return { raw: PROVIDER_ERROR };
            return claim(turn, turn.prompt.includes("tasks/fix-median/"));
          }),
      });
      const [haiku, sonnet] = report.summary;
      expect(haiku).toMatchObject({
        ran: 0,
        pass: 0,
        fail: 0,
        error: 3,
        codePassRate: null,
      });
      expect(haiku?.notRunReason).toContain("model_not_found");
      expect(sonnet).toMatchObject({
        ran: 3,
        pass: 1,
        fail: 2,
        error: 0,
        codePassRate: 1 / 3,
      });
      expect(sonnet?.notRunReason).toBeUndefined();
      // Only the trials that ran count towards the figures of their configuration.
      expect(haiku?.tokens).toEqual({ input: 0, output: 0, reported: 0 });
      expect(haiku?.meanDurationMs).toBeNull();
    });
  });

  it("rejects unknown configuration and task names before running anything", async () => {
    const factory = await loadBenchFactory();
    await expect(run(factory, { configurations: ["opus"] })).rejects.toThrow(
      "unknown configuration: opus (configurations: haiku, sonnet)",
    );
    await expect(run(factory, { tasks: ["nope"] })).rejects.toThrow(
      "unknown task: nope",
    );
  });

  it("reports a driver error as an error for that trial and goes on", async () => {
    const factory = await loadBenchFactory();
    const bench = openBenchStore(factory);
    const { report } = await runBenchmark({
      factory,
      suite: "fixture",
      store: bench,
      configurations: ["sonnet"],
      driverFor: () =>
        new FakeAgent((turn) => {
          if (turn.prompt.includes("tasks/fix-median/"))
            throw new Error("adapter crashed");
          return claim(turn, true);
        }),
      checkouts: { [FIXTURE_KEY]: repo.dir },
    });
    const broken = trial(report, "sonnet", "fix-median");
    expect(broken).toMatchObject({
      outcome: "error",
      ran: true,
      reason: "adapter crashed",
      runStatus: "cancelled",
      checks: [],
    });
    expect(broken.judge.notRun).toBe("the run ended as error");
    expect(trial(report, "sonnet", "add-word-count").outcome).toBe("pass");
    // No judge driver: the verdict is "not run", the code outcome stands.
    expect(trial(report, "sonnet", "add-word-count").judge).toEqual({
      validated: false,
      notRun: "no judge driver",
    });
    expect(bench.getTask(broken.taskId as string)?.status).toBe("cancelled");
    expect(worktrees(repo.dir)).toHaveLength(1);
    bench.close();
  });

  it("reports a configuration that cannot be set up as errors of its trials and runs the others", async () => {
    const factory = await loadBenchFactory();
    const bench = openBenchStore(factory);
    const { report } = await runBenchmark({
      factory,
      suite: "fixture",
      store: bench,
      tasks: ["fix-median"],
      driverFor: (c) => {
        if (c.name === "haiku")
          throw new Error("adapter claude-code is not installed");
        return new FakeAgent((turn) => claim(turn, true));
      },
      checkouts: { [FIXTURE_KEY]: repo.dir },
    });
    expect(
      report.trials.map((t) => [t.configuration, t.task, t.outcome, t.reason]),
    ).toEqual([
      [
        "haiku",
        "fix-median",
        "error",
        "configuration haiku: adapter claude-code is not installed",
      ],
      ["haiku", "add-word-count", "not-run", "filtered: task not selected"],
      ["haiku", "extract-discount", "not-run", "filtered: task not selected"],
      ["sonnet", "fix-median", "pass", undefined],
      ["sonnet", "add-word-count", "not-run", "filtered: task not selected"],
      ["sonnet", "extract-discount", "not-run", "filtered: task not selected"],
    ]);
    bench.close();
  });

  it("keeps the trial worktree when asked", async () => {
    const factory = await loadBenchFactory();
    const bench = openBenchStore(factory);
    const { report } = await runBenchmark({
      factory,
      suite: "fixture",
      store: bench,
      configurations: ["sonnet"],
      tasks: ["fix-median"],
      keepWorkspaces: true,
      write: false,
      driverFor: () => new FakeAgent((turn) => claim(turn, true)),
      checkouts: { [FIXTURE_KEY]: repo.dir },
    });
    expect(trial(report, "sonnet", "fix-median").outcome).toBe("pass");
    expect(worktrees(repo.dir)).toHaveLength(2);
    expect(existsSync(`${bench.paths.dir}/runs`)).toBe(false);
    bench.close();
    // Tidy the checkout for the other tests.
    const { execFileSync } = await import("node:child_process");
    execFileSync(
      "git",
      [
        "worktree",
        "remove",
        "--force",
        (worktrees(repo.dir)[1] as string).slice("worktree ".length),
      ],
      { cwd: repo.dir },
    );
  });

  it("answers gates from the task script, stops at an unscripted gate, and runs stage and whole-task targets", async () => {
    const factory = await loadBenchFactory();
    // plan (foreman, gate `approve`) -> implement (implementer) -> review (foreman) -> end
    const base = factory.blueprint?.root;
    if (!base) throw new Error("no blueprint");
    const implement = base.stages["implement"];
    if (!implement) throw new Error("no implement stage");
    factory.blueprint = {
      root: {
        ...base,
        start: [{ to: "plan", ext: {} }],
        stages: {
          plan: {
            kind: "leaf",
            name: "plan",
            worker: "foreman",
            prompt: "Plan the change.",
            gates: [
              {
                name: "approve",
                prompt: "Approve the plan?",
                outputs: "yes or no",
                ext: { "x-ofs": { answers: ["yes", "no"] } },
              },
            ],
            to: [{ to: "implement", ext: {} }],
            ext: {},
          },
          implement: { ...implement, to: [{ to: "review", ext: {} }] },
          review: {
            kind: "leaf",
            name: "review",
            worker: "foreman",
            prompt: "Review it.",
            gates: [],
            to: [{ to: "end", ext: {} }],
            ext: {},
          },
        },
      },
    };
    const ref = (slug: string): string[] => [
      `github.com:${FIXTURE_KEY}@${repo.shas[slug] ?? ""}`,
    ];
    const checks = [
      { name: "tests", run: "node --test tasks/fix-median/median.test.mjs" },
    ];
    addSuite(
      factory,
      "whole",
      { name: "Whole", scopeMode: "task" },
      {
        scripted: {
          title: "Scripted",
          prompt: "Fix tasks/fix-median/.",
          successCriteria: "x",
          startingRepoRefs: ref("fix-median"),
          "x-ofs": { checks, gateAnswers: { approve: "yes" } },
        },
        unscripted: {
          title: "Unscripted",
          prompt: "Fix tasks/fix-median/.",
          successCriteria: "x",
          startingRepoRefs: ref("fix-median"),
          "x-ofs": { checks },
        },
      },
    );
    addSuite(
      factory,
      "one-stage",
      { name: "One stage", stage: "implement" },
      {
        only: {
          title: "Only",
          prompt: "Fix tasks/fix-median/.",
          successCriteria: "x",
          startingRepoRefs: ref("fix-median"),
          "x-ofs": { checks },
        },
      },
    );
    const options = (suite: string): RunBenchmarkOptions => ({
      factory,
      suite,
      store: openBenchStore(factory),
      driverFor: () => new FakeAgent(stageScript),
      judgeDriver: new FakeAgent(stageScript),
      checkouts: { [FIXTURE_KEY]: repo.dir },
    });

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
      .events(scripted.taskId as string)
      .filter((e) => e.type === "gate.answered");
    expect(answered.map((e) => e.payload)).toEqual([
      {
        gateId: expect.any(String),
        gate: "approve",
        choice: "yes",
        by: "benchmark-script",
        channel: "benchmark",
      },
    ]);
    const turned = bench
      .events(scripted.taskId as string)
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
    const task = bench.getTask(only.taskId as string);
    expect(task?.entryStage).toBe("implement");
    expect(task?.result).toEqual({
      stages: { implement: { summary: "fixed fix-median" } },
      endedAt: "implement",
    });
    expect(
      bench.events(only.taskId as string).some((e) => e.stage === "review"),
    ).toBe(false);

    // Still nothing in the factory's own store.
    const main = Store.open(factory);
    expect(main.listTasks()).toEqual([]);
    expect(main.listGates()).toEqual([]);
    main.close();
    bench.close();
  });
});
