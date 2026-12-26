/**
 * The work pool in one process: waiting and granting, the measured history, the learned
 * weight, and the time a task waited. The cases across processes are in `work-exec.test.ts`.
 */
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { WorkAsk, WorkHeld } from "../../src/exec/work.js";
import { runsAfter } from "../../src/runtime/work-db.js";
import { machineWork } from "../../src/runtime/work-gate.js";
import { KEEP_MS } from "../../src/runtime/work-history.js";
import { WorkPool, type WorkTiming } from "../../src/runtime/work-pool.js";
import type { WorkSettings } from "../../src/runtime/work-settings.js";
import { readWorkPool } from "../../src/runtime/work-status.js";
import { useTemp } from "./helpers.js";

const temp = useTemp();
const settings: WorkSettings = { units: 4, weights: "learn" };
const quick: WorkTiming = { pollMs: 5 };

function ask(
  label: string,
  weight: WorkAsk["weight"],
  taskId?: string,
): WorkAsk {
  const out: WorkAsk = { kind: "exec", label, key: label, weight };
  if (taskId !== undefined) out.taskId = taskId;
  return out;
}

function open(
  home: string,
  timing: WorkTiming = quick,
  with_ = settings,
): WorkPool {
  return WorkPool.open({ OFS_HOME: home }, { settings: with_, timing });
}

/** Resolves with "waiting" when `held` has not been granted after a few looks. */
async function state(held: Promise<WorkHeld>): Promise<"held" | "waiting"> {
  const later = new Promise<"waiting">((r) =>
    setTimeout(() => r("waiting"), 60),
  );
  return Promise.race([held.then(() => "held" as const), later]);
}

describe("the work pool", () => {
  it("grants free units at once and says the command did not wait", async () => {
    const pool = open(temp("pool"));
    const held = await pool.enter(ask("a", 3));
    expect(held).toMatchObject({ units: 3, size: 4, waitedMs: 0, behind: [] });
    held.done();
    pool.close();
  });

  it("makes a command wait until the units it needs are given back", async () => {
    const home = temp("pool");
    // The pool's clock is the test's, so the wait it reports is a number and not a speed.
    let now = Date.now();
    const pool = open(home, { pollMs: 5, now: () => now });
    const first = await pool.enter(ask("suite", 3, "t-one"));
    const waits: string[] = [];
    const second = pool.enter(ask("file", 2, "t-two"), {
      onWait: (behind, size, used) =>
        waits.push(
          `${used}/${size} ${behind.map((b) => `${b.label}:${b.units}:${b.taskId}`).join()}`,
        ),
    });
    expect(await state(second)).toBe("waiting");
    expect(waits).toEqual(["3/4 suite:3:t-one"]);
    expect(readWorkPool({ OFS_HOME: home })).toMatchObject({
      present: true,
      size: 4,
      inUse: 3,
      holders: [{ label: "suite", units: 3, taskId: "t-one" }],
      waiters: [{ label: "file", units: 2, taskId: "t-two" }],
    });
    now += 700;
    first.done();
    const held = await second;
    expect(held.units).toBe(2);
    expect(held.behind).toEqual([
      { label: "suite", units: 3, taskId: "t-one" },
    ]);
    expect(held.waitedMs).toBe(700);
    held.done();
    pool.close();
  });

  it("gives up a waiter's place when its signal is aborted", async () => {
    const home = temp("pool");
    const pool = open(home);
    const first = await pool.enter(ask("suite", "all"));
    const cancel = new AbortController();
    const second = pool.enter(ask("file", 1), { signal: cancel.signal });
    expect(await state(second)).toBe("waiting");
    cancel.abort(new Error("stopped"));
    await expect(second).rejects.toThrow("stopped");
    expect(readWorkPool({ OFS_HOME: home }).waiters).toEqual([]);
    first.done();
    pool.close();
  });

  it("takes the place of a holder whose heartbeat stopped", async () => {
    const home = temp("pool");
    let now = 1_000_000;
    const timing: WorkTiming = { pollMs: 5, staleMs: 60_000, now: () => now };
    const pool = open(home, timing);
    // A holder that never beats again: its row is written and its pool closed without `done`.
    const silent = open(home, timing);
    await silent.enter(ask("hung", "all"));
    silent.close();
    const second = pool.enter(ask("next", 1));
    expect(await state(second)).toBe("waiting");
    now += 60_001;
    expect((await second).units).toBe(1);
    pool.close();
  });

  it("keeps a measured run for each command that ran to an end, inside its bounds", async () => {
    const home = temp("pool");
    const pool = open(home);
    for (let i = 0; i < 25; i += 1) {
      const held = await pool.enter(ask("suite", 2, "t-one"));
      held.done({ wallMs: 3000, cpuMs: 6000 + i, exitCode: i === 24 ? 1 : 0 });
    }
    (await pool.enter(ask("killed", 1))).done();
    pool.close();
    const status = readWorkPool({ OFS_HOME: home }, { history: true });
    expect(status.history).toHaveLength(1);
    expect(status.history?.[0]).toMatchObject({
      key: "suite",
      runs: 20,
      wallMs: 3000,
      width: 2,
      lastExitCode: 1,
    });
  });
});

describe("what the work pool learns", () => {
  it("charges a command what it measured, once three runs are in", async () => {
    const pool = open(temp("pool"));
    for (let i = 0; i < 3; i += 1) {
      const held = await pool.enter(ask("suite", 1));
      expect(held.units).toBe(1);
      held.done({ wallMs: 4000, cpuMs: 11_500, exitCode: 0 });
    }
    const learned = await pool.enter(ask("suite", 1));
    expect(learned.units).toBe(3);
    learned.done();
    // `all` is a statement about the command, not a guess.
    const whole = await pool.enter({ ...ask("suite", "all") });
    expect(whole.units).toBe(4);
    whole.done();
    pool.close();
  });

  it("never charges less than was declared: a measured width is a mean", async () => {
    const pool = open(temp("pool"));
    for (let i = 0; i < 4; i += 1) {
      const held = await pool.enter(ask("install and suite", 3));
      expect(held.units).toBe(3);
      held.done({ wallMs: 4000, cpuMs: 4100, exitCode: 0 });
    }
    pool.close();
  });

  it("charges what the factory declared when weights are not learned", async () => {
    const pool = open(temp("pool"), quick, {
      ...settings,
      weights: "declared",
    });
    for (let i = 0; i < 4; i += 1) {
      const held = await pool.enter(ask("suite", 1));
      expect(held.units).toBe(1);
      held.done({ wallMs: 4000, cpuMs: 11_500, exitCode: 0 });
    }
    pool.close();
  });
});

describe("the work pool as it is read", () => {
  it("says how long a task's commands waited since a moment", async () => {
    const home = temp("pool");
    // The pool's clock is the test's: the real milliseconds between asking and being granted
    // are a machine's speed, and they were once 36 where this test allowed 30.
    let now = Date.now();
    const gate = machineWork({ OFS_HOME: home }, settings, {
      pollMs: 5,
      now: () => now,
    });
    const before = now;
    const first = await gate.enter(ask("suite", "all", "t-one"));
    // Its row is written before `enter` first yields: it waits from this moment of the clock.
    const second = gate.enter(ask("file", 1, "t-two"));
    now += 80;
    expect(gate.waitedSince("t-two", before)).toBe(80);
    expect(gate.waitedSince("t-one", before)).toBe(0);
    // Asked about a later moment, only the wait since then counts.
    expect(gate.waitedSince("t-two", before + 50)).toBe(30);
    first.done({ wallMs: 80, exitCode: 0 });
    const held = await second;
    expect(held.waitedMs).toBe(80);
    now += 40;
    held.done({ wallMs: 40, exitCode: 0 });
    // The wait is still known after the command ended, from its run.
    expect(gate.waitedSince("t-two", before)).toBe(80);
    expect(gate.waitedSince("t-two", now)).toBe(0);
    const db = new DatabaseSync(join(home, "runtime.db"), { readOnly: true });
    expect(runsAfter(db).map((r) => r.label)).toEqual(["suite", "file"]);
    db.close();
  });

  it("keeps the waits of a task that no step of it reports, for its runner", async () => {
    const home = temp("pool");
    let now = Date.now();
    const gate = machineWork({ OFS_HOME: home }, settings, {
      pollMs: 5,
      now: () => now,
    });
    const began = now;
    const first = await gate.enter(ask("suite", "all", "t-one"));
    const second = gate.enter(ask("file", 1, "t-two"));
    // A check says its own wait with its step, but one that is stopped has no such step.
    const check = { ...ask("check lint", 1, "t-two"), kind: "check" } as const;
    const third = gate.enter(check);
    const stop = new AbortController();
    const fourth = gate.enter({ ...check, label: "check e2e" }, stop.signal);
    now += 80;
    stop.abort(new Error("cancelled"));
    await expect(fourth).rejects.toThrow("cancelled");
    first.done();
    (await second).done();
    (await third).done();
    const waited = {
      size: 4,
      startedAt: began,
      waitedMs: 80,
      behind: [{ label: "suite", units: 4, taskId: "t-one" }],
    };
    expect(await gate.waits("t-two")).toEqual([
      { ...waited, kind: "check", label: "check e2e", units: 0 },
      { ...waited, kind: "exec", label: "file", units: 1 },
    ]);
    expect(await gate.waits("t-one")).toEqual([]);
    // It is working data, and as old as a run may be it is gone.
    now += KEEP_MS + 100;
    const suite = await gate.enter(ask("suite", "all", "t-one"));
    const last = gate.enter(ask("file", 1, "t-three"));
    now += 1;
    suite.done();
    (await last).done();
    expect(await gate.waits("t-two")).toEqual([]);
    expect(await gate.waits("t-three")).toHaveLength(1);
  });

  it("keeps the wait of an `ofs exec` that was killed in it, up to its last look", async () => {
    const home = temp("pool");
    const pool = open(home);
    const enqueued = Date.now() - 1000;
    // A row as such a process leaves it: its process is gone, and nobody took the row out.
    const db = new DatabaseSync(join(home, "runtime.db"));
    db.prepare(
      `INSERT INTO work_entries (id, pid, party, kind, label, key, task_id, weight,
         enqueued_at, heartbeat_at) VALUES ('w', 999999999, 't-one', 'exec', 'file', 'file',
         't-one', 1, ?, ?)`,
    ).run(enqueued, enqueued + 700);
    db.close();
    (await pool.enter(ask("suite", 1, "t-two"))).done();
    pool.close();
    const gate = machineWork({ OFS_HOME: home }, settings);
    expect(await gate.waits("t-one")).toEqual([
      {
        kind: "exec",
        label: "file",
        units: 0,
        size: 4,
        startedAt: enqueued,
        waitedMs: 700,
        behind: [],
      },
    ]);
    expect(readWorkPool({ OFS_HOME: home }).waiters).toEqual([]);
  });

  it("reads as an empty pool of one unit a core on a home nothing ran on", () => {
    const status = readWorkPool({ OFS_HOME: temp("pool") });
    expect(status).toMatchObject({
      present: false,
      inUse: 0,
      holders: [],
      waiters: [],
    });
    expect(status.size).toBe(status.settings.units);
  });
});
