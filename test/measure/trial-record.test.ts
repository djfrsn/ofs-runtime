import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { packageVersion } from "../../src/runtime/version.js";
import { gradeChange, readExamFiles } from "../../src/measure/trial-exam.js";
import { loadSuite } from "../../src/measure/suite.js";
import { reply } from "../../src/exec/fake-agent.js";
import { defined, FIXTURE_KEY } from "./helpers.js";
import {
  FIXED,
  HIDDEN,
  pastSuite,
  read,
  runPast,
  usePastTask,
  works,
  write,
} from "./trial-setup.js";

describe("the time limit of a trial", () => {
  const past = usePastTask();

  it("fails a trial that passes it, and leaves one that never started out of the rates", async () => {
    pastSuite(past, {
      suite: { "x-ofs": { timeLimitSeconds: 1 } },
      more: {
        unmapped: {
          title: "Unmapped",
          prompt: "x",
          successCriteria: "x",
          startingRepoRefs: [`github.com:example/elsewhere@${"a".repeat(40)}`],
        },
      },
    });
    const { report, dir } = await runPast(past, (turn) => {
      write(turn.cwd, { "half.txt": "half of the work" });
      turn.onToolCalls?.([{ kind: "execute", title: "sleep" }]);
      return new Promise((_resolve, reject) => {
        turn.signal?.addEventListener("abort", () =>
          reject(new Error("the turn was cancelled")),
        );
      });
    });
    const [late, never] = report.trials;
    expect(late).toMatchObject({
      outcome: "fail",
      ran: true,
      timedOut: true,
      runStatus: "cancelled",
      reason:
        "out of time: the agent had not ended after 1 s, the time limit of a trial",
      errors: [],
    });
    // Its work so far, its conversation and the exam's word on it are kept all the same.
    const folder = join(dir, defined(late?.files).folder);
    expect(read(folder, "patches/ofs-bench-fixture.patch")).toContain(
      "+half of the work",
    );
    expect(read(folder, "exam.txt")).toContain(HIDDEN);
    expect(JSON.parse(read(folder, "conversation.json"))).toMatchObject({
      turns: [
        {
          error: expect.stringContaining("cancelled"),
          toolCalls: [{ title: "sleep" }],
        },
      ],
    });
    expect(never).toMatchObject({ outcome: "error", ran: false });
    expect(report.summary[0]).toMatchObject({
      trials: 2,
      ran: 1,
      pass: 0,
      fail: 1,
      error: 1,
      codePassRate: 0,
    });
    const markdown = read(dir, "report.md");
    expect(markdown).toContain("0/1 (0%)");
    expect(markdown).toContain("1 error");
    expect(markdown).toContain("out of time: the agent had not ended");
  });

  it("is 60 minutes unless the suite says otherwise", () => {
    expect(loadSuite(past.factory, "past").timeLimitSeconds).toBe(3600);
  });
});

describe("what a trial keeps", () => {
  const past = usePastTask();

  it("holds the change, the conversation, the exam and how it was run, also of a trial that broke", async () => {
    let turns = 0;
    const { report, dir } = await runPast(
      past,
      works((cwd) => {
        write(cwd, FIXED);
        turns += 1;
        if (turns > 1) throw new Error("adapter crashed");
        return reply.done(
          { summary: "made it 2" },
          { usage: { inputTokens: 10, outputTokens: 5, costUsd: 0.02 } },
        );
      }),
      { trials: 2 },
    );
    const [whole, broke] = report.trials;
    expect(whole).toMatchObject({ outcome: "pass", usage: { costUsd: 0.02 } });
    expect(broke).toMatchObject({ outcome: "error", ran: true });
    expect(report.summary[0]).toMatchObject({ trials: 2, pass: 1, error: 1 });
    for (const trial of [defined(whole), defined(broke)]) {
      const files = defined(trial.files);
      const folder = join(dir, files.folder);
      for (const file of [
        ...files.patches,
        files.conversation,
        files.examOutput,
        "trial.json",
      ])
        expect(existsSync(join(folder, file)), file).toBe(true);
      expect(read(folder, defined(files.patches[0]))).toContain(
        "+export const value = 2;",
      );
      expect(JSON.parse(read(folder, "conversation.json"))).toMatchObject({
        turns: [{ prompt: expect.stringContaining("Make the value 2.") }],
      });
      expect(trial).toMatchObject({
        durationMs: 1000,
        models: [
          {
            worker: "implementer",
            harness: "claude-code",
            asked: "claude-haiku-4-5",
          },
        ],
        versions: {
          suite: expect.stringMatching(/^[0-9a-f]{64}$/),
          task: expect.stringMatching(/^[0-9a-f]{64}$/),
          factory: expect.stringMatching(/^[0-9a-f]{64}$/),
          runtime: packageVersion(),
        },
        limits: { agentSeconds: 3600, checkSeconds: { exam: 600 } },
        machine: {
          processors: expect.any(Number),
          before: {
            loadAverage: [
              expect.any(Number),
              expect.any(Number),
              expect.any(Number),
            ],
          },
          after: { freeMemoryBytes: expect.any(Number) },
        },
      });
      expect(JSON.parse(read(folder, "trial.json"))).toEqual(
        JSON.parse(JSON.stringify(trial)),
      );
    }
    const kept = (n: number) => join(dir, "trials", `trial-${n}`, "exam.txt");
    expect(read(kept(1))).toContain(`${HIDDEN} 2`);
    expect(read(kept(1))).toContain("## Setup step tools: success");
    expect(read(kept(2))).toBe("No check ran: the run ended as error.\n");
    // The copies are gone: nothing of a trial is left for the next one's agent.
    expect(
      readdirSync(join(past.bench.paths.dir, "trials", report.runId)),
    ).toEqual([]);
  });

  it("can be graded again from the kept patch, without the agent", async () => {
    const { report, dir } = await runPast(
      past,
      works((cwd) => write(cwd, FIXED)),
    );
    const [trial] = report.trials;
    const files = defined(trial?.files);
    const suite = loadSuite(past.factory, "past");
    const task = defined(suite.tasks[0]);
    const again = await gradeChange({
      store: past.bench,
      taskId: defined(trial?.taskId),
      factory: past.factory,
      refs: task.refs,
      checkouts: { [FIXTURE_KEY]: past.checkout },
      dir: join(past.root, "again"),
      task,
      exam: readExamFiles(suite.dir, task),
      patches: [
        {
          name: "ofs-bench-fixture",
          file: join(dir, files.folder, defined(files.patches[0])),
        },
      ],
    });
    expect(again.checks.map((c) => c.passed)).toEqual([true]);
  });

  it("refuses a suite whose exam files are not there, before anything runs", async () => {
    pastSuite(past, { xofs: { examFiles: "nowhere" } });
    await expect(
      runPast(
        past,
        works(() => {}),
      ),
    ).rejects.toThrow(
      "the exam files of task value (nowhere) are not a folder of the suite",
    );
  });
});

describe("the record of a trial whose configuration did not run", () => {
  const past = usePastTask();

  it("holds every trial of a configuration that could not be set up", async () => {
    const { report, dir } = await runPast(
      past,
      works(() => {}),
      {
        trials: 3,
        driverFor: () => {
          throw new Error("adapter claude-code is not installed");
        },
      },
    );
    expect(report.trials.map((t) => t.trial)).toEqual([1, 2, 3]);
    expect(report.summary[0]).toMatchObject({
      trials: 3,
      ran: 0,
      error: 3,
      codePassRate: null,
    });
    const reason =
      "configuration default: adapter claude-code is not installed";
    for (const trial of report.trials) {
      expect(trial).toMatchObject({
        outcome: "error",
        ran: false,
        reason,
        models: [{ worker: "implementer", asked: "claude-haiku-4-5" }],
        versions: { runtime: packageVersion() },
        limits: { agentSeconds: 3600 },
        machine: { before: { freeMemoryBytes: expect.any(Number) } },
        setup: { notRun: "the trial did not run" },
        exam: { notRun: "the trial did not run" },
      });
      const folder = join(dir, defined(trial.files).folder);
      expect(JSON.parse(read(folder, "conversation.json"))).toMatchObject({
        turns: [],
        notRun: reason,
      });
      expect(read(folder, "exam.txt")).toContain("the trial did not run");
      expect(JSON.parse(read(folder, "trial.json"))).toEqual(
        JSON.parse(JSON.stringify(trial)),
      );
    }
  });

  it("agrees with the report when only the whole configuration shows that nothing ran", async () => {
    const { report, dir } = await runPast(
      past,
      () => ({ raw: "HTTP 400 Bad Request" }),
      { trials: 2 },
    );
    const inReport = JSON.parse(read(dir, "report.json")).trials;
    expect(inReport).toHaveLength(2);
    for (const [i, trial] of report.trials.entries()) {
      // It was graded as failed when it ended, before the last trial was known.
      expect(trial.checks.map((c) => c.passed)).toEqual([false]);
      expect(trial).toMatchObject({ outcome: "error", ran: false });
      const folder = join(dir, defined(trial.files).folder);
      expect(JSON.parse(read(folder, "trial.json"))).toEqual(inReport[i]);
    }
  });
});
