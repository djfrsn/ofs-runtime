/**
 * Evidence collection on the cases the end-to-end proof tests do not reach: a proof whose
 * repository is not in the task, a setup command that fails, metrics without a number or a base,
 * artifacts that are missing, outside the checkout or not a file, and a command that times out.
 * Every one of them is a failed criterion with the reason, never a passed one.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Store } from "../../src/exec/store.js";
import { collectEvidence, type TaskRepo } from "../../src/proof/collect.js";
import type { FactoryProofSettings } from "../../src/proof/settings.js";
import type { PlanCriterion, Proof } from "../../src/proof/types.js";
import { copyGitFixture } from "../helpers/repo-template.js";
import { gitIn, makeRepo, useProofTemp } from "./helpers.js";

const t = useProofTemp();

/** A repository whose head commit adds `out/` (a folder) and `report.txt` to the base commit. */
function taskRepo(): TaskRepo {
  const dir = copyGitFixture(
    join(t.dir("repo"), "app"),
    "collect-branches",
    (seed) => {
      makeRepo(seed, { "value.txt": "1\n" });
      mkdirSync(join(seed, "out"));
      writeFileSync(join(seed, "out/keep.txt"), "kept\n");
      writeFileSync(join(seed, "report.txt"), "report\n");
      writeFileSync(join(seed, "value.txt"), "2\n");
      gitIn(seed, "add", ".");
      gitIn(seed, "commit", "-q", "-m", "head");
    },
  );
  return {
    repository: "example-org/app",
    dir,
    baseCommit: gitIn(dir, "rev-parse", "HEAD^"),
    headCommit: gitIn(dir, "rev-parse", "HEAD"),
  };
}

const NO_SETUP: FactoryProofSettings = {
  allowUnproven: false,
  mutation: false,
};

/** Collects evidence for one proof per criterion; returns `[status, reason]` per criterion. */
async function collect(
  proofs: Proof[],
  options: { repos?: TaskRepo[]; settings?: FactoryProofSettings } = {},
): Promise<Array<[string, string]>> {
  const store = Store.open(
    { name: "collect-factory", root: t.dir("factory") },
    { env: { OFS_HOME: t.home } },
  );
  try {
    const criteria: PlanCriterion[] = proofs.map((proof, i) => ({
      id: `c${i + 1}`,
      text: `criterion ${i + 1}`,
      proof,
    }));
    const result = await collectEvidence({
      store,
      taskId: "t-collect",
      stage: "implement",
      visit: 1,
      attempt: 1,
      planDigest: "digest",
      plan: { criteria },
      repos: options.repos ?? [taskRepo()],
      settings: options.settings ?? NO_SETUP,
      env: { PATH: process.env["PATH"] ?? "" },
    });
    return result.evidence.map((e) => [e.status, e.reason]);
  } finally {
    store.close();
  }
}

describe("where a proof runs", () => {
  it("a proof whose repository has no worktree in the task fails, naming the repository", async () => {
    expect(
      await collect([
        { type: "command", run: "true", repository: "example-org/other" },
      ]),
    ).toEqual([
      [
        "failed",
        "no git worktree of repository example-org/other in this task",
      ],
    ]);
  });

  it("a proof without a repository fails when the task has no worktree at all", async () => {
    expect(
      await collect([{ type: "command", run: "true" }], { repos: [] }),
    ).toEqual([
      [
        "failed",
        "no git worktree of repository (the only repository) in this task",
      ],
    ]);
  });
});

describe("a setup command that fails", () => {
  it("fails every kind of proof in the checkout it failed in, and never runs the proof", async () => {
    const setup = "false";
    const head = `the setup command (x-ofs.proof.setup) failed in the clean checkout of the head commit`;
    const base = head.replace("head commit", "base commit");
    expect(
      await collect(
        [
          { type: "command", run: "true" },
          { type: "test", run: "true", files: ["value.txt"] },
          { type: "metric", run: "echo 1", direction: "lower" },
          { type: "artifact", path: "report.txt", run: "true" },
        ],
        { settings: { ...NO_SETUP, setup } },
      ),
    ).toEqual([
      ["failed", head],
      ["failed", base],
      ["failed", head],
      ["failed", head],
    ]);
  });
});

describe("metrics", () => {
  it("a metric that prints no number on its last line fails", async () => {
    expect(
      await collect([{ type: "metric", run: "echo fast", direction: "lower" }]),
    ).toEqual([
      [
        "failed",
        "`echo fast` printed no number on its last line on the head commit",
      ],
    ]);
  });

  it("a higher-is-better metric below its bound fails", async () => {
    expect(
      await collect([
        { type: "metric", run: "echo 3", direction: "higher", bound: 5 },
      ]),
    ).toEqual([["failed", "the metric 3 is below the bound 5"]]);
  });

  it("a metric whose base cannot be measured passes on its head value alone, unless it must improve on the base", async () => {
    // node, so that sh and cmd.exe (Windows) run it alike: 7 when value.txt holds 2, else exit 1.
    const run = `node -e "if (require('fs').readFileSync('value.txt', 'utf8').trim() === '2') console.log(7); else process.exit(1)"`;
    expect(
      await collect([
        { type: "metric", run, direction: "higher", bound: 5 },
        { type: "metric", run, direction: "higher", minChange: 1 },
      ]),
    ).toEqual([
      ["passed", "the metric is 7"],
      ["failed", `\`${run}\` exited with code 1 on the base commit`],
    ]);
  });
});

describe("artifacts", () => {
  it("an artifact outside the checkout, missing, or a folder fails; one without a check command fails", async () => {
    expect(
      await collect([
        { type: "artifact", path: "../secret.txt", run: "true" },
        { type: "artifact", path: "missing.txt", run: "true" },
        { type: "artifact", path: "out", run: "true" },
        { type: "artifact", path: "report.txt" },
      ]),
    ).toEqual([
      ["failed", "../secret.txt is not in the head commit"],
      ["failed", "missing.txt is not in the head commit"],
      ["failed", "out is not a regular file"],
      ["failed", "`` exited with code 1"],
    ]);
  });
});

describe("a proof command that runs too long", () => {
  it("is killed after its timeout and fails as timed out", async () => {
    expect(
      await collect([{ type: "command", run: "sleep 5", timeoutSeconds: 1 }]),
    ).toEqual([["failed", "`sleep 5` timed out on the head commit"]]);
  });
});
