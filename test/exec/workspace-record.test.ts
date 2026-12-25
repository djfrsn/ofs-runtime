/**
 * `prepareWorkspace` (decisions 235 to 237): the workspace is logged once, a later
 * prepare must agree with the log, and a task without the record falls back to its first
 * `stage.started` only.
 */
import { describe, expect, it } from "vitest";
import { newEvent, type PreparedRepo } from "../../src/exec/events.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent } from "../../src/exec/fake-agent.js";
import { taskWorkspacePath } from "../../src/exec/home.js";
import { rootRunId } from "../../src/exec/ids.js";
import { renderTrace } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import type {
  PreparedWorkspace,
  WorkspaceRequest,
} from "../../src/exec/workspace.js";
import {
  prepareWorkspace,
  workspaceRecord,
} from "../../src/exec/workspace-record.js";
import { useTempHome } from "./helpers.js";
import { sampleFactory, sampleScript } from "./sample.js";

const ctx = useTempHome();

const A = "a".repeat(40);
const B = "b".repeat(40);

const repo = (over: Partial<PreparedRepo> = {}): PreparedRepo => ({
  repository: "example-org/app",
  dir: "app",
  branch: "ofs/t",
  baseCommit: A,
  ...over,
});

/** A store with one task, and a provider whose next answer the test sets. */
function setup() {
  const factory = sampleFactory(ctx.home);
  const store = Store.open(factory);
  const executor = new Executor({
    factory,
    store,
    driver: new FakeAgent(sampleScript()),
  });
  const task = executor.createTask("Add a --quiet flag.");
  const seen: WorkspaceRequest[] = [];
  let next: PreparedWorkspace = { cwd: "/x", git: true, baseCommit: A };
  const provider = {
    prepare: async (request: WorkspaceRequest) => {
      seen.push(request);
      return next;
    },
  };
  const request: WorkspaceRequest = {
    paths: store.paths,
    repositories: factory.repositories,
    taskId: task.id,
    request: "Add a --quiet flag.",
  };
  const prepare = () => prepareWorkspace(store, provider, request);
  const set = (w: PreparedWorkspace) => {
    next = w;
  };
  return { store, taskId: task.id, seen, prepare, set };
}

describe("the workspace record", () => {
  it("is logged once; a provider without worktrees must keep its base", async () => {
    const s = setup();
    expect((await s.prepare()).baseCommit).toBe(A);
    expect((await s.prepare()).baseCommit).toBe(A);
    const records = s.store
      .events(s.taskId)
      .filter((e) => e.type === "workspace.prepared");
    expect(records.map((e) => e.payload)).toEqual([
      { baseCommit: A, repos: [], from: "prepare" },
    ]);
    expect(s.seen[1]?.recorded).toEqual([]);
    expect(renderTrace(s.store.events(s.taskId))).toContain(
      `workspace prepared: base ${A.slice(0, 12)}`,
    );
    s.set({ cwd: "/x", git: true, baseCommit: B });
    const dir = taskWorkspacePath(s.store.paths, s.taskId);
    await expect(s.prepare()).rejects.toThrow(
      `the workspace of the task in ${dir} reports base commit ${B.slice(0, 12)}, but the task's log holds ${A.slice(0, 12)}`,
    );
    s.store.close();
  });

  it("hands the logged worktrees to the provider and refuses one that differs", async () => {
    const s = setup();
    s.set({ cwd: "/x", git: false, baseCommit: null, repos: [repo()] });
    await s.prepare();
    expect(workspaceRecord(s.store.events(s.taskId))?.repos).toEqual([repo()]);
    expect(renderTrace(s.store.events(s.taskId))).toContain(
      `workspace prepared: example-org/app at ${A.slice(0, 12)}`,
    );
    await s.prepare();
    expect(s.seen[1]?.recorded).toEqual([repo()]);

    s.set({
      cwd: "/x",
      git: false,
      baseCommit: null,
      repos: [repo({ baseCommit: B })],
    });
    await expect(s.prepare()).rejects.toThrow(
      `gives base commit ${B.slice(0, 12)} for example-org/app, but the task's log holds ${A.slice(0, 12)}`,
    );
    s.set({
      cwd: "/x",
      git: false,
      baseCommit: null,
      repos: [repo({ dir: "other" })],
    });
    await expect(s.prepare()).rejects.toThrow(
      "puts example-org/app in folder other, but the task's log holds app",
    );
    s.set({
      cwd: "/x",
      git: false,
      baseCommit: null,
      repos: [repo(), repo({ repository: "example-org/lib", dir: "lib" })],
    });
    await expect(s.prepare()).rejects.toThrow(
      "repository example-org/lib of the task in",
    );
    s.store.close();
  });
});

/** What an older version logged: a stage start, and no workspace record. */
function olderLog(s: ReturnType<typeof setup>, baseCommit: string | null) {
  s.store.append(
    s.taskId,
    [
      newEvent("stage.started", {
        visit: 1,
        kind: "leaf",
        mode: "inline",
        headCommit: baseCommit,
        baseCommit,
      }),
    ],
    { runId: rootRunId(s.taskId), stage: "assess" },
  );
}

describe("a task started before the record existed", () => {
  it("takes the base of the first stage.started, and says so", async () => {
    const s = setup();
    olderLog(s, A);
    expect((await s.prepare()).baseCommit).toBe(A);
    expect(workspaceRecord(s.store.events(s.taskId))).toEqual({
      baseCommit: A,
      repos: [],
      from: "stage.started",
    });
    expect(renderTrace(s.store.events(s.taskId))).toContain(
      "(from the first stage start)",
    );
    s.store.close();
  });

  it("a plain folder: nothing to check, the record says so", async () => {
    const s = setup();
    olderLog(s, null);
    s.set({ cwd: "/x", git: false, baseCommit: null });
    await s.prepare();
    expect(renderTrace(s.store.events(s.taskId))).toContain(
      "workspace prepared: a plain folder (from the first stage start)",
    );
    s.store.close();
  });

  it("refuses a provider whose base differs from the first stage.started", async () => {
    const s = setup();
    olderLog(s, A);
    s.set({
      cwd: "/x",
      git: false,
      baseCommit: null,
      repos: [repo({ baseCommit: B })],
    });
    await expect(s.prepare()).rejects.toThrow(
      `gives base commit ${B.slice(0, 12)}, but the first stage.started of the task's log holds ${A.slice(0, 12)}`,
    );
    expect(workspaceRecord(s.store.events(s.taskId))).toBeUndefined();
    s.store.close();
  });

  it("the turn that wrote the task's title is no agent turn of its work", async () => {
    const s = setup();
    s.store.append(
      s.taskId,
      [
        newEvent("turn.completed", {
          kind: "title",
          sessionKey: `${s.taskId}:title:n-1`,
          attempt: 1,
          prompt: s.store.putText("a request"),
          reply: s.store.putText("a title"),
          toolCalls: 0,
        }),
      ],
      { runId: rootRunId(s.taskId) },
    );
    expect((await s.prepare()).baseCommit).toBe(A);
    s.store.close();
  });

  it("an agent turn before any stage started: only a plain folder is accepted", async () => {
    const s = setup();
    // The foreman's first edge turn of an older version, before its stage started.
    s.store.append(
      s.taskId,
      [
        newEvent("turn.started", {
          kind: "edge",
          sessionKey: `${s.taskId}:foreman`,
          attempt: 1,
        }),
      ],
      { runId: rootRunId(s.taskId) },
    );
    await expect(s.prepare()).rejects.toThrow(
      "an agent turn ran before its log held a base commit",
    );
    s.set({ cwd: "/x", git: false, baseCommit: null });
    expect((await s.prepare()).baseCommit).toBeNull();
    expect(workspaceRecord(s.store.events(s.taskId))).toEqual({
      baseCommit: null,
      repos: [],
      from: "stage.started",
    });
    s.store.close();
  });
});
