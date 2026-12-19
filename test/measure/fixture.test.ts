import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { validateFactory } from "../../src/load/index.js";
import { BENCH_FACTORY, FIXTURE_KEY, useFixtureRepo } from "./helpers.js";

const SUITE = join(BENCH_FACTORY, "benchmarks", "fixture");

function pinned(task: string): string {
  const data = parse(
    readFileSync(join(SUITE, "tasks", `${task}.yaml`), "utf8"),
  ) as { startingRepoRefs: string[] };
  const ref = data.startingRepoRefs[0] ?? "";
  expect(ref.startsWith(`github.com:${FIXTURE_KEY}@`)).toBe(true);
  return ref.slice(ref.lastIndexOf("@") + 1);
}

describe("examples/bench fixture", () => {
  const repo = useFixtureRepo();

  it("reproduces the SHAs pinned by the suite on any machine", () => {
    const suite = parse(readFileSync(join(SUITE, "suite.yaml"), "utf8")) as {
      tasks: string[];
    };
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
      run(
        repo.shas["fix-median"] as string,
        "tasks/fix-median/median.test.mjs",
      ),
    ).not.toBe(0);
    expect(
      run(
        repo.shas["add-word-count"] as string,
        "tasks/add-word-count/text.test.mjs",
      ),
    ).not.toBe(0);
    expect(
      run(
        repo.shas["extract-discount"] as string,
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
    const suite = parse(readFileSync(join(agents, "suite.yaml"), "utf8")) as {
      tasks: string[];
      configurations: Array<{
        name: string;
        workers: Array<{
          model?: string;
          harness?: { type: string; model: string };
        }>;
      }>;
    };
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
    const provider = JSON.parse(
      readFileSync(join(BENCH_FACTORY, "..", "opencode.splash.json"), "utf8"),
    ) as { provider: Record<string, { options: Record<string, string> }> };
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
