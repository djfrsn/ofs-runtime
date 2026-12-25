import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { FakeAgent } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { HarnessError } from "../../src/harness/errors.js";
import { AgentLimit } from "../../src/model/agent-limit.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import {
  openBenchStore,
  runBenchmark,
  type RunBenchmarkOptions,
} from "../../src/measure/index.js";
import { TrialWorkspace } from "../../src/measure/trial-workspace.js";
import { useTempHome } from "../exec/helpers.js";
import { runFixtureSuite, SONNET, trial } from "./bench-run.js";
import {
  addSuite,
  claim,
  defined,
  FIXTURE_KEY,
  loadBenchFactory,
  readReportSummary,
  useFixtureRepo,
  worktrees,
} from "./helpers.js";

describe("benchmarks on the fixture repository", () => {
  const home = useTempHome();
  const repo = useFixtureRepo();
  const run = (
    factory: EffectiveFactory,
    extra: Partial<RunBenchmarkOptions> = {},
  ) => runFixtureSuite(repo.dir, factory, extra);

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
    expect(readReportSummary(defined(files).json)).toEqual(report.summary);
    const md = readFileSync(defined(files).markdown, "utf8");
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

    // Worktrees were removed from the checkout, and the trials' scratch folders with them.
    expect(worktrees(repo.dir)).toHaveLength(1);
    expect(readdirSync(`${bench.paths.dir}/scratch`)).toEqual([]);
    expect(readdirSync(repo.dir)).toContain("tasks");
  });
});

describe("benchmark trials that did not run or broke", () => {
  useTempHome();
  const repo = useFixtureRepo();
  const run = (
    factory: EffectiveFactory,
    extra: Partial<RunBenchmarkOptions> = {},
  ) => runFixtureSuite(repo.dir, factory, extra);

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
    expect(bench.getTask(defined(broken.taskId))?.status).toBe("cancelled");
    expect(worktrees(repo.dir)).toHaveLength(1);
    bench.close();
  });
});

describe("benchmark set-up", () => {
  useTempHome();
  const repo = useFixtureRepo();
  const run = (
    factory: EffectiveFactory,
    extra: Partial<RunBenchmarkOptions> = {},
  ) => runFixtureSuite(repo.dir, factory, extra);

  it("cuts a trial whose agent is at its usage limit, and counts it as not run", async () => {
    const factory = await loadBenchFactory();
    const limit = new AgentLimit("weekly limit", Date.now() + 3_600_000);
    const { report, bench } = await run(factory, {
      configurations: ["sonnet"],
      tasks: ["fix-median"],
      driverFor: () =>
        new FakeAgent(() => {
          const said = "You've hit your weekly limit";
          throw new HarnessError("usage-limit", "claude-code", said, { limit });
        }),
    });
    expect(trial(report, "sonnet", "fix-median")).toMatchObject({
      outcome: "not-run",
      ran: false,
      cut: true,
      reason: "claude-code reached its weekly limit",
    });
    // The limit stands for every task and trial of the machine.
    expect(bench.agentLimits.standing("claude-code")).toBeDefined();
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

  it("keeps both copies of a trial when asked, and none is a worktree of the checkout", async () => {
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
    const kept = join(bench.paths.dir, "trials", report.runId, "trial-1");
    for (const copy of ["agent", "exam"])
      expect(
        existsSync(join(kept, copy, "ofs-bench-fixture", ".git", "HEAD")),
        copy,
      ).toBe(true);
    expect(worktrees(repo.dir)).toHaveLength(1);
    expect(existsSync(`${bench.paths.dir}/runs`)).toBe(false);
    bench.close();
  });
});

describe("trial repository state", () => {
  const home = useTempHome();
  const repo = useFixtureRepo();

  it("distinguishes worktree edits, a moved HEAD and an unreadable checkout", async () => {
    const commit = defined(repo.shas["fix-median"]);
    const workspace = await TrialWorkspace.create(
      join(home.home, "trial"),
      [
        {
          key: FIXTURE_KEY,
          codeForge: "github.com",
          owner: "example",
          name: "ofs-bench-fixture",
          commit,
        },
      ],
      { [FIXTURE_KEY]: repo.dir },
    );
    const state = (finalCommit: string | null, changed: boolean) => [
      { repo: FIXTURE_KEY, startCommit: commit, finalCommit, changed },
    ];
    const git = (...args: string[]) =>
      execFileSync("git", args, {
        cwd: workspace.cwd,
        encoding: "utf8",
      }).trim();
    try {
      expect(await workspace.finalState()).toEqual(state(commit, false));
      writeFileSync(join(workspace.cwd, "extra"), "untracked");
      expect(await workspace.finalState()).toEqual(state(commit, true));
      git("add", "extra");
      expect(await workspace.finalState()).toEqual(state(commit, true));
      git("rm", "-q", "-f", "extra");
      git("config", "user.name", "t");
      git("config", "user.email", "t@localhost");
      git("commit", "-q", "--allow-empty", "-m", "work");
      const next = git("rev-parse", "HEAD");
      expect(await workspace.finalState()).toEqual(state(next, true));
      // HEAD is readable even when status fails on a damaged private index.
      const index = join(home.home, "broken-index");
      writeFileSync(index, "broken");
      vi.stubEnv("GIT_INDEX_FILE", index);
      try {
        expect(await workspace.finalState()).toEqual(state(next, false));
      } finally {
        vi.unstubAllEnvs();
      }
    } finally {
      workspace.remove();
    }
    expect(await workspace.finalState()).toEqual(state(null, false));
  });
});
