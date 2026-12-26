// @module-tag protection
/**
 * Turns that may not change files, through the whole runtime (registry, git worktree, executor,
 * CLI) with the fake agent: the permission rules of the turn's kind with the policy the runtime
 * built (283, 284), and the guard by result for an agent that changes files
 * without asking (285 to 287).
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { stringify } from "yaml";
import { describe, expect, it } from "vitest";
import {
  FakeAgent,
  scriptTable,
  type FakeRule,
} from "../../src/exec/fake-agent.js";
import type { JsonObject, TurnRequest } from "../../src/model/types.js";
import type { DriverFactory } from "../../src/runtime/runtime.js";
import {
  cli,
  gitIn,
  makeRepo,
  taskIdFrom,
  useTemp,
} from "../runtime/helpers.js";
import {
  logOf,
  reviewRules,
  writeReviewFactory,
  type LogEvent,
  type ReviewFactorySpec,
  APPROVED,
} from "./helpers.js";
import { ANTHROPIC_ONLY } from "./machines.js";

const temp = useTemp();

const GREET = "export const greet = (name) => `Hello, ${name}!`;\n";

/** A home whose machine config holds the roles and `config`, with the review factory registered. */
async function setup(
  config: JsonObject = {},
  spec: ReviewFactorySpec = {},
): Promise<{ home: string; repo: string }> {
  const home = temp("home");
  writeFileSync(
    join(home, "config.yaml"),
    stringify({ roles: ANTHROPIC_ONLY, ...config }),
  );
  const factory = writeReviewFactory(temp("factory"), spec);
  const repo = makeRepo(
    join(temp("app"), "app"),
    "git@github.com:example-test/app.git",
  );
  const reg = await cli(
    ["register", factory, "--checkout", `example-test/app=${repo}`],
    { home },
  );
  expect(reg.code, reg.err + reg.out).toBe(0);
  return { home, repo };
}

/** The driver factory of a run, and every turn its fake agents were asked. */
interface PolicyDrivers {
  factory: DriverFactory;
  calls: () => TurnRequest[];
}

/** Fake agents that decide `asks` with the policy the runtime built for the factory. */
function drivers(rules: FakeRule[]): PolicyDrivers {
  const agents: FakeAgent[] = [];
  return {
    factory: (ctx) => {
      const agent = new FakeAgent(scriptTable(rules), {
        sessions: ctx.sessions,
        policy: ctx.policy,
      });
      agents.push(agent);
      return agent;
    },
    calls: () => agents.flatMap((a) => a.calls),
  };
}

/** Each `permission.decided`, after the `turn.completed` (kind and stage) it belongs to. */
function decisions(log: LogEvent[]): string[] {
  const out: string[] = [];
  let turn = "";
  for (const e of log) {
    if (e.type === "turn.completed")
      turn = `${String(e.payload["kind"])} ${e.stage ?? ""}`;
    if (e.type === "permission.decided")
      out.push(
        `${turn}: ${String(e.payload["toolKind"])} ${String(e.payload["decision"])}`,
      );
  }
  return out;
}

const EDIT = [{ kind: "edit", path: "src/greet.js" }];

describe("the permission rules of a turn's kind, through the runtime", () => {
  it("a review builds a copy in the task's scratch folder and changes nothing of the task", async () => {
    const { home, repo } = await setup();
    const d = drivers([
      {
        kind: "stage",
        stage: "review",
        reply: ({ scratch = "" }) => {
          const copy = join(scratch, "greet.js");
          writeFileSync(copy, "// measured\n");
          return {
            result: { status: "done", outputs: APPROVED },
            asks: [{ kind: "edit", path: copy }, ...EDIT],
          };
        },
      },
      ...reviewRules(),
    ]);
    const opts = { home, cwd: repo, driverFactory: d.factory };
    const run = await cli(["run", "Add a greeting"], opts);
    expect(run.code, run.err + run.out).toBe(0);
    const log = await logOf(home, taskIdFrom(run.out));
    expect(decisions(log)).toEqual([
      "stage review: edit allowed",
      "stage review: edit denied",
    ]);
    expect(log.map((e) => e.type)).not.toContain("turn.changes_undone");
    const last = log.findLast((e) => e.type === "permission.decided");
    const { scratch } = d.calls().find((c) => c.review === true) ?? {};
    expect(last?.payload["reason"]).toContain(`scratch folder is ${scratch}`);
  });

  it("an edge turn's edit and a review's edit are refused, a stage's edit is allowed, even under an override that allows everything", async () => {
    const { home, repo } = await setup({
      permissions: {
        mode: "replace",
        default: "allow",
        rules: [{ action: "allow" }],
      },
    });
    const d = drivers([
      {
        kind: "stage",
        stage: "implement",
        reply: {
          result: { status: "done", outputs: { summary: "done" } },
          files: { "src/greet.js": GREET },
          asks: EDIT,
        },
      },
      {
        kind: "stage",
        stage: "review",
        reply: {
          result: {
            status: "done",
            outputs: APPROVED,
          },
          asks: EDIT,
        },
      },
      {
        kind: "edge",
        stage: "review",
        reply: { result: { edge: 2, reason: "approved" }, asks: EDIT },
      },
    ]);
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: d.factory,
    });
    expect(run.code, run.err).toBe(0);
    const log = await logOf(home, taskIdFrom(run.out));
    expect(decisions(log)).toEqual([
      "stage implement: edit allowed",
      "stage review: edit denied",
      "edge review: edit denied",
    ]);
    // The review turn was marked as one, the others not.
    expect(d.calls().map((c) => [c.kind, c.meta.stage, c.review])).toEqual([
      ["stage", "implement", undefined],
      ["stage", "review", true],
      ["edge", "review", undefined],
    ]);
  });
});

/** Where the fake agent saw the task's worktree. */
function worktreeOf(calls: TurnRequest[]): string {
  const cwd = calls[0]?.cwd;
  if (cwd === undefined) throw new Error("no turn ran");
  return cwd;
}

/** The status of the worktree in porcelain form, without ignored files. */
function statusOf(dir: string): string {
  return gitIn(dir, "status", "--porcelain", "--untracked-files=all");
}

describe("the guard by result: a turn that may not change files and changes them without asking", () => {
  it("an edge turn: logged with its patch, the worktree put back (an untracked file from before survives), the edge asked again", async () => {
    // `commit: off` keeps the implementer's file untracked, so the edge turn starts on a changed tree.
    const { home, repo } = await setup({}, { defaults: { commit: "off" } });
    let during = "";
    const d = drivers([
      ...reviewRules().filter((r) => r.kind !== "edge"),
      {
        kind: "edge",
        stage: "review",
        attempt: 1,
        reply: (t) => {
          during = statusOf(t.cwd);
          return {
            result: { edge: 2, reason: "I fixed it myself" },
            files: {
              "src/greet.js": "export const greet = () => 'changed';\n",
              "notes/scratch.txt": "a note\n",
              "README.md": null,
            },
          };
        },
      },
      { kind: "edge", stage: "review", reply: { result: { edge: 2 } } },
    ]);
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: d.factory,
    });
    expect(run.code, run.err).toBe(0);
    const worktree = worktreeOf(d.calls());
    expect(during).toBe("?? src/greet.js");
    // Put back exactly: the untracked file with its content, the deleted file, no new file.
    expect(statusOf(worktree)).toBe("?? src/greet.js");
    expect(readFileSync(join(worktree, "src/greet.js"), "utf8")).toBe(GREET);
    expect(existsSync(join(worktree, "README.md"))).toBe(true);
    expect(existsSync(join(worktree, "notes"))).toBe(false);

    const log = await logOf(home, taskIdFrom(run.out));
    const undone = log.filter((e) => e.type === "turn.changes_undone");
    expect(undone).toHaveLength(1);
    const event = undone[0];
    expect(event).toMatchObject({
      stage: "review",
      worker: "foreman",
      payload: {
        kind: "edge",
        review: false,
        attempt: 1,
        interrupted: false,
        trees: [
          {
            repository: "example-test/app",
            files: ["README.md", "notes/scratch.txt", "src/greet.js"],
            fileCount: 3,
          },
        ],
      },
    });
    expect(event?.adapter).toBeDefined();
    // The patch is kept as a blob; its excerpt holds the lines the turn wrote.
    expect(JSON.stringify(event?.payload["trees"])).toContain("+a note");
    // The edge was asked again, told why; the choice of the first answer was not followed.
    const rejected = log.find((e) => e.type === "edge.rejected");
    expect(String(rejected?.payload["reason"])).toContain(
      "a turn that picks the next stage does not change files",
    );
    expect(
      d
        .calls()
        .filter((c) => c.kind === "edge")
        .map((c) => c.meta.attempt),
    ).toEqual([1, 2]);
  });

  it("a review stage's turn: logged, put back, and its result rejected like a failed check", async () => {
    const { home, repo } = await setup();
    const d = drivers([
      {
        kind: "stage",
        stage: "review",
        attempt: 1,
        reply: {
          result: {
            status: "done",
            outputs: APPROVED,
          },
          files: { "src/greet.js": "export const greet = () => 'fixed';\n" },
        },
      },
      ...reviewRules(),
    ]);
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: d.factory,
    });
    expect(run.code, run.err).toBe(0);
    const worktree = worktreeOf(d.calls());
    expect(statusOf(worktree)).toBe("");
    expect(readFileSync(join(worktree, "src/greet.js"), "utf8")).toBe(GREET);
    const log = await logOf(home, taskIdFrom(run.out));
    expect(
      log
        .filter((e) => e.type === "turn.changes_undone")
        .map((e) => [e.stage, e.payload["kind"], e.payload["review"]]),
    ).toEqual([["review", "stage", true]]);
    const rejected = log.find(
      (e) => e.type === "output.rejected" && e.stage === "review",
    );
    expect(rejected?.payload).toMatchObject({ visit: 1, attempt: 1 });
    expect(String(rejected?.payload["reason"])).toContain(
      "The review was not accepted: your turn changed 1 file(s) (src/greet.js)",
    );
    // The second review turn is told what it did and that it was undone.
    const second = d
      .calls()
      .find((c) => c.meta.stage === "review" && c.meta.attempt === 2);
    expect(second?.prompt).toContain("put the worktree back");
    // Only the implementer's work was committed.
    expect(
      log.filter((e) => e.type === "workspace.committed").map((e) => e.stage),
    ).toEqual(["implement"]);
  });
});

describe("the guard by result: nothing changed, and a crash", () => {
  it("a turn that changes nothing logs nothing new", async () => {
    const { home, repo } = await setup();
    const d = drivers(reviewRules());
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: d.factory,
    });
    expect(run.code, run.err).toBe(0);
    const log = await logOf(home, taskIdFrom(run.out));
    expect(log.filter((e) => e.type === "turn.changes_undone")).toEqual([]);
    expect(log.filter((e) => e.type === "edge.rejected")).toEqual([]);
    expect(log.filter((e) => e.type === "output.rejected")).toEqual([]);
    // The guarded turns carry the worktree's state in `turn.started`; the stage turn does not.
    expect(
      log
        .filter((e) => e.type === "turn.started")
        .map((e) => [e.payload["kind"], e.payload["trees"] !== undefined]),
    ).toEqual([
      ["stage", false],
      ["stage", true],
      ["edge", true],
    ]);
  });

  it("a crash after the turn changed the worktree: the next run puts it back before the turn is asked again", async () => {
    const { home, repo } = await setup();
    let crashed = false;
    const agents: FakeAgent[] = [];
    const rules: FakeRule[] = [
      {
        kind: "edge",
        stage: "review",
        reply: () => {
          if (crashed) return { result: { edge: 2 } };
          crashed = true;
          return {
            result: { edge: 2 },
            files: { "src/greet.js": "export const greet = () => 'x';\n" },
            crash: true,
          };
        },
      },
      ...reviewRules(),
    ];
    const factory: DriverFactory = (ctx) => {
      const agent = new FakeAgent(scriptTable(rules), {
        sessions: ctx.sessions,
      });
      agents.push(agent);
      return agent;
    };
    const runtime = { leaseTtlMs: 30 };
    const first = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: factory,
      runtime,
    });
    expect(first.code).not.toBe(0);
    const taskId = taskIdFrom(first.out + first.err);
    const worktree = worktreeOf(agents.flatMap((a) => a.calls));
    // The crash left the edit in the worktree.
    expect(statusOf(worktree)).toBe("M src/greet.js");
    await new Promise((r) => setTimeout(r, 100));
    const resumed = await cli(["resume", taskId], {
      home,
      driverFactory: factory,
      runtime,
    });
    expect(resumed.code, resumed.err).toBe(0);
    expect(statusOf(worktree)).toBe("");
    expect(readFileSync(join(worktree, "src/greet.js"), "utf8")).toBe(GREET);
    const log = await logOf(home, taskId);
    expect(
      log
        .filter((e) => e.type === "turn.changes_undone")
        .map((e) => [e.payload["kind"], e.payload["interrupted"]]),
    ).toEqual([["edge", true]]);
    // Nothing of the crashed turn was committed.
    expect(
      log.filter((e) => e.type === "workspace.committed").map((e) => e.stage),
    ).toEqual(["implement"]);
  });
});

describe("the guard by result: HEAD, the branch and the index", () => {
  it("an edge turn that commits and switches branch: HEAD, the task branch and the files are put back", async () => {
    const { home, repo } = await setup();
    let before = { head: "", branch: "" };
    const d = drivers([
      ...reviewRules().filter((r) => r.kind !== "edge"),
      {
        kind: "edge",
        stage: "review",
        attempt: 1,
        reply: (t) => {
          before = {
            head: gitIn(t.cwd, "rev-parse", "HEAD"),
            branch: gitIn(t.cwd, "rev-parse", "--abbrev-ref", "HEAD"),
          };
          writeFileSync(join(t.cwd, "extra.txt"), "committed by the foreman\n");
          gitIn(t.cwd, "add", "-A");
          gitIn(t.cwd, "commit", "-q", "-m", "a commit of an edge turn");
          gitIn(t.cwd, "checkout", "-q", "-b", "elsewhere");
          return { result: { edge: 2 } };
        },
      },
      { kind: "edge", stage: "review", reply: { result: { edge: 2 } } },
    ]);
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: d.factory,
    });
    expect(run.code, run.err).toBe(0);
    const worktree = worktreeOf(d.calls());
    expect(gitIn(worktree, "rev-parse", "--abbrev-ref", "HEAD")).toBe(
      before.branch,
    );
    expect(gitIn(worktree, "rev-parse", "HEAD")).toBe(before.head);
    expect(gitIn(worktree, "rev-parse", before.branch)).toBe(before.head);
    expect(statusOf(worktree)).toBe("");
    expect(existsSync(join(worktree, "extra.txt"))).toBe(false);
    const log = await logOf(home, taskIdFrom(run.out));
    const event = log.find((e) => e.type === "turn.changes_undone");
    expect(event?.model).toBeDefined();
    expect(event?.payload["trees"]).toEqual([
      expect.objectContaining({
        headBefore: before.head,
        branchBefore: before.branch,
        branchAfter: "elsewhere",
        files: ["extra.txt"],
      }),
    ]);
  });

  it("an edge turn that only stages a file: the index is put back, the file stays untracked", async () => {
    const { home, repo } = await setup({}, { defaults: { commit: "off" } });
    const d = drivers([
      ...reviewRules().filter((r) => r.kind !== "edge"),
      {
        kind: "edge",
        stage: "review",
        attempt: 1,
        reply: (t) => {
          gitIn(t.cwd, "add", "src/greet.js");
          return { result: { edge: 2 } };
        },
      },
      { kind: "edge", stage: "review", reply: { result: { edge: 2 } } },
    ]);
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: d.factory,
    });
    expect(run.code, run.err).toBe(0);
    expect(statusOf(worktreeOf(d.calls()))).toBe("?? src/greet.js");
    const log = await logOf(home, taskIdFrom(run.out));
    expect(
      log
        .filter((e) => e.type === "turn.changes_undone")
        .map((e) => e.payload["trees"]),
    ).toEqual([[expect.objectContaining({ files: [], fileCount: 0 })]]);
    const rejected = log.find((e) => e.type === "edge.rejected");
    expect(String(rejected?.payload["reason"])).toContain(
      "your turn changed the worktree's index",
    );
  });
});
