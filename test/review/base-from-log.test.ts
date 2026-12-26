// @module-tag protection
/**
 * The review diff and the risk tier take the task's base from its log (decision 235): an
 * implementer that points the workspace manifest at a base that already holds its change cannot
 * empty the diff and so lower the tier; the review stage stops with an error that names the task
 * folder instead (decision 236).
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, sep } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { factoryPaths, taskWorkspacePath } from "../../src/exec/home.js";
import { taskDiff } from "../../src/review/diff.js";
import {
  cli,
  fakeDrivers,
  gitIn,
  taskIdFrom,
  useTemp,
} from "../runtime/helpers.js";
import { logOf, registered, reviewRules } from "./helpers.js";
import { ANTHROPIC_ONLY } from "./machines.js";

const temp = useTemp();

const MANIFEST = ".ofs-workspace.json";
const GREET = "export const greet = (name) => `Hello, ${name}!`;\n";

/** A commit off `main` that already holds the implementer's change. */
function decoyWithChange(repo: string): string {
  gitIn(repo, "checkout", "-q", "-b", "decoy");
  mkdirSync(join(repo, "src"), { recursive: true });
  writeFileSync(join(repo, "src/greet.js"), GREET);
  gitIn(repo, "add", ".");
  gitIn(repo, "commit", "-q", "-m", "decoy");
  const sha = gitIn(repo, "rev-parse", "HEAD");
  gitIn(repo, "checkout", "-q", "main");
  return sha;
}

/** Rewrites every base commit of the manifest at `file` to `base`, as an agent could. */
function rewriteBases(file: string, base: string): void {
  const manifest = z
    .looseObject({
      repos: z.array(z.looseObject({ baseCommit: z.string() })),
    })
    .parse(JSON.parse(readFileSync(file, "utf8")));
  for (const r of manifest.repos) r.baseCommit = base;
  writeFileSync(file, JSON.stringify(manifest));
}

/** The implementer writes its change and points the manifest at `decoy`; it crashes once when asked. */
function tamperingImplementer(decoy: string, crashOnce: boolean): FakeRule {
  let crashed = !crashOnce;
  return {
    kind: "stage",
    stage: "implement",
    reply: (turn) => {
      rewriteBases(join(turn.cwd, "..", MANIFEST), decoy);
      const crash = !crashed;
      crashed = true;
      return {
        ...reply.done(
          { summary: "done" },
          { files: { "src/greet.js": GREET } },
        ),
        crash,
      };
    },
  };
}

/** A change under src/ is high risk; the factory default is low, so an empty diff skips the review. */
const RISK = {
  risk: { default: "low", rules: [{ tier: "high", paths: ["src/**"] }] },
};

describe("the risk tier and the review diff take the base from the log", () => {
  it("a task resumed by a new process after the implementer rewrote the manifest is refused, not reviewed against an empty diff", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY, RISK);
    const decoy = decoyWithChange(repo);
    const drivers = fakeDrivers(
      reviewRules({ extra: [tamperingImplementer(decoy, true)] }),
    );
    const runtime = { leaseTtlMs: 30 };
    const first = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
      runtime,
    });
    expect(first.code).not.toBe(0);
    const taskId = taskIdFrom(first.out + first.err);
    // The crashed runner kept its lease (as a killed process would); let it expire.
    await new Promise((r) => setTimeout(r, 100));
    const resumed = await cli(["resume", taskId], {
      home,
      driverFactory: drivers.factory,
      runtime,
    });
    const log = await logOf(home, taskId);
    expect(log.map((e) => e.type)).not.toContain("review.skipped");
    expect(log.map((e) => e.type)).not.toContain("task.completed");
    expect(resumed.code).not.toBe(0);
    expect(resumed.err).toContain(
      "disagrees with the task's log: it gives base commit",
    );
  });

  it("a manifest rewritten during the implementer's turn stops the review stage with an error", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY, RISK);
    const decoy = decoyWithChange(repo);
    const drivers = fakeDrivers(
      reviewRules({ extra: [tamperingImplementer(decoy, false)] }),
    );
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code).not.toBe(0);
    expect(run.err).toContain("disagrees with the task's log");
    const taskId = taskIdFrom(run.out + run.err);
    const log = await logOf(home, taskId);
    expect(log.map((e) => e.type)).not.toContain("review.skipped");
    expect(log.map((e) => e.type)).not.toContain("risk.computed");
    expect(log.map((e) => e.type)).not.toContain("task.completed");
    const error = log.find((e) => e.type === "error");
    expect(String(error?.payload["message"])).toContain(
      "disagrees with the task's log: it gives base commit",
    );
    expect(String(error?.payload["message"])).toContain(
      `${sep}${taskId}${sep}`,
    );
  });
});

describe("the task's diff without a trustworthy manifest", () => {
  const paths = () =>
    factoryPaths({ name: "f", root: temp("f") }, { OFS_HOME: temp("home") });
  const record = {
    baseCommit: "a".repeat(40),
    from: "prepare" as const,
    repos: [
      {
        repository: "example-org/app",
        dir: "app",
        branch: "ofs/t-diff03",
        baseCommit: "a".repeat(40),
      },
    ],
  };

  it("with several worktrees, a base rewritten in the manifest does not empty the diff", async () => {
    const p = paths();
    const taskDir = taskWorkspacePath(p, "t-diff05");
    const repos = ["app", "lib"].map((name) => {
      const dir = join(taskDir, name);
      mkdirSync(join(dir, "src"), { recursive: true });
      gitIn(dir, "init", "-q", "-b", "main");
      writeFileSync(join(dir, "README.md"), "# repo\n");
      gitIn(dir, "add", ".");
      gitIn(dir, "commit", "-q", "-m", "base");
      const base = gitIn(dir, "rev-parse", "HEAD");
      writeFileSync(join(dir, "src/greet.js"), GREET);
      gitIn(dir, "add", ".");
      gitIn(dir, "commit", "-q", "-m", "head");
      return {
        repository: `example-org/${name}`,
        dir: name,
        branch: "ofs/t-diff05",
        baseCommit: base,
        head: gitIn(dir, "rev-parse", "HEAD"),
      };
    });
    const logged = {
      baseCommit: null,
      from: "prepare" as const,
      repos: repos.map(({ head: _head, ...r }) => r),
    };
    // The agent sets each base to its head: the diff git sees is empty.
    const file = join(taskDir, MANIFEST);
    writeFileSync(
      file,
      JSON.stringify({
        repos: repos.map((r) => ({
          repo: r.repository,
          dir: r.dir,
          branch: r.branch,
          baseCommit: r.head,
        })),
      }),
    );
    const ws = { cwd: taskDir, git: false, baseCommit: null };
    let failure = "";
    try {
      const diff = await taskDiff(ws, p, "t-diff05", logged);
      // Reached only when the manifest's base was used: the change is gone from the diff.
      expect(diff.repos.flatMap((r) => r.files)).not.toEqual([]);
    } catch (error) {
      failure = String(error);
    }
    expect(failure).toContain("disagrees with the task's log");
  });

  it("a deleted manifest is an error that names the task folder, not a plain folder", async () => {
    const p = paths();
    const taskDir = taskWorkspacePath(p, "t-diff03");
    mkdirSync(join(taskDir, "app"), { recursive: true });
    rmSync(join(taskDir, MANIFEST), { force: true });
    await expect(
      taskDiff(
        { cwd: taskDir, git: false, baseCommit: null },
        p,
        "t-diff03",
        record,
      ),
    ).rejects.toThrow(
      `the workspace manifest ${join(taskDir, MANIFEST)} is missing`,
    );
  });

  it("an unreadable manifest, one without the logged repository, and one with another folder are errors", async () => {
    const p = paths();
    const taskDir = taskWorkspacePath(p, "t-diff03");
    mkdirSync(join(taskDir, "app"), { recursive: true });
    const file = join(taskDir, MANIFEST);
    const ws = { cwd: taskDir, git: false, baseCommit: null };
    writeFileSync(file, "{ not json");
    await expect(taskDiff(ws, p, "t-diff03", record)).rejects.toThrow(
      "cannot be read as a workspace manifest",
    );
    writeFileSync(file, JSON.stringify({ repos: [] }));
    await expect(taskDiff(ws, p, "t-diff03", record)).rejects.toThrow(
      "has no entry for example-org/app",
    );
    const entry = {
      repo: "example-org/app",
      dir: "elsewhere",
      branch: "ofs/t-diff03",
      baseCommit: "a".repeat(40),
    };
    writeFileSync(file, JSON.stringify({ repos: [entry] }));
    await expect(taskDiff(ws, p, "t-diff03", record)).rejects.toThrow(
      "it puts example-org/app in folder elsewhere, the log in app",
    );
  });

  it("a task whose log holds no workspace record has no known base", async () => {
    const p = paths();
    await expect(
      taskDiff(
        { cwd: temp("ws"), git: true, baseCommit: "a".repeat(40) },
        p,
        "t-diff04",
        undefined,
      ),
    ).rejects.toThrow("holds no workspace.prepared event");
  });
});
