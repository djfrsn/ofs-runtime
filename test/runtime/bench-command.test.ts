/** `ofs bench` (docs/cli.md): how large a run must be, who may start one, its estimate and its report. */
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BESIDE } from "../helpers/beside.js";
import { benchHome } from "./bench-kit.js";
import { useTemp } from "./helpers.js";

const temp = useTemp("file");

describe("the size of a run", BESIDE, () => {
  it.each([
    ["10 tasks", 10, [], "10 tasks and 3 trials"],
    ["2 trials", 20, ["--trials", "2"], "20 tasks and 2 trials"],
    [
      "1 trial of two configurations",
      20,
      ["--trials", "1"],
      "20 tasks and 1 trial:",
    ],
  ])(
    "refuses a comparison of %s with the least size and the reason",
    async (_, tasks, args, says) => {
      const bench = await benchHome(temp, { tasks, checked: false });
      const refused = await bench.cli(["bench", "core", ...args]);
      expect(refused.code).toBe(2);
      expect(refused.err).toContain("at least 20 tasks and 3 trials");
      expect(refused.err).toContain(says);
      expect(refused.err).toContain(
        "fewer cannot tell a better configuration from chance",
      );
      expect((await bench.cli(["bench", "list"])).out).toContain(
        "no benchmark run was queued",
      );
    },
  );

  it("takes one configuration with one trial for each task as a try-out, whose report says so", async () => {
    const bench = await benchHome(temp, { tasks: 2 });
    bench.auto.on = true;
    const runner = bench.start();
    const waited = await bench.cli([
      "bench",
      "core",
      "--configuration",
      "small",
      "--trials",
      "1",
      "--wait",
    ]);
    await runner.stop();
    expect(waited.code, waited.err).toBe(0);
    expect(waited.err).toContain("try-out, which compares nothing");
    expect(waited.err).toContain("small / t02 #1: pass");
    expect(waited.out).toContain("**Try-out**");
    expect(waited.out).toContain("names no winner");
  });
});

describe("the command of a run", BESIDE, () => {
  it("refuses a name the suite does not have, and prints a stored report as text, as JSON and to a file", async () => {
    const bench = await benchHome(temp, { tasks: 1 });
    const unknown = await bench.cli([
      "bench",
      "core",
      "--configuration",
      "opus",
    ]);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain("unknown configuration: opus");

    bench.auto.on = true;
    const runId = await bench.queue(
      "--configuration",
      "small",
      "--trials",
      "1",
    );
    const early = await bench.cli(["bench", "report", runId]);
    expect(early.code).toBe(2);
    expect(early.err).toContain(`no report of a benchmark run ${runId}`);
    await bench.start({ drain: true }).ended;
    const text = await bench.cli(["bench", "report", runId]);
    expect(text.out).toContain("# Benchmark: Core");
    const file = join(temp("out"), "report.md");
    const json = await bench.cli([
      "bench",
      "report",
      runId,
      "--json",
      "--out",
      file,
    ]);
    expect(JSON.parse(json.out).runId).toBe(runId);
    expect(readFileSync(file, "utf8")).toBe(text.out);
  });

  it("says that the judge graded a trial and nothing of what it said, also of a report that holds it", async () => {
    const bench = await benchHome(temp, { tasks: 1 });
    appendFileSync(
      join(bench.factory, "benchmarks/core/suite.yaml"),
      "correctnessScorer:\n  model: a-judge\n",
    );
    bench.commit("a judge");
    bench.auto.on = true;
    const runId = await bench.queue(
      "--configuration",
      "small",
      "--trials",
      "1",
    );
    await bench.start({ drain: true }).ended;
    const said = async () => {
      const report = await bench.cli(["bench", "report", runId]);
      const json = await bench.cli(["bench", "report", runId, "--json"]);
      const show = await bench.cli(["bench", "show", runId, "--json"]);
      expect(report.out).toContain("graded, hidden");
      return { report: JSON.parse(json.out), all: json.out + show.out };
    };
    const now = await said();
    expect(now.report.trials[0].judge).toMatchObject({ graded: true });
    expect(now.all).not.toMatch(/"label"|scripted/);

    // As an earlier version wrote it.
    const file = bench.runFile(runId, "report.json") ?? "";
    const { report } = now;
    const { graded: _graded, ...judge } = report.trials[0].judge;
    report.trials[0].judge = {
      ...judge,
      label: "pass",
      passed: true,
      reason: "scripted",
    };
    writeFileSync(file, JSON.stringify(report));
    const old = await said();
    expect(old.report.trials[0].judge.graded).toBe(true);
    expect(old.all).not.toMatch(/"label"|scripted/);
  });

  it("with --wait exits 1 and names a configuration that measured nothing", async () => {
    const bench = await benchHome(temp, { tasks: 1 });
    bench.auto.on = true;
    bench.auto.ends = { raw: '{"error": {"code": "model_not_found"}}' };
    const runner = bench.start();
    const waited = await bench.cli([
      "bench",
      "core",
      "--configuration",
      "small",
      "--trials",
      "1",
      "--wait",
    ]);
    await runner.stop();
    expect(waited.code).toBe(1);
    expect(waited.err).toContain("small / t01 #1: error, not run");
    expect(waited.err).toContain("configuration small did not run");
    const [run] = JSON.parse(
      (await bench.cli(["bench", "list", "--json"])).out,
    );
    expect(run.status).toBe("failed");
  });
});

describe("who starts a run", BESIDE, () => {
  it.each([
    ["an agent's session", { CLAUDECODE: "1" }],
    ["an agent of a factory", { OFS_AGENT_SESSION: "t-abcdef" }],
  ])(
    "refuses %s, for a start, a cancel and a run that is put first",
    async (_, env) => {
      const bench = await benchHome(temp);
      const start = await bench.cli(["bench", "core"], env);
      expect(start.code).toBe(2);
      expect(start.err).toContain("refusing to start a benchmark run");
      const runId = await bench.queue();
      for (const [command, says] of [
        ["cancel", "refusing to cancel a benchmark run"],
        ["now", "refusing to put a benchmark run first"],
      ] as const) {
        const refused = await bench.cli(["bench", command, runId], env);
        expect(refused.code).toBe(2);
        expect(refused.err).toContain(says);
      }
      expect(bench.state(runId)).toMatchObject({
        status: "queued",
        now: false,
      });
    },
  );
});

describe("the estimate of a run", BESIDE, () => {
  it("counts what the configuration's trials cost before, and names one that never ran as coming on top", async () => {
    const bench = await benchHome(temp, { places: 8 });
    bench.auto.on = true;
    const first = await bench.cli(["bench", "core"]);
    expect(first.out).toContain("no earlier trial to go by");
    await bench.queue("--configuration", "small", "--trials", "1", "--now");
    await bench.cli([
      "bench",
      "cancel",
      /b-[a-z0-9]+/.exec(first.out)?.[0] ?? "",
    ]);
    await bench.start({ drain: true }).ended;
    // Twenty trials at $0.50 each: sixty more cost $30.
    const asked = await bench.cli(["bench", "core"]);
    expect(asked.out).toContain("estimate of what is left: $30.00 and");
    expect(asked.out).toContain("small: $30.00 for 60 trials");
    expect(asked.out).toContain(
      "large: comes on top; it never ran on this suite",
    );
  });
});
