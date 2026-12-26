// @module-tag protection
/**
 * A leaf stage declared read-only (`x-ofs.readOnly`, docs/execution.md): its turn is refused the
 * tools that change files, a change it makes without asking is undone and its result rejected like
 * a failed check, and the next attempt is told why. The stage after it makes the change.
 *
 * Deterministic: the scripted agent in a real git worktree of a throwaway repository, with the
 * runtime's own permission policy. No model and nothing outside this machine.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  newEvent,
  type OfsEvent,
  type PayloadMap,
} from "../../src/exec/events.js";
import { factoryDefaults, stageSettings } from "../../src/exec/config.js";
import { Executor } from "../../src/exec/executor.js";
import {
  FakeAgent,
  type FakeReply,
  reply,
  scriptTable,
} from "../../src/exec/fake-agent.js";
import { rootRunId } from "../../src/exec/ids.js";
import { writeMessage } from "../../src/exec/message-send.js";
import { Store } from "../../src/exec/store.js";
import { GitWorktreeWorkspaces } from "../../src/registry/worktrees.js";
import { makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

const GIT = [
  "-c",
  "user.name=ofs-test",
  "-c",
  "user.email=ofs-test@example.invalid",
  "-c",
  "commit.gpgsign=false",
];

function git(dir: string, ...args: string[]): string {
  return execFileSync("git", [...GIT, ...args], {
    cwd: dir,
    encoding: "utf8",
    stdio: "pipe",
  }).trim();
}

/** A repository with one commit, as the task's worktree is cut from. */
function makeRepo(dir: string): string {
  mkdirSync(dir, { recursive: true });
  git(dir, "init", "-q", "-b", "main");
  writeFileSync(join(dir, "value.txt"), "1\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "initial");
  return dir;
}

/** foreman -> plan (read-only) -> change (an ordinary stage) -> end. */
function factory(root: string) {
  const effective = makeFactory({
    name: "read-only",
    root,
    workers: { foreman: { role: "foreman" }, planner: {}, maker: {} },
    blueprint: {
      worker: "foreman",
      start: "plan",
      stages: {
        plan: {
          worker: "planner",
          prompt: "Write the plan. Change no file.",
          outputs: "The plan.",
          x: { readOnly: true },
          to: "change",
        },
        change: {
          worker: "maker",
          prompt: "Make the change the plan describes.",
          outputs: "A summary.",
          to: "end",
        },
      },
    },
  });
  effective.repositories = [{ owner: "example-test", name: "app" }];
  return effective;
}

/** The worktree of the one task, as the workspace provider lays it out. */
function worktreeOf(store: Store, taskId: string): string {
  return join(store.paths.workspaces, taskId, "app");
}

describe("a stage declared read-only", () => {
  it("is refused its edit, has the change it made anyway undone, and is asked again", async () => {
    const repo = makeRepo(join(ctx.home, "repo", "app"));
    const effective = factory(join(ctx.home, "checkouts", "read-only"));
    // The temp home closes every store the test opened and is removed afterwards.
    const store = Store.open(effective);
    const agent = new FakeAgent(
      scriptTable([
        {
          kind: "stage",
          stage: "plan",
          attempt: 1,
          // The planner changes a file and asks to edit another one.
          reply: {
            ...reply.done({ plan: "I did it myself" }),
            files: { "value.txt": "2\n", "notes.txt": "a note\n" },
            asks: [{ kind: "edit", path: "value.txt" }],
          },
        },
        { kind: "stage", stage: "plan", reply: reply.done({ plan: "plan b" }) },
        {
          kind: "stage",
          stage: "change",
          reply: reply.done(
            { summary: "value is 2" },
            { files: { "value.txt": "2\n" } },
          ),
        },
      ]),
      { sessions: store.sessions },
    );
    const executor = new Executor({
      factory: effective,
      store,
      driver: agent,
      workspaces: new GitWorktreeWorkspaces({ checkoutFor: () => repo }),
    });
    const task = executor.createTask("Make value.txt hold 2.");
    const outcome = await executor.run(task.id);
    expect(outcome.failureReason).toBeUndefined();
    expect(outcome.status).toBe("completed");
    const events = store.events(task.id);

    // The driver refused the edit it asked for, by the rules of the turn's kind.
    expect(
      events.flatMap((e) =>
        e.type === "permission.decided"
          ? [[e.stage, e.payload.toolKind, e.payload.decision]]
          : [],
      ),
    ).toEqual([["plan", "edit", "denied"]]);

    // What it changed without asking was logged with its patch and undone.
    const undone = events.filter((e) => e.type === "turn.changes_undone");
    expect(undone).toHaveLength(1);
    expect(undone[0]).toMatchObject({
      stage: "plan",
      payload: {
        kind: "stage",
        review: false,
        readOnly: true,
        attempt: 1,
        interrupted: false,
        trees: [{ files: ["notes.txt", "value.txt"], fileCount: 2 }],
      },
    });

    // The result was rejected like a failed check, with the reason the next attempt is told.
    const rejected = events.find(
      (e) => e.type === "output.rejected" && e.stage === "plan",
    );
    expect(
      rejected?.type === "output.rejected" ? rejected.payload.reason : "",
    ).toContain("This stage is declared read-only (x-ofs.readOnly)");
    expect(
      agent.calls
        .filter((c) => c.meta.stage === "plan")
        .map((c) => [c.meta.attempt, c.readOnly]),
    ).toEqual([
      [1, true],
      [2, true],
    ]);
    // The second attempt was told what it changed and that it was put back.
    const second = agent.calls.find(
      (c) => c.meta.stage === "plan" && c.meta.attempt === 2,
    );
    expect(second?.prompt).toContain("put the worktree back");

    // Nothing of the planner's reached the commit: the stage after it made the change.
    const worktree = worktreeOf(store, task.id);
    expect(committedStages(events)).toEqual(["change"]);
    expect(existsSync(join(worktree, "notes.txt"))).toBe(false);
    expect(git(worktree, "show", "HEAD:value.txt")).toBe("2");
    expect(git(worktree, "log", "--format=%s")).toContain("ofs: change");
  });
});

describe("a stage declared read-only, beside the other rules of a stage", () => {
  // The extra turn a person's message causes takes the place of the rejection, so its prompt has
  // to carry what the rejection would have said, or the agent believes its change is there.
  it("is told that its change was undone when a person's message comes first", async () => {
    const repo = makeRepo(join(ctx.home, "repo", "app"));
    const effective = factory(join(ctx.home, "checkouts", "read-only"));
    const store = Store.open(effective);
    const agent = new FakeAgent(
      scriptTable([
        {
          kind: "stage",
          stage: "plan",
          reply: (t) => {
            if (t.prompt.startsWith("# A message from a person"))
              return reply.done({ plan: "plan b" });
            writeMessage(store, t.taskId, { text: "Go on." }, { by: "human" });
            return reply.done(
              { plan: "I did it myself" },
              { files: { "value.txt": "2\n" } },
            );
          },
        },
        { kind: "stage", stage: "change", reply: reply.done() },
      ]),
      { sessions: store.sessions },
    );
    const executor = new Executor({
      factory: effective,
      store,
      driver: agent,
      workspaces: new GitWorktreeWorkspaces({ checkoutFor: () => repo }),
    });
    const task = executor.createTask("Make value.txt hold 2.");
    expect((await executor.run(task.id)).status).toBe("completed");
    const planned = agent.calls.filter((c) => c.meta.stage === "plan");
    expect(planned.map((c) => c.meta.attempt)).toEqual([1, 1]);
    expect(planned[1]?.prompt).toContain("Go on.");
    expect(planned[1]?.prompt).toContain("put the worktree back");
  });

  // A small model's turn is none of the task's own: it may end after the one that was cut.
  it.each(["title", "branch"] as const)(
    "has the change of a turn that died undone, also when a turn of kind %s ended after it",
    async (kind) => {
      const repo = makeRepo(join(ctx.home, "repo", "app"));
      const effective = factory(join(ctx.home, "checkouts", "read-only"));
      let offset = 0;
      const store = Store.open(effective, { now: () => Date.now() + offset });
      const run = (plan: FakeReply) =>
        new Executor({
          factory: effective,
          store,
          driver: new FakeAgent(
            scriptTable([
              { kind: "stage", stage: "plan", reply: plan },
              { kind: "stage", stage: "change", reply: reply.done() },
            ]),
            { sessions: store.sessions },
          ),
          workspaces: new GitWorktreeWorkspaces({ checkoutFor: () => repo }),
        });
      const files = { "notes.txt": "a note\n" };
      const first = run({ files, crash: true });
      const { id } = first.createTask("Make value.txt hold 2.");
      await expect(first.run(id)).rejects.toThrow("crashed");
      const small: PayloadMap["turn.completed"] = {
        kind,
        sessionKey: `${id}:${kind}:n-1`,
        attempt: 1,
        prompt: store.putText("a request"),
        reply: store.putText("an answer"),
        toolCalls: 0,
      };
      store.append(id, [newEvent("turn.completed", small)], {
        runId: rootRunId(id),
      });
      offset += 10 * 60_000; // later than the dead runner's lease
      await run(reply.done({ plan: "plan b" })).run(id);
      expect(store.eventsOf(id, ["turn.changes_undone"])).toMatchObject([
        { payload: { interrupted: true, trees: [{ files: ["notes.txt"] }] } },
      ]);
    },
  );

  it("changes nothing beside x-ofs.review or x-ofs.deliver, whose turns are held already", () => {
    const effective = factory(join(ctx.home, "settings"));
    const plan = effective.blueprint?.root.stages["plan"];
    if (plan === undefined) throw new Error("the test needs the plan stage");
    const defaults = factoryDefaults(effective);
    expect(stageSettings(plan, defaults).readOnly).toBe(true);
    // A review stage stays a review stage, with a reviewer's reason for an undone change, and a
    // delivering stage a delivering stage.
    for (const other of ["review", "deliver"] as const) {
      const both = {
        ...plan,
        ext: { "x-ofs": { readOnly: true, [other]: true } },
      };
      const settings = stageSettings(both, defaults);
      expect(settings[other], other).toBeDefined();
      expect(settings.readOnly, other).toBeUndefined();
    }
  });
});

/** The stages the runtime committed work for, in order. */
function committedStages(events: readonly OfsEvent[]): string[] {
  return events.flatMap((e) =>
    e.type === "workspace.committed" && e.stage !== undefined ? [e.stage] : [],
  );
}
