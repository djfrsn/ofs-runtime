import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Command, CommanderError } from "commander";
import { describe, expect, it } from "vitest";
import { createBenchCommand } from "../../src/cli/commands/bench.js";
import { createScoreCommand } from "../../src/cli/commands/score.js";
import { runCli } from "../../src/cli/program.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import type { MeasureDeps, MeasureFactory } from "../../src/measure/index.js";
import { useTempHome } from "../exec/helpers.js";
import {
  addSuite,
  claim,
  defined,
  FIXTURE_KEY,
  loadBenchFactory,
  parseReportJson,
  useFixtureRepo,
} from "./helpers.js";
import { nodeCheck } from "../helpers/node-check.js";

interface Ran {
  code: number;
  stdout: string;
  stderr: string;
}

async function cli(deps: MeasureDeps, argv: string[]): Promise<Ran> {
  const out = { code: 0, stdout: "", stderr: "" };
  const io = {
    stdout: (t: string) => void (out.stdout += t),
    stderr: (t: string) => void (out.stderr += t),
  };
  const program = new Command("ofs")
    .exitOverride()
    .configureOutput({ writeOut: io.stdout, writeErr: io.stderr });
  for (const command of [createScoreCommand(deps), createBenchCommand(deps)])
    command.register(program, {
      io,
      setExitCode: (code) => void (out.code = code),
      options: {},
    });
  try {
    await program.parseAsync(argv, { from: "user" });
  } catch (error) {
    if (error instanceof CommanderError) out.code = error.exitCode;
    else throw error;
  }
  return out;
}

/** The deps of a test run, and what the commands asked of them. */
interface CliDeps {
  deps: MeasureDeps;
  selectors: Array<string | undefined>;
  purposes: string[];
}

/** Deps over the fixture repository in `repoDir`. `refused`: configurations whose agent answers with the provider's error instead of working. */
function cliDeps(
  repoDir: string,
  factory: EffectiveFactory,
  judgeLabel: string,
  refused: string[],
  opened: Pick<MeasureFactory, "env" | "commands"> = {},
): CliDeps {
  const selectors: Array<string | undefined> = [];
  const purposes: string[] = [];
  return {
    selectors,
    purposes,
    deps: {
      async openFactory(selector) {
        selectors.push(selector);
        const store = Store.open(factory);
        return {
          ...opened,
          factory,
          store,
          checkouts: { [FIXTURE_KEY]: repoDir },
          createDriver(purpose) {
            purposes.push(
              purpose.kind === "judge"
                ? "judge"
                : `trial:${purpose.configuration}`,
            );
            return new FakeAgent((turn) => {
              if (turn.kind === "judge")
                return {
                  result: {
                    label:
                      turn.worker.id === "scorer:correctness"
                        ? "pass"
                        : judgeLabel,
                    reason: "scripted",
                  },
                };
              if (
                purpose.kind === "trial" &&
                refused.includes(purpose.configuration)
              )
                return { raw: '{"error": {"code": "model_not_found"}}' };
              return claim(
                turn,
                purpose.kind === "trial" && purpose.configuration === "sonnet",
              );
            });
          },
          async close() {
            store.close();
          },
        };
      },
    },
  };
}

describe("ofs score", () => {
  const home = useTempHome();
  const repo = useFixtureRepo();
  const deps = (
    factory: EffectiveFactory,
    judgeLabel = "solid",
    refused: string[] = [],
  ): CliDeps => cliDeps(repo.dir, factory, judgeLabel, refused);

  it("is connected to the runtime assembly: with nothing registered it says so, and the other commands still work", async () => {
    const out: string[] = [];
    const io = {
      stdout: (t: string) => void out.push(t),
      stderr: (t: string) => void out.push(t),
    };
    const emptyHome = mkdtempSync(join(tmpdir(), "ofs-measure-cli-"));
    const options = {
      env: { ...process.env, OFS_HOME: emptyHome },
      cwd: emptyHome,
    };
    try {
      expect(await runCli(["score", "t-abcdef"], io, options)).not.toBe(0);
      expect(out.join("")).not.toContain("not wired");
      expect(out.join("")).toMatch(/no registered factory|no factory/i);
      expect(
        await runCli(["bench", "fixture", "--trials", "0"], io, options),
      ).toBe(2);
      out.length = 0;
      expect(await runCli(["--help"], io, options)).toBe(0);
      expect(out.join("")).toMatch(
        /validate[\s\S]*resolve[\s\S]*score[\s\S]*bench/,
      );
    } finally {
      rmSync(emptyHome, { recursive: true, force: true });
    }
  });

  it("scores a task, then records agreement from a labels file", async () => {
    const factory = await loadBenchFactory();
    const store = Store.open(factory);
    const executor = new Executor({
      factory,
      store,
      driver: new FakeAgent(() => reply.done({ summary: "fixed" })),
    });
    const task = executor.createTask("Fix tasks/fix-median/.");
    await executor.run(task.id);
    store.close();
    const d = deps(factory);

    const scored = await cli(d.deps, [
      "score",
      task.id,
      "--factory",
      "bench-fixture-factory",
    ]);
    expect(scored).toMatchObject({ code: 0, stderr: "" });
    // The results are under the task they are of, named as every other reader names it.
    expect(scored.stdout).toBe(
      `task ${task.id}:\nChange quality on worker implementer: solid (score 1, pass, passing score 0.75) [unvalidated]\n  reason: scripted\n  judge: claude-code/claude-haiku-4-5, the same model that did the work\n  the code was not read: the task has no repository\n`,
    );
    expect(d.selectors).toEqual(["bench-fixture-factory"]);
    expect(d.purposes).toEqual(["judge"]);

    const again = await cli(d.deps, ["score", task.id, "--json"]);
    expect(JSON.parse(again.stdout)).toMatchObject([
      {
        status: "already-scored",
        validated: false,
        validation: { validated: false },
      },
    ]);

    const labels = join(home.home, "labels.json");
    writeFileSync(labels, JSON.stringify({ [task.id]: "solid" }));
    const asJson = await cli(d.deps, [
      "score",
      "agreement",
      "change-quality",
      "--labels",
      labels,
      "--factory",
      "elsewhere",
      "--json",
    ]);
    expect(JSON.parse(asJson.stdout)).toMatchObject({
      slug: "change-quality",
      n: 1,
      validated: false,
    });
    expect(d.selectors[d.selectors.length - 1]).toBe("elsewhere");
    const agreed = await cli(d.deps, [
      "score",
      "agreement",
      "change-quality",
      "--labels",
      labels,
    ]);
    expect(agreed.code).toBe(0);
    expect(agreed.stdout).toContain(
      "Change quality: n=1, agreement 100%, Cohen's kappa n/a: unvalidated",
    );
    expect(agreed.stdout).toContain("thresholds: n >= 20, agreement >= 80%");

    const unknown = await cli(d.deps, [
      "score",
      "agreement",
      "nope",
      "--labels",
      labels,
    ]);
    expect(unknown.code).toBe(1);
    expect(unknown.stderr).toContain('no scorer "nope"');
  });
});

describe("ofs score: naming the task", () => {
  // A scratch `$OFS_HOME` per test, as every other group here has; this group writes no file of
  // its own, so it only needs the hooks.
  useTempHome();
  const repo = useFixtureRepo();
  const deps = (factory: EffectiveFactory): CliDeps =>
    cliDeps(repo.dir, factory, "solid", []);

  it("takes a ticket key, takes --task for the key of its own subcommand, and refuses a shared key", async () => {
    const factory = await loadBenchFactory();
    const store = Store.open(factory);
    const executor = new Executor({
      factory,
      store,
      driver: new FakeAgent(() => reply.done({ summary: "fixed" })),
    });
    // `agreement` is a valid ticket key and is also this command's subcommand, so only `--task`
    // can name that task (decision 403).
    const collides = executor.createTask("Fix tasks/fix-median/.", {
      ticket: "agreement",
    });
    await executor.run(collides.id);
    const keyed = executor.createTask("Fix tasks/fix-median/.", {
      ticket: "0.2.5-2",
    });
    await executor.run(keyed.id);
    // Two tasks of this factory carry one key: it names neither.
    const shared = executor.createTask("Fix tasks/fix-median/.", {
      ticket: "0.2.5-2",
    });
    store.close();
    const d = deps(factory);

    // A plain key names its task, exactly as the task id does.
    const byKey = await cli(d.deps, ["score", "0.2.5-2"]);
    expect(byKey.code, byKey.stderr).toBe(2);
    expect(byKey.stderr).toContain('carry the ticket key "0.2.5-2"');
    expect(byKey.stderr).toContain(keyed.id);
    expect(byKey.stderr).toContain(shared.id);

    // The key of the subcommand, through the flag: the task is scored.
    const flagged = await cli(d.deps, ["score", "--task", "agreement"]);
    expect(flagged.code, flagged.stderr).toBe(0);
    expect(flagged.stdout).toContain("Change quality on worker implementer");

    // No task at all is a usage error, not a crash.
    const none = await cli(d.deps, ["score"]);
    expect(none.code).toBe(2);
    expect(none.stderr).toContain("needs a task");

    // Two names for one task would score whichever the command picked: it refuses instead, and
    // scores nothing (the judge is never asked).
    const purposes = d.purposes.length;
    const both = await cli(d.deps, ["score", keyed.id, "--task", collides.id]);
    expect(both.code).toBe(2);
    expect(both.stderr).toContain("not both");
    expect(both.stderr).toContain(keyed.id);
    expect(both.stderr).toContain(collides.id);
    expect(d.purposes).toHaveLength(purposes);
  });
});

describe("ofs bench", () => {
  const home = useTempHome();
  const repo = useFixtureRepo();
  const deps = (
    factory: EffectiveFactory,
    judgeLabel = "solid",
    refused: string[] = [],
  ): CliDeps => cliDeps(repo.dir, factory, judgeLabel, refused);

  it("runs a suite, writes the report, and prints it again by run id", async () => {
    const factory = await loadBenchFactory();
    const d = deps(factory);
    const outFile = join(home.home, "out.md");
    const ran = await cli(d.deps, [
      "bench",
      "fixture",
      "--task",
      "fix-median",
      "--trials",
      "2",
      "--json",
      "--out",
      outFile,
    ]);
    expect(ran.code).toBe(0);
    const report = parseReportJson(ran.stdout);
    expect(
      report.summary.map((s) => [s.configuration, s.pass, s.fail, s.notRun]),
    ).toEqual([
      ["haiku", 0, 2, 2],
      ["sonnet", 2, 0, 2],
    ]);
    expect(d.purposes).toEqual(["judge", "trial:haiku", "trial:sonnet"]);
    expect(ran.stderr).toContain(
      "haiku / fix-median #1: fail (failed checks: tests, hidden-cases), judge pass (unvalidated)",
    );
    expect(ran.stderr).toMatch(/report: .*report\.md/);
    expect(readFileSync(outFile, "utf8")).toContain("# Benchmark: Fixture");

    const again = await cli(d.deps, ["bench", "report", report.runId]);
    expect(again.code).toBe(0);
    expect(again.stdout).toBe(readFileSync(outFile, "utf8"));
    // Flags after the subcommand belong to it.
    const outFile2 = join(home.home, "again.md");
    const json = await cli(d.deps, [
      "bench",
      "report",
      report.runId,
      "--json",
      "--out",
      outFile2,
      "--factory",
      "the-bench",
    ]);
    expect(parseReportJson(json.stdout).runId).toBe(report.runId);
    expect(readFileSync(outFile2, "utf8")).toBe(again.stdout);
    expect(d.selectors[d.selectors.length - 1]).toBe("the-bench");
    const missing = await cli(d.deps, ["bench", "report", "b-zzzzzz"]);
    expect(missing).toMatchObject({
      code: 1,
      stderr: "no benchmark run b-zzzzzz for factory bench-fixture-factory\n",
    });

    const bad = await cli(d.deps, [
      "bench",
      "fixture",
      "--configuration",
      "opus",
    ]);
    expect(bad.code).toBe(1);
    expect(bad.stderr).toContain("unknown configuration: opus");
  });

  it("exits 1 and names the configuration that did not run, and keeps its trials out of the pass rate", async () => {
    const factory = await loadBenchFactory();
    const d = deps(factory, "solid", ["haiku"]);
    const ran = await cli(d.deps, [
      "bench",
      "fixture",
      "--task",
      "fix-median",
      "--json",
    ]);
    expect(ran.code).toBe(1);
    expect(ran.stderr).toContain(
      "configuration haiku did not run: the agent did no work and the adapter reported an error on every turn",
    );
    expect(ran.stderr).toContain(
      "haiku / fix-median #1: error, not run (the agent did no work",
    );
    const report = parseReportJson(ran.stdout);
    expect(
      report.summary.map((s) => [
        s.configuration,
        s.ran,
        s.pass,
        s.fail,
        s.error,
        s.codePassRate,
      ]),
    ).toEqual([
      ["haiku", 0, 0, 0, 1, null],
      ["sonnet", 1, 1, 0, 0, 1],
    ]);
    expect(report.summary[0]?.notRunReason).toContain("model_not_found");

    // A run where every configuration ran still exits 0.
    const fine = await cli(deps(factory).deps, [
      "bench",
      "fixture",
      "--task",
      "fix-median",
    ]);
    expect(fine.code).toBe(0);
  });
});

describe("the environment of a benchmark task's checks", () => {
  useTempHome();
  const repo = useFixtureRepo();

  it("is the cleaned one: a name the machine passes, not the rest of the runtime's environment", async () => {
    const factory = await loadBenchFactory();
    const fixMedian = defined(
      factory.loaded.benchmarks["fixture"]?.tasks["fix-median"],
      "fix-median task",
    );
    addSuite(
      factory,
      "env",
      { name: "Env", worker: "implementer", configurations: [{ name: "a" }] },
      {
        env: {
          ...fixMedian.data,
          "x-ofs": {
            checks: [
              {
                name: "env",
                run: nodeCheck(
                  "process.env.OFS_TEST_PASSED === 'passed-value' && (process.env.OFS_TEST_KEPT_OUT || '') === '' && (process.env.OFS_BENCH_TASK || '') !== ''",
                ),
                timeoutSeconds: 60,
              },
            ],
          },
        },
      },
    );
    // As `ofs bench` gets it from the runtime: the runtime's whole environment, and the rule.
    const env = {
      ...process.env,
      OFS_TEST_PASSED: "passed-value",
      OFS_TEST_KEPT_OUT: "kept-out-value",
    };
    const d = cliDeps(repo.dir, factory, "solid", [], {
      env,
      commands: { parent: env, pass: ["OFS_TEST_PASSED"] },
    });
    const ran = await cli(d.deps, ["bench", "env", "--json"]);
    const report = parseReportJson(ran.stdout);
    expect(ran.stderr).toContain("a / env #1: pass");
    expect(
      report.summary.map((s) => [s.configuration, s.pass, s.fail]),
    ).toEqual([["a", 1, 0]]);
  });
});
