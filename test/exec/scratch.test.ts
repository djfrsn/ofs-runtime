/**
 * The scratch folder of a task (docs/execution.md, "The scratch folder of a task"): made with the
 * workspace, the same one for every stage, visit and retry, out of what the task delivers, and
 * named to each conversation once. The scripted agent in a real git worktree or a plain folder.
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { commandEnv } from "../../src/exec/command-stage.js";
import { Executor } from "../../src/exec/executor.js";
import {
  FakeAgent,
  reply,
  scriptTable,
  type FakeRule,
} from "../../src/exec/fake-agent.js";
import { retryTask } from "../../src/exec/interventions.js";
import { openScratch } from "../../src/exec/scratch.js";
import { Store } from "../../src/exec/store.js";
import type { JsonObject, TurnRequest } from "../../src/model/types.js";
import { GitWorktreeWorkspaces } from "../../src/registry/worktrees.js";
import { copyRepo } from "../helpers/repo-template.js";
import { makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

const SHELL = process.platform === "win32" ? "cmd" : "sh";

const scratchOf = (turn: TurnRequest | undefined): string => {
  if (turn?.scratch === undefined) throw new Error("no turn with a scratch");
  return turn.scratch;
};

/** make -> check (read-only) -> measure (a command stage) -> end; check may go back to make. */
function start(
  rules: FakeRule[],
  options: { plain?: true; run?: string; repo?: string } = {},
) {
  const run: JsonObject = { shell: SHELL, command: options.run ?? "exit 0" };
  const factory = makeFactory({
    name: "scratch",
    root: join(ctx.home, "checkouts", "scratch"),
    workers: { foreman: { role: "foreman" }, maker: {}, checker: {} },
    blueprint: {
      worker: "foreman",
      start: "make",
      stages: {
        make: { worker: "maker", to: "check", x: { maxAttempts: 0 } },
        check: {
          worker: "checker",
          x: { readOnly: true },
          to: [
            { to: "make", when: "Again." },
            { to: "measure", when: "Good." },
          ],
        },
        measure: { worker: "foreman", x: { run }, to: "end" },
      },
    },
  });
  const store = Store.open(factory);
  const agent = new FakeAgent(scriptTable(rules), { sessions: store.sessions });
  const parts = { factory, store, driver: agent };
  let executor: Executor;
  if (options.plain) executor = new Executor(parts);
  else {
    factory.repositories = [
      { owner: "example-test", name: options.repo ?? "app" },
    ];
    const repo = join(ctx.home, "repo", "app");
    copyRepo(repo, { "value.txt": "1\n" });
    const workspaces = new GitWorktreeWorkspaces({ checkoutFor: () => repo });
    executor = new Executor({ ...parts, workspaces });
  }
  return { store, agent, executor, task: executor.createTask("Do it.") };
}

const done: FakeRule = { kind: "stage", reply: reply.done() };
const onwards: FakeRule = {
  kind: "edge",
  stage: "check",
  reply: reply.edge(2),
};
/** The check sends the task back once, then lets it go on. */
function oneMoreRound(): FakeRule {
  let rounds = 0;
  const next = () => reply.edge((rounds += 1) === 1 ? 1 : 2);
  return { kind: "edge", stage: "check", reply: next };
}

describe("the scratch folder of a task", () => {
  it("takes what a turn that may not change files writes, and the guard passes it (AC1)", async () => {
    const { store, agent, executor, task } = start([
      {
        kind: "stage",
        stage: "check",
        reply: (turn) => {
          const copy = join(scratchOf(turn), "old");
          execFileSync("git", ["clone", "-q", turn.cwd, copy]);
          writeFileSync(join(copy, "value.txt"), "measured\n");
          const asks = [
            { kind: "edit", path: join(copy, "value.txt") },
            { kind: "execute", command: "rm -rf $OFS_SCRATCH/none" },
            { kind: "edit", path: "value.txt" },
          ];
          return reply.done({}, { asks });
        },
      },
      onwards,
      done,
    ]);
    expect((await executor.run(task.id)).status).toBe("completed");
    const events = store.events(task.id);
    const decided = events.flatMap((e) =>
      e.type === "permission.decided" ? [e.payload.decision] : [],
    );
    expect(decided).toEqual(["allowed", "allowed", "denied"]);
    const types = events.map((e) => e.type);
    expect(types).not.toContain("turn.changes_undone");
    expect(types).not.toContain("workspace.committed");
    // Beside the worktree, in the task's workspace folder.
    const cwd = agent.calls[0]?.cwd ?? "";
    expect(scratchOf(agent.calls[0])).toBe(join(dirname(cwd), ".scratch"));
    expect(readFileSync(join(cwd, "value.txt"), "utf8")).toBe("1\n");
  });

  it("holds its files for a later stage, a later round and a retry (AC2)", async () => {
    const seen: string[][] = [];
    let broken = true;
    const { store, executor, task } = start([
      {
        kind: "stage",
        reply: (turn) => {
          const scratch = scratchOf(turn);
          seen.push(readdirSync(scratch).filter((name) => name !== "tmp"));
          const { stage, visit } = turn.meta;
          writeFileSync(join(scratch, `${stage}-${visit}`), "");
          const fails = broken && visit === 2;
          return fails ? reply.raw("no result") : reply.done();
        },
      },
      oneMoreRound(),
    ]);
    expect((await executor.run(task.id)).status).toBe("failed");
    broken = false;
    retryTask(store, task.id, { by: "owner" });
    expect((await executor.run(task.id)).status).toBe("completed");
    expect(seen).toEqual([
      [],
      ["make-1"],
      ["check-1", "make-1"],
      ["check-1", "make-1", "make-2"],
      ["check-1", "make-1", "make-2"],
    ]);
  });

  it("is told to each conversation once, and to no edge turn (AC6)", async () => {
    const { agent, executor, task } = start([oneMoreRound(), done]);
    expect((await executor.run(task.id)).status).toBe("completed");
    const names = (c: TurnRequest) =>
      c.prompt.includes(`scratch folder, \`${scratchOf(c)}\``);
    const stages = agent.calls.filter((c) => c.kind === "stage");
    expect(stages.map((c) => [c.meta.stage, names(c)])).toEqual([
      ["make", true],
      ["check", true],
      ["make", false],
      ["check", false],
    ]);
    expect(agent.calls.filter((c) => c.kind !== "stage" && names(c))).toEqual(
      [],
    );
    const first = stages[0]?.prompt;
    expect(first).toContain("It lasts until the task's workspace is removed");
    expect(first).toContain("nothing in it is committed or delivered");
  });

  it("is made again when an agent removed it", async () => {
    const { store, executor, task } = start([
      {
        kind: "stage",
        stage: "make",
        reply: (turn) => {
          rmSync(scratchOf(turn), { recursive: true });
          return reply.done();
        },
      },
      {
        kind: "stage",
        reply: (turn) => reply.done({ there: existsSync(scratchOf(turn)) }),
      },
      onwards,
    ]);
    expect((await executor.run(task.id)).status).toBe("completed");
    expect(store.outputs(task.id)["check"]?.outputs).toEqual({ there: true });
  });

  it("is outside the folder a plain-folder task delivers", async () => {
    const { store, agent, executor, task } = start([onwards, done], {
      plain: true,
    });
    expect((await executor.run(task.id)).status).toBe("completed");
    expect(readdirSync(agent.calls[0]?.cwd ?? "")).toEqual([]);
    expect(scratchOf(agent.calls[0])).toBe(
      openScratch(join(store.paths.dir, "scratch", task.id)),
    );
  });

  it("does not share its name with a repository's worktree", async () => {
    const { agent, executor, task } = start([onwards, done], {
      repo: ".scratch",
    });
    expect((await executor.run(task.id)).status).toBe("completed");
    const beside = dirname(scratchOf(agent.calls[0]));
    expect(agent.calls[0]?.cwd).toBe(join(beside, "example-test-.scratch"));
  });
});

describe("a command stage (AC4)", () => {
  it("has the folder, and its temporary folder lies in it", async () => {
    const { store, executor, task } = start([onwards, done], {
      run: `node -e "const fs=require('fs');fs.writeFileSync(require('os').tmpdir()+'/left.txt','x');fs.writeFileSync(process.env.OFS_OUTPUTS_FILE,JSON.stringify({scratch:process.env.OFS_SCRATCH}))"`,
    });
    const outcome = await executor.run(task.id);
    expect(outcome.failureReason).toBeUndefined();
    const scratch = openScratch(
      join(store.paths.workspaces, task.id, ".scratch"),
    );
    expect(store.outputs(task.id)["measure"]?.outputs).toEqual({ scratch });
    expect(readFileSync(join(scratch, "tmp", "left.txt"), "utf8")).toBe("x");
  });

  it("keeps a temporary folder its stage names, and never another scratch folder", () => {
    const scratch = join(ctx.home, "s");
    const made = commandEnv(
      {
        shell: "sh",
        command: "true",
        timeoutSeconds: 1,
        exitCodes: {},
        env: { TMPDIR: tmpdir(), OFS_SCRATCH: "/elsewhere" },
      },
      {
        taskId: "t-1",
        stage: "measure",
        branch: "",
        outputsFile: "out.json",
        visitStartedAt: undefined,
        outputs: {},
        scratch,
      },
    );
    expect(made).toMatchObject({
      env: { TMPDIR: tmpdir(), OFS_SCRATCH: scratch },
    });
  });
});
