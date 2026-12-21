import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";
import { validateFactory } from "../../src/load/index.js";
import {
  BENCH_FACTORY,
  defined,
  FIXTURE_KEY,
  useFixtureRepo,
} from "./helpers.js";

const SUITE = join(BENCH_FACTORY, "benchmarks", "fixture");

/** The parts of the fixture's files these tests read. */
const TaskFile = z.object({ startingRepoRefs: z.array(z.string()) });
const SuiteFile = z.object({ tasks: z.array(z.string()) });
const AgentsSuiteFile = SuiteFile.extend({
  configurations: z.array(
    z.object({
      name: z.string(),
      workers: z.array(
        z.object({ harness: z.object({ type: z.string() }).optional() }),
      ),
    }),
  ),
});
const ProviderFile = z.object({
  provider: z.record(
    z.string(),
    z.object({ options: z.record(z.string(), z.string()) }),
  ),
});

function pinned(task: string): string {
  const data = TaskFile.parse(
    parse(readFileSync(join(SUITE, "tasks", `${task}.yaml`), "utf8")),
  );
  const ref = data.startingRepoRefs[0] ?? "";
  expect(ref.startsWith(`github.com:${FIXTURE_KEY}@`)).toBe(true);
  return ref.slice(ref.lastIndexOf("@") + 1);
}

describe("examples/bench fixture", () => {
  const repo = useFixtureRepo();

  it("reproduces the SHAs pinned by the suite on any machine", () => {
    const suite = SuiteFile.parse(
      parse(readFileSync(join(SUITE, "suite.yaml"), "utf8")),
    );
    expect(suite.tasks).toEqual([
      "fix-median",
      "add-word-count",
      "extract-discount",
    ]);
    for (const task of suite.tasks)
      expect(repo.shas[task], task).toBe(pinned(task));
    expect(Object.keys(repo.shas)).toEqual(["base", ...suite.tasks]);
  });

  it("starts each task in the state its prompt describes", () => {
    const run = (commit: string, file: string): number | null => {
      execFileSync("git", ["checkout", "-q", "--detach", commit], {
        cwd: repo.dir,
      });
      return spawnSync(process.execPath, ["--test", file], {
        cwd: repo.dir,
        stdio: "pipe",
      }).status;
    };
    expect(
      run(defined(repo.shas["fix-median"]), "tasks/fix-median/median.test.mjs"),
    ).not.toBe(0);
    expect(
      run(
        defined(repo.shas["add-word-count"]),
        "tasks/add-word-count/text.test.mjs",
      ),
    ).not.toBe(0);
    expect(
      run(
        defined(repo.shas["extract-discount"]),
        "tasks/extract-discount/cart.test.mjs",
      ),
    ).toBe(0);
  });

  it("refuses a directory that is not empty", () => {
    const r = spawnSync(
      process.execPath,
      [join(BENCH_FACTORY, "..", "make-repo.mjs"), repo.dir],
      { encoding: "utf8" },
    );
    expect(r.status).not.toBe(0);
    expect(r.stderr).toContain("is not empty");
  });

  it("the agents suite runs the same task files as the fixture suite, on several agent and model combinations", () => {
    const agents = join(BENCH_FACTORY, "benchmarks", "agents");
    const suite = AgentsSuiteFile.parse(
      parse(readFileSync(join(agents, "suite.yaml"), "utf8")),
    );
    expect(suite.tasks).toEqual([
      "fix-median",
      "add-word-count",
      "extract-discount",
    ]);
    for (const task of suite.tasks) {
      expect(
        readFileSync(join(agents, "tasks", `${task}.yaml`), "utf8"),
        task,
      ).toBe(readFileSync(join(SUITE, "tasks", `${task}.yaml`), "utf8"));
    }
    expect(
      suite.configurations.map((c) => [
        c.name,
        c.workers[0]?.harness?.type ?? "default",
      ]),
    ).toEqual([
      ["claude-opus", "default"],
      ["claude-sonnet", "default"],
      ["qwen-local-opencode", "opencode"],
      ["openai-sol-codex", "codex"],
      ["openai-luna-codex", "codex"],
    ]);
    // The OpenCode provider file for the local server holds no machine path and no credential.
    const provider = ProviderFile.parse(
      JSON.parse(
        readFileSync(join(BENCH_FACTORY, "..", "opencode.splash.json"), "utf8"),
      ),
    );
    expect(provider.provider["splash"]?.options).toEqual({
      baseURL: "http://127.0.0.1:8000/v1",
    });
  });

  it("is a valid factory, x-ofs included", async () => {
    const { diagnostics, effective } = await validateFactory(BENCH_FACTORY);
    expect(diagnostics).toEqual([]);
    expect(effective?.workers["implementer"]?.harness).toEqual({
      type: "claude-code",
      model: "claude-haiku-4-5",
    });
  });
});

describe("benchmark checkout isolation", () => {
  const first = useFixtureRepo();
  const second = useFixtureRepo();

  it("keeps working files and local refs private to each copy", () => {
    expect(first.shas).toEqual(second.shas);
    writeFileSync(join(first.dir, "marker"), "changed");
    execFileSync("git", ["branch", "private"], { cwd: first.dir });
    expect(existsSync(join(second.dir, "marker"))).toBe(false);
    expect(
      execFileSync("git", ["branch", "--list", "private"], {
        cwd: second.dir,
        encoding: "utf8",
      }),
    ).toBe("");
  });
});
