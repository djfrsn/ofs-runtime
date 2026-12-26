/**
 * The turn a runner is running now, as the report of `ofs show <task> --times` reads it
 * (`src/exec/times-running.ts`, 394): the record the runner writes while its turn runs,
 * and what tells that record from one a runner left behind when it was killed — the task's lease.
 */
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { factoryPaths } from "../../src/exec/home.js";
import { LiveTurnWriter } from "../../src/exec/live-turn.js";
import { Store, type LiveTurnRecord } from "../../src/exec/store.js";
import { runningTurnOf } from "../../src/exec/times-running.js";
import type { ToolCallRecord, TurnRequest } from "../../src/model/types.js";
import { drive, useTempHome } from "./helpers.js";
import { call, timesFactory } from "./times-sample.js";

const ctx = useTempHome();

const NOW = Date.parse("2026-03-01T10:00:00.000Z");

/** An `execute` call that started and has not ended: one the agent is running now. */
const running = (command: string): ToolCallRecord => ({
  kind: "execute",
  title: command,
  command,
  startedAt: new Date(NOW).toISOString(),
});

/** The record a runner leaves: one turn of one conversation, with the calls it has reported. */
const record = (runner: string): LiveTurnRecord => ({
  taskId: "t-1",
  sessionKey: "t-1:builder",
  startedEvent: "e-startofone",
  runner,
  startedAt: NOW - 60_000,
  updatedAt: NOW - 1000,
  toolCalls: [call("npm run check", 0, 30)],
});

/** What a running turn has beside its calls: the newest words of its command, and a thought. */
const wrote = (text: string) => ({
  output: new Map([[1, text]]),
  thoughts: [{ after: 0, at: "2026-12-01T10:00:00.000Z", text: "First" }],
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
    ).toEqual({
      sessionKey: "t-1:builder",
      startedEvent: "e-startofone",
      toolCalls: live[0]?.toolCalls,
    });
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
    // `liveTurnMs: 0` writes every change at once; the default leaves 2 s between two writes.
    const executor = new Executor({ factory, store, driver, liveTurnMs: 0 });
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
    // The record names the `turn.started` of the turn it belongs to.
    const started = store
      .events(task.id)
      .find((event) => event.type === "turn.started");
    expect(seen[0]?.startedEvent).toBe(started?.id);
    // The lease the runner holds makes that record the turn running at that moment.
    expect(
      runningTurnOf({ owner: owner ?? "", expiresAt: NOW + 1000 }, seen, NOW),
    ).toMatchObject({ toolCalls: [{ command: "npm run check" }] });
    // Every turn of the task has returned: nothing is left to report as running.
    expect(store.liveTurns(task.id)).toEqual([]);
  });

  it("survives the runner being killed in the middle of the turn, and is then no running turn", async () => {
    const factory = timesFactory(ctx.home, "killed");
    const store = Store.open(factory);
    const driver = new FakeAgent(
      (request: TurnRequest) => {
        // The agent reports a command and the process dies while it runs: nothing of the turn
        // is in the log, and nothing runs on the way out, as after a real kill.
        request.onToolCalls?.([running("npm run check")]);
        return { crash: true };
      },
      { sessions: store.sessions },
    );
    const executor = new Executor({ factory, store, driver, liveTurnMs: 0 });
    const task = executor.createTask("Do the work.");
    await expect(executor.run(task.id)).rejects.toThrow(/crash/);
    // The record is still there: it is what says what the dead runner was doing.
    const left = store.liveTurns(task.id);
    expect(left).toMatchObject([{ toolCalls: [{ command: "npm run check" }] }]);
    const lease = store.leaseOwner(task.id);
    expect(left[0]?.runner).toBe(lease?.owner);
    // While its lease has not expired it still reads as running; once it has, it does not.
    const until = lease?.expiresAt ?? 0;
    expect(runningTurnOf(lease, left, until - 1)).toMatchObject({
      toolCalls: [{ command: "npm run check" }],
    });
    expect(runningTurnOf(lease, left, until)).toBeUndefined();
  });

  it("is written and deleted by the runner that holds the task, never by one that lost it", () => {
    const store = Store.open(timesFactory(ctx.home, "takeover"));
    const taskId = "t-takeover";
    const session = `${taskId}:builder`;
    const of = (runner: string, toolCalls: LiveTurnRecord["toolCalls"]) => ({
      taskId,
      sessionKey: session,
      startedEvent: "e-startofone",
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
});

describe("the record as another process reads it", () => {
  it("is no part of the schema version: a store without the table opens read-only and has no running turn", () => {
    const factory = timesFactory(ctx.home, "older");
    const store = Store.open(factory);
    const taskId = "t-older";
    store.acquireLease(taskId, "runner-a.1", 60_000);
    store.close();
    // A store an older runtime wrote has every table but this one. It is read-only to the
    // control room, which cannot create it, and must still read the task.
    const paths = factoryPaths(factory);
    const writable = new DatabaseSync(paths.stateDb);
    writable.exec("DROP TABLE live_turns");
    writable.close();
    const reader = Store.openReadOnly(paths);
    expect(reader.liveTurns(taskId)).toEqual([]);
    expect(
      runningTurnOf(reader.leaseOwner(taskId), reader.liveTurns(taskId), NOW),
    ).toBeUndefined();
    // The store reads as before: the schema version did not move, so nothing was rejected.
    expect(reader.readOnly).toBe(true);
  });

  it("names the messages the agent has and its thoughts, in a store whose table an earlier runtime made too", () => {
    const factory = timesFactory(ctx.home, "earlier");
    const paths = factoryPaths(factory);
    const taskId = "t-earlier";
    const first = Store.open(factory);
    first.acquireLease(taskId, "runner-a.1", 60_000);
    const turn = { ...record("runner-a.1"), taskId };
    expect(first.putLiveTurn(turn)).toBe(true);
    first.close();
    const earlier = new DatabaseSync(paths.stateDb);
    earlier.exec("ALTER TABLE live_turns DROP COLUMN messages");
    earlier.exec("ALTER TABLE live_turns DROP COLUMN thoughts");
    earlier.close();
    const reader = Store.openReadOnly(paths);
    expect(reader.liveTurns(taskId)).toEqual([turn]);
    reader.close();
    // The next runner that opens it adds the column, once, and what stood there stays.
    Store.open(factory).close();
    const store = Store.open(factory);
    expect(store.liveTurns(taskId)).toEqual([turn]);
    const thoughts = [{ after: 1, at: "2026-12-01T10:00:00.000Z", text: "" }];
    const has = { ...turn, messages: ["e-one", "e-two"], thoughts };
    expect(store.putLiveTurn(has)).toBe(true);
    expect(store.liveTurns(taskId)).toEqual([has]);
    expect(
      runningTurnOf(
        store.leaseOwner(taskId),
        store.liveTurns(taskId),
        store.now(),
      )?.messages,
    ).toEqual(["e-one", "e-two"]);
  });

  it("is read with the lease and the log in one snapshot, which a write of another process does not change", () => {
    const factory = timesFactory(ctx.home, "snapshot");
    const session = "t-snapshot:builder";
    const taskId = "t-snapshot";
    const store = Store.open(factory);
    store.acquireLease(taskId, "runner-a.1", 60_000);
    store.putLiveTurn({
      taskId,
      sessionKey: session,
      startedEvent: "e-startofone",
      runner: "runner-a.1",
      startedAt: NOW,
      updatedAt: NOW,
      toolCalls: [call("npm run check", 0, 30)],
    });
    store.close();
    const reader = Store.openReadOnly(factoryPaths(factory));
    const seen = reader.snapshot(() => {
      // The first read fixes the snapshot.
      const before = reader.liveTurns(taskId);
      const inFlight = runningTurnOf(
        reader.leaseOwner(taskId),
        before,
        NOW + 1000,
      );
      // The runner finishes its turn and forgets the record while the report is being made.
      const writer = Store.open(factory);
      writer.clearLiveTurn(taskId, session, "runner-a.1");
      expect(writer.liveTurns(taskId)).toEqual([]);
      writer.close();
      // The report still reads the state it started from, not a half of two.
      return { before, inFlight, after: reader.liveTurns(taskId) };
    });
    expect(seen.before).toHaveLength(1);
    expect(seen.after).toEqual(seen.before);
    expect(seen.inFlight).toMatchObject({ sessionKey: session });
    // Outside the snapshot the reader sees what the other process did.
    expect(reader.liveTurns(taskId)).toEqual([]);
    expect(reader.readOnly).toBe(true);
  });
});

/**
 * A sink that counts what the writer asked of the store, and never touches a database. `busy`
 * makes it answer as a store another process is writing to does: it wrote nothing.
 */
function sink() {
  const writes: LiveTurnRecord[] = [];
  const cleared: string[] = [];
  const state = { busy: false };
  return {
    writes,
    cleared,
    state,
    putLiveTurn: (turn: LiveTurnRecord) => {
      if (state.busy) return false;
      writes.push(turn);
      return true;
    },
    clearLiveTurn: (taskId: string, sessionKey: string, runner: string) => {
      cleared.push(`${taskId}/${sessionKey}/${runner}`);
    },
  };
}

/** The flushes the writer arranged for later, run by hand so that no test waits for a timer. */
function flushes() {
  const due: Array<{ run: () => void; afterMs: number }> = [];
  const schedule = (run: () => void, afterMs: number) => {
    const entry = { run, afterMs };
    due.push(entry);
    return () => {
      const at = due.indexOf(entry);
      if (at >= 0) due.splice(at, 1);
    };
  };
  return {
    due,
    schedule,
    runDue: () => {
      for (const entry of due.splice(0)) entry.run();
    },
  };
}

/** The turn the writer of these tests records. */
const id = {
  taskId: "t-1",
  sessionKey: "t-1:builder",
  startedEvent: "e-startofone",
  runner: "runner-a.1",
};

describe("LiveTurnWriter", () => {
  it("does not write on every tool call: the agent's messages never wait for the store's writer", () => {
    const store = sink();
    const clock = { at: NOW };
    const writer = new LiveTurnWriter(store, id, {
      now: () => clock.at,
      everyMs: 2000,
    });
    writer.start();
    // Ten calls start and end inside the first second: the record is not written ten times.
    for (let i = 0; i < 10; i += 1) {
      clock.at += 100;
      writer.update([call(`echo ${i}`, 0, 1)]);
    }
    expect(store.writes).toHaveLength(1);
    expect(store.writes[0]?.toolCalls).toEqual([]);
    // Past the interval the next change is written at once, with the calls as they are then.
    clock.at += 2000;
    writer.update([call("npm run check", 0, 30)]);
    expect(store.writes).toHaveLength(2);
    expect(store.writes[1]).toMatchObject({
      startedEvent: "e-startofone",
      runner: "runner-a.1",
      toolCalls: [{ command: "npm run check" }],
    });
    // The turn returns: the record is forgotten and nothing is written after it.
    writer.finish();
    writer.update([call("npm test", 0, 1)]);
    expect(store.writes).toHaveLength(2);
    expect(store.cleared).toEqual(["t-1/t-1:builder/runner-a.1"]);
  });

  it("keeps what a running command wrote last, as it is at each write, until the call ends", () => {
    const store = sink();
    const timers = flushes();
    const clock = { at: NOW };
    const writer = new LiveTurnWriter(store, id, {
      now: () => clock.at,
      everyMs: 2000,
      schedule: timers.schedule,
    });
    writer.start();
    let newest = wrote("1 of 40");
    clock.at += 2000;
    writer.update([running("npm test")], () => newest);
    expect(store.writes.at(-1)?.toolCalls).toMatchObject([
      { command: "npm test", output: "1 of 40" },
    ]);
    expect(store.writes.at(-1)?.thoughts).toMatchObject([{ text: "First" }]);
    // More comes inside the interval: it is written at its end, as it is then.
    writer.update([running("npm test")], () => newest);
    newest = wrote("9 of 40");
    clock.at += 2000;
    timers.runDue();
    expect(store.writes.at(-1)?.toolCalls).toMatchObject([
      { output: "9 of 40" },
    ]);
    clock.at += 2000;
    writer.update([call("npm test", 0, 30)], () => ({
      output: new Map(),
      thoughts: [],
    }));
    expect(store.writes.at(-1)).not.toHaveProperty("thoughts");
    expect(store.writes.at(-1)?.toolCalls[0]).not.toHaveProperty("output");
  });

  it("tries again when a write did not happen, by itself and at the next tool call", () => {
    const store = sink();
    const timers = flushes();
    const clock = { at: NOW };
    const writer = new LiveTurnWriter(store, id, {
      now: () => clock.at,
      everyMs: 2000,
      schedule: timers.schedule,
    });
    // Another process holds the writer while the long command of this turn starts.
    store.state.busy = true;
    writer.start();
    clock.at += 10;
    writer.update([running("npx vitest run test")]);
    expect(store.writes).toEqual([]);
    // The writer arranged a flush of its own: the start of that command must not wait for the
    // agent's next tool call, which may never come.
    expect(timers.due).toHaveLength(1);
    store.state.busy = false;
    clock.at += 50;
    timers.runDue();
    expect(store.writes).toHaveLength(1);
    expect(store.writes[0]?.toolCalls).toEqual([
      running("npx vitest run test"),
    ]);
    // A write that was attempted and did not happen leaves the record behind what is known, so
    // the next tool call is written at once, inside the interval, instead of waiting it out.
    store.state.busy = true;
    clock.at += 2000;
    writer.update([running("npm run check")]);
    expect(store.writes).toHaveLength(1);
    store.state.busy = false;
    clock.at += 10;
    writer.update([running("npm run check"), running("git status")]);
    expect(store.writes).toHaveLength(2);
    expect(store.writes[1]?.toolCalls).toHaveLength(2);
    writer.finish();
    expect(timers.due).toEqual([]);
  });

  it("writes nothing once the run was stopped", () => {
    const store = sink();
    let stopped = false;
    const writer = new LiveTurnWriter(store, id, {
      everyMs: 0,
      stopped: () => stopped,
    });
    writer.start();
    stopped = true;
    writer.update([call("npm run check", 0, 30)]);
    expect(store.writes).toHaveLength(1);
    writer.finish();
  });
});
