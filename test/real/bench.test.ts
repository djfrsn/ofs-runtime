/**
 * Real-model benchmark: one fixture task, two configurations of the implementer (Haiku and Sonnet
 * through the `claude-code` adapter), one trial each, plus the correctness judge (Haiku).
 * Spends model credit. Run with `npm run test:real`; never in CI. Needs a signed-in Claude on
 * this machine; the test never signs in.
 *
 * Set OFS_REAL_BENCH_REPORT to a file path to keep the Markdown report.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveAdapters } from "../../src/harness/adapters.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { defaultPermissionPolicy } from "../../src/harness/permissions.js";
import { Store } from "../../src/exec/store.js";
import {
  openBenchStore,
  renderMarkdown,
  runBenchmark,
} from "../../src/measure/index.js";
import {
  FIXTURE_KEY,
  loadBenchFactory,
  makeFixtureRepo,
} from "../measure/helpers.js";
import { cleanHostEnv, logEvent } from "./support.js";

const TASK = process.env["OFS_REAL_BENCH_TASK"] ?? "fix-median";

let home: string;
let previousHome: string | undefined;
let repo: ReturnType<typeof makeFixtureRepo>;

beforeAll(() => {
  previousHome = process.env["OFS_HOME"];
  home = mkdtempSync(path.join(os.tmpdir(), "ofs-real-bench-"));
  process.env["OFS_HOME"] = home;
  repo = makeFixtureRepo();
});

afterAll(() => {
  if (previousHome === undefined) delete process.env["OFS_HOME"];
  else process.env["OFS_HOME"] = previousHome;
  rmSync(home, { recursive: true, force: true });
  repo.cleanup();
});

describe("benchmark on real models", () => {
  it(`compares haiku and sonnet on ${TASK}`, async () => {
    const factory = await loadBenchFactory();
    // The `sonnet` configuration pins `claude-sonnet-4-5`, which not every account can use. The
    // claude-code adapter offers the `sonnet` alias (its latest Sonnet); use that unless told otherwise.
    const second = process.env["OFS_REAL_BENCH_SECOND_MODEL"] ?? "sonnet";
    const configurations =
      factory.loaded.benchmarks["fixture"]?.suite.data["configurations"];
    if (Array.isArray(configurations))
      configurations[1] = {
        name: "sonnet",
        workers: [{ worker: "implementer", model: second }],
      };
    const bench = openBenchStore(factory);
    const { adapters } = resolveAdapters(undefined);
    const driver = (): AcpAgentDriver =>
      new AcpAgentDriver({
        adapters,
        sessions: bench.sessions,
        policy: defaultPermissionPolicy(),
        env: cleanHostEnv(),
        turnLimits: { stallMs: 600_000 },
        onEvent: logEvent,
      });
    const judge = driver();
    try {
      const { report } = await runBenchmark({
        factory,
        suite: "fixture",
        store: bench,
        tasks: [TASK],
        trials: 1,
        driverFor: () => driver(),
        judgeDriver: judge,
        checkouts: { [FIXTURE_KEY]: repo.dir },
        env: cleanHostEnv(),
        onTrial: (t) =>
          console.log(
            `[trial] ${t.configuration}/${t.task}: ${t.outcome} ${t.reason ?? ""} ${JSON.stringify(t.usage)} ${t.durationMs ?? "-"} ms`,
          ),
      });
      const markdown = renderMarkdown(report);
      console.log(markdown);
      if (process.env["OFS_REAL_BENCH_REPORT"])
        writeFileSync(process.env["OFS_REAL_BENCH_REPORT"], markdown);

      const ran = report.trials.filter((t) => t.task === TASK);
      expect(ran.map((t) => t.configuration)).toEqual(["haiku", "sonnet"]);
      for (const t of ran) {
        expect(t.errors, `${t.configuration}: ${t.errors.join("; ")}`).toEqual(
          [],
        );
        expect(["pass", "fail"]).toContain(t.outcome);
        expect(t.checks).toHaveLength(2);
      }
      const main = Store.open(factory);
      expect(main.listTasks()).toEqual([]);
      main.close();
    } finally {
      await judge.close();
      bench.close();
    }
  });
});
