import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { taskWorkspacePath } from "../../src/exec/home.js";
import {
  cancelTask,
  InterventionError,
  retryTask,
} from "../../src/exec/interventions.js";
import { renderTrace } from "../../src/exec/log.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { Store } from "../../src/exec/store.js";
import {
  headCommit,
  type WorkspaceProvider,
} from "../../src/exec/workspace.js";
import { drive, useTempHome } from "./helpers.js";
import { sampleFactory, sampleScript } from "./sample.js";

const ctx = useTempHome();

/** Runs git in `cwd` as a test identity and returns its trimmed output. */
function git(cwd: string, ...args: string[]): string {
  return execFileSync(
    "git",
    [
      "-c",
      "user.name=ofs-test",
      "-c",
      "user.email=ofs-test@example.invalid",
      ...args,
    ],
    { cwd, encoding: "utf8" },
  ).trim();
}

describe("workspace HEAD", () => {
  it("reports no commit before the first commit and follows later changes", async () => {
    git(ctx.home, "init", "-q", "-b", "main");
    expect(await headCommit(ctx.home)).toBeNull();
    for (const message of ["first", "second"]) {
      git(
        ctx.home,
        "-c",
        "commit.gpgsign=false",
        "commit",
        "--allow-empty",
        "-qm",
        message,
      );
      expect(await headCommit(ctx.home)).toBe(
        git(ctx.home, "rev-parse", "HEAD"),
      );
    }
  });
});

describe("cancel and retry", () => {
  it("cancels a task waiting at a gate", async () => {
    const factory = sampleFactory(ctx.home);
    const store = Store.open(factory);
    const executor = new Executor({
      factory,
      store,
      driver: new FakeAgent(sampleScript()),
    });
    const task = executor.createTask("Add a --quiet flag.");
    await executor.run(task.id);
    cancelTask(store, task.id, {
      by: "owner",
      channel: "cli",
      reason: "Not needed any more.",
    });
    expect((await executor.run(task.id)).status).toBe("cancelled");
    expect(() => cancelTask(store, task.id, { by: "owner" })).toThrow(
      InterventionError,
    );
    const events = store.events(task.id);
    expect(events.at(-1)).toMatchObject({
      type: "task.cancelled",
      payload: { by: "owner", channel: "cli", reason: "Not needed any more." },
    });
    expect(rebuildTaskState(events)).toEqual(store.taskState(task.id));
    store.close();
  });

  it("stops a runner whose task was cancelled during a turn", async () => {
    const factory = sampleFactory(ctx.home);
    const store = Store.open(factory);
    let taskId = "";
    const agent = new FakeAgent(
      sampleScript([
        {
          kind: "stage",
          stage: "assess",
          reply: () => {
            cancelTask(store, taskId, { by: "owner" });
            return reply.done({ plan: "p", risk: "low" });
          },
        },
      ]),
    );
    const executor = new Executor({ factory, store, driver: agent });
    taskId = executor.createTask("Add a --quiet flag.").id;
    const outcome = await executor.run(taskId);
    expect(outcome.status).toBe("cancelled");
    // The step in flight was dropped: its turn never reached the log.
    expect(
      store
        .events(taskId)
        .some((e) => e.type === "turn.completed" && e.stage === "assess"),
    ).toBe(false);
    expect(rebuildTaskState(store.events(taskId))).toEqual(
      store.taskState(taskId),
    );
    store.close();
  });

  it("retries a task that ran out of attempts, from the failed step", async () => {
    const factory = sampleFactory(ctx.home);
    const store = Store.open(factory);
    let fixed = false;
    const agent = new FakeAgent(
      sampleScript([
        {
          kind: "stage",
          stage: "implement",
          reply: () =>
            reply.done(
              { summary: "s" },
              { files: { "change.txt": fixed ? "ready\n" : "draft\n" } },
            ),
        },
      ]),
    );
    const executor = new Executor({ factory, store, driver: agent });
    const task = executor.createTask("Add a --quiet flag.");
    expect((await executor.run(task.id)).status).toBe("failed");
    expect(() => retryTask(store, "t-nothere", { by: "owner" })).toThrow(
      /no task/,
    );
    fixed = true;
    retryTask(store, task.id, {
      by: "owner",
      channel: "cli",
      note: "The template was fixed.",
    });
    expect(store.getTask(task.id)?.status).toBe("queued");
    expect(store.getTask(task.id)?.failureReason).toBeUndefined();
    const { outcome } = await drive(executor, task.id, [
      { gate: "go_live", choice: "ship" },
    ]);
    expect(outcome.status).toBe("completed");
    const retried = agent.calls
      .filter((c) => c.meta.stage === "implement")
      .at(3);
    expect(retried?.meta.attempt).toBe(1); // fresh attempt budget
    expect(retried?.prompt).toContain("check content failed"); // with the feedback it would have got
    const events = store.events(task.id);
    expect(rebuildTaskState(events)).toEqual(store.taskState(task.id));
    expect(renderTrace(events)).toContain(
      'task retried by owner via cli: "The template was fixed."',
    );
    expect(() => retryTask(store, task.id, { by: "owner" })).toThrow(
      /only a failed or cancelled task/,
    );
    store.close();
  });

  it("retries a task that hit a visit limit by allowing one more visit", async () => {
    const factory = sampleFactory(ctx.home);
    const store = Store.open(factory);
    let approve = false;
    const agent = new FakeAgent(
      sampleScript([
        {
          kind: "stage",
          stage: "review",
          reply: () =>
            reply.done({ verdict: approve ? "approved" : "changes requested" }),
        },
        {
          kind: "edge",
          stage: "review",
          reply: (t) => reply.edge(t.prompt.includes('"approved"') ? 2 : 1),
        },
      ]),
    );
    const executor = new Executor({ factory, store, driver: agent });
    const task = executor.createTask("Add a --quiet flag.");
    const failed = await executor.run(task.id);
    expect(failed.failureReason).toMatch(/maxVisits 3/);
    approve = true;
    retryTask(store, task.id, { by: "owner" });
    const { outcome } = await drive(executor, task.id, [
      { gate: "go_live", choice: "ship" },
    ]);
    expect(outcome.status).toBe("completed");
    expect(store.visits(task.id)["review"]).toBe(4);
    store.close();
  });
});

describe("runtime records", () => {
  it("logs permission decisions, usage and sessions from turn results", async () => {
    const factory = sampleFactory(ctx.home);
    const store = Store.open(factory);
    const agent = new FakeAgent(
      sampleScript([
        {
          kind: "stage",
          stage: "implement",
          reply: reply.done(
            { summary: "s" },
            {
              files: { "change.txt": "ready\n" },
              usage: { inputTokens: 1200, outputTokens: 300, costUsd: 0.01 },
              toolCalls: [
                {
                  kind: "execute",
                  title: "Run tests",
                  command: "npm test",
                  permission: "allowed",
                  status: "completed",
                },
                {
                  kind: "execute",
                  title: "Push",
                  command: "git push",
                  permission: "denied",
                  status: "failed",
                },
                { kind: "read", title: "Read file", status: "completed" },
              ],
            },
          ),
        },
      ]),
      { sessions: store.sessions },
    );
    const executor = new Executor({ factory, store, driver: agent });
    const task = executor.createTask("Add a --quiet flag.");
    await executor.run(task.id);
    const events = store.events(task.id);
    const permissions = events
      .filter((e) => e.type === "permission.decided")
      .map((e) => e.payload);
    expect(permissions).toEqual([
      {
        tool: "Run tests",
        toolKind: "execute",
        command: "npm test",
        decision: "allowed",
      },
      {
        tool: "Push",
        toolKind: "execute",
        command: "git push",
        decision: "denied",
      },
    ]);
    const turn = events.find(
      (e) => e.type === "turn.completed" && e.stage === "implement",
    );
    expect(turn?.payload).toMatchObject({
      usage: { inputTokens: 1200, outputTokens: 300, costUsd: 0.01 },
      toolCalls: 3,
    });
    const sessions = events.filter((e) => e.type === "session.started");
    expect(sessions.map((e) => e.worker)).toEqual([
      "foreman",
      "builder",
      "critic",
    ]);
    expect(
      sessions[0]?.type === "session.started" && sessions[0].payload.sessionId,
    ).toMatch(/^fake-/);
    store.close();
  });

  it("logs a driver error and leaves the task where it was", async () => {
    const factory = sampleFactory(ctx.home);
    const store = Store.open(factory);
    let broken = true;
    const script = sampleScript();
    const executor = new Executor({
      factory,
      store,
      driver: new FakeAgent((t) => {
        if (broken && t.meta.stage === "review")
          throw new Error("adapter exited with code 1");
        return script(t);
      }),
    });
    const task = executor.createTask("Add a --quiet flag.");
    await expect(executor.run(task.id)).rejects.toThrow(
      "adapter exited with code 1",
    );
    expect(store.getTask(task.id)?.status).toBe("running");
    expect(store.events(task.id).at(-1)).toMatchObject({
      type: "error",
      payload: { during: "turn", message: "adapter exited with code 1" },
    });
    expect(store.leaseOwner(task.id)).toBeUndefined();
    broken = false;
    expect((await executor.run(task.id)).status).toBe("waiting_gate");
    store.close();
  });

  it("records the HEAD commit at stage start and end in a git workspace", async () => {
    const factory = sampleFactory(ctx.home);
    const store = Store.open(factory);
    let base = "";
    const workspaces: WorkspaceProvider = {
      async prepare(request) {
        const cwd = taskWorkspacePath(request.paths, request.taskId);
        mkdirSync(cwd, { recursive: true });
        if (!base) {
          git(cwd, "init", "-q");
          git(cwd, "commit", "-q", "--allow-empty", "-m", "base");
          base = git(cwd, "rev-parse", "HEAD");
        }
        return { cwd, git: true, baseCommit: base };
      },
    };
    const executor = new Executor({
      factory,
      store,
      driver: new FakeAgent(sampleScript()),
      workspaces,
    });
    const task = executor.createTask("Add a --quiet flag.");
    await executor.run(task.id);
    const started = store
      .events(task.id)
      .filter((e) => e.type === "stage.started");
    const ended = store.events(task.id).filter((e) => e.type === "stage.ended");
    expect(started.length).toBeGreaterThan(0);
    for (const e of started)
      expect(e.payload).toMatchObject({ headCommit: base, baseCommit: base });
    for (const e of ended)
      expect(e.payload).toMatchObject({ headCommit: base });
    store.close();
  });
});
