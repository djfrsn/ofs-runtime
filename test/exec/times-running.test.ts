/**
 * The turn a runner is running now, as the report of `ofs show <task> --times` reads it
 * (`src/exec/times-running.ts`, D-live-turn-1): the record the runner writes while its turn runs,
 * and what tells that record from one a runner left behind when it was killed — the task's lease.
 */
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { factoryPaths } from "../../src/exec/home.js";
import { Store, type LiveTurnRecord } from "../../src/exec/store.js";
import { runningTurnOf } from "../../src/exec/times-running.js";
import type { TurnRequest } from "../../src/model/types.js";
import { drive, useTempHome } from "./helpers.js";
import { call, timesFactory } from "./times-sample.js";

const ctx = useTempHome();

const NOW = Date.parse("2026-03-01T10:00:00.000Z");

/** The record a runner leaves: one turn of one conversation, with the calls it has reported. */
const record = (runner: string): LiveTurnRecord => ({
  taskId: "t-1",
  sessionKey: "t-1:builder",
  runner,
  startedAt: NOW - 60_000,
  updatedAt: NOW - 1000,
  toolCalls: [call("npm run check", 0, 30)],
});

describe("runningTurnOf", () => {
  it("is the record of the runner that holds the task's lease", () => {
    const live = [record("runner-a.1")];
    expect(
      runningTurnOf(
        { owner: "runner-a.1", expiresAt: NOW + 30_000 },
        live,
        NOW,
      ),
    ).toEqual({ sessionKey: "t-1:builder", toolCalls: live[0]?.toolCalls });
  });

  it("is nothing when the lease of the runner that wrote it has expired: it was killed", () => {
    const live = [record("runner-a.1")];
    expect(
      runningTurnOf({ owner: "runner-a.1", expiresAt: NOW }, live, NOW),
    ).toBeUndefined();
    expect(runningTurnOf(undefined, live, NOW)).toBeUndefined();
  });

  it("is nothing when another runner has taken the task over", () => {
    expect(
      runningTurnOf(
        { owner: "runner-b.1", expiresAt: NOW + 30_000 },
        [record("runner-a.1")],
        NOW,
      ),
    ).toBeUndefined();
  });

  it("is nothing for a store that holds no record (an older runtime wrote the task's log)", () => {
    expect(
      runningTurnOf({ owner: "runner-a.1", expiresAt: NOW + 30_000 }, [], NOW),
    ).toBeUndefined();
  });
});

describe("the record a runner writes while its turn runs", () => {
  it("holds the turn and its tool calls during the turn, under the runner that holds the lease, and is gone after it", async () => {
    const factory = timesFactory(ctx.home, "live");
    const store = Store.open(factory);
    let seen: LiveTurnRecord[] = [];
    let owner: string | undefined;
    const driver = new FakeAgent(
      (request: TurnRequest) => {
        // What the collector of a real driver reports as a call starts and ends.
        request.onToolCalls?.([call("npm run check", 0, 30)]);
        seen = store.liveTurns(request.taskId);
        owner = store.leaseOwner(request.taskId)?.owner;
        return reply.done({ summary: "done" }, { files: { "ok.txt": "ok\n" } });
      },
      { sessions: store.sessions },
    );
    const executor = new Executor({ factory, store, driver });
    const task = executor.createTask("Do the work.");
    const { outcome } = await drive(executor, task.id, [
      { gate: "ship", choice: "ship" },
    ]);
    expect(outcome.status).toBe("completed");
    expect(owner).toBeDefined();
    expect(seen).toMatchObject([
      {
        taskId: task.id,
        runner: owner,
        toolCalls: [{ command: "npm run check" }],
      },
    ]);
    // The lease the runner holds makes that record the turn running at that moment.
    expect(
      runningTurnOf({ owner: owner ?? "", expiresAt: NOW + 1000 }, seen, NOW),
    ).toMatchObject({ toolCalls: [{ command: "npm run check" }] });
    // Every turn of the task has returned: nothing is left to report as running.
    expect(store.liveTurns(task.id)).toEqual([]);
  });

  it("is written and deleted by the runner that holds the task, never by one that lost it", () => {
    const store = Store.open(timesFactory(ctx.home, "takeover"));
    const taskId = "t-takeover";
    const session = `${taskId}:builder`;
    const of = (runner: string, toolCalls: LiveTurnRecord["toolCalls"]) => ({
      taskId,
      sessionKey: session,
      runner,
      startedAt: NOW,
      updatedAt: NOW,
      toolCalls,
    });
    expect(store.acquireLease(taskId, "runner-b.1", 60_000).ok).toBe(true);
    expect(store.putLiveTurn(of("runner-b.1", []))).toBe(true);
    // Runner A was paused past its lease and comes back with a late tool call: B has the task,
    // so A writes nothing over B's record.
    expect(
      store.putLiveTurn(of("runner-a.1", [call("npm run check", 0, 30)])),
    ).toBe(false);
    expect(store.liveTurns(taskId)).toMatchObject([
      { runner: "runner-b.1", toolCalls: [] },
    ]);
    // Nor does A's cleanup delete B's record; B's own does.
    store.clearLiveTurn(taskId, session, "runner-a.1");
    expect(store.liveTurns(taskId)).toHaveLength(1);
    store.clearLiveTurn(taskId, session, "runner-b.1");
    expect(store.liveTurns(taskId)).toEqual([]);
  });

  it("is read with the lease and the log in one snapshot, on a store opened read-only too", () => {
    const factory = timesFactory(ctx.home, "snapshot");
    const store = Store.open(factory);
    const taskId = "t-snapshot";
    store.acquireLease(taskId, "runner-a.1", 60_000);
    store.putLiveTurn({
      taskId,
      sessionKey: `${taskId}:builder`,
      runner: "runner-a.1",
      startedAt: NOW,
      updatedAt: NOW,
      toolCalls: [call("npm run check", 0, 30)],
    });
    store.close();
    const reader = Store.openReadOnly(factoryPaths(factory));
    const read = reader.snapshot(() =>
      runningTurnOf(
        reader.leaseOwner(taskId),
        reader.liveTurns(taskId),
        NOW + 1000,
      ),
    );
    expect(read).toMatchObject({ sessionKey: `${taskId}:builder` });
    expect(reader.readOnly).toBe(true);
  });
});
