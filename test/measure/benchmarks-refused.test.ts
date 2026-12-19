import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { FakeAgent } from "../../src/exec/fake-agent.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import {
  FAST_TURN_MS,
  type RunBenchmarkOptions,
} from "../../src/measure/index.js";
import { useTempHome } from "../exec/helpers.js";
import { runFixtureSuite, ticking, trial } from "./bench-run.js";
import {
  claim,
  defined,
  loadBenchFactory,
  readReportSummary,
  taskMemory,
  useFixtureRepo,
} from "./helpers.js";

/** What Codex returns when the account cannot use the model id: the provider's error as the reply. */
const PROVIDER_ERROR = JSON.stringify({
  error: {
    code: "model_not_found",
    message: "The model `gpt-6.3-sol` does not exist.",
  },
});

describe("a configuration the provider refused", () => {
  useTempHome();
  const repo = useFixtureRepo();
  const run = (
    factory: EffectiveFactory,
    extra: Partial<RunBenchmarkOptions> = {},
  ) => runFixtureSuite(repo.dir, factory, extra);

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
    for (const t of report.trials.filter((x) => x.configuration === "haiku")) {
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
    const md = readFileSync(defined(files).markdown, "utf8");
    expect(md).toContain("| haiku | implementer: claude-haiku-4-5 | not run |");
    expect(md).toContain("Not run: `haiku` —");
    expect(md).toContain("Its rows below are not failures of the tasks.");
    expect(md).toContain("| haiku | 1 | error, not run (the agent did no work");
    expect(readReportSummary(defined(files).json)[0]?.notRunReason).toBe(
      haiku?.notRunReason,
    );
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
});

describe("a configuration the provider refused, beside real failures", () => {
  useTempHome();
  const repo = useFixtureRepo();
  const run = (
    factory: EffectiveFactory,
    extra: Partial<RunBenchmarkOptions> = {},
  ) => runFixtureSuite(repo.dir, factory, extra);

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
});

describe("a configuration the provider refused, beside one that ran", () => {
  useTempHome();
  const repo = useFixtureRepo();
  const run = (
    factory: EffectiveFactory,
    extra: Partial<RunBenchmarkOptions> = {},
  ) => runFixtureSuite(repo.dir, factory, extra);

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
