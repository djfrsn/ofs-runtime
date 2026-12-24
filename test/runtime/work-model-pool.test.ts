/**
 * The events of the model check on the pool itself, with its database: what the model takes as
 * given about a release, the pass limit and the turns of the tasks (docs/work-pool.md,
 * "Checked").
 */
import { describe, expect, it } from "vitest";
import type { WorkAsk, WorkHeld } from "../../src/exec/work.js";
import { WorkPool, type WorkTiming } from "../../src/runtime/work-pool.js";
import { readWorkPool } from "../../src/runtime/work-status.js";
import { cli, useTemp } from "./helpers.js";

const temp = useTemp();

const ask = (label: string, weight: WorkAsk["weight"]): WorkAsk => ({
  kind: "exec",
  label,
  key: label,
  weight,
});

/** Resolves with "waiting" when `held` has not been granted after a few looks. */
async function state(held: Promise<WorkHeld>): Promise<"held" | "waiting"> {
  const later = new Promise<"waiting">((r) =>
    setTimeout(() => r("waiting"), 60),
  );
  return Promise.race([held.then(() => "held" as const), later]);
}

/** The lines of `ofs pool` under `waiting:`. */
async function waitingLines(home: string): Promise<string[]> {
  const { out } = await cli(["pool"], { home });
  return (out.split("waiting:\n")[1] ?? "").trimEnd().split("\n");
}

const poolOf = (home: string, units: number): WorkPool =>
  WorkPool.open(
    { OFS_HOME: home },
    {
      settings: { units, size: "fixed", weights: "declared" },
      timing: { pollMs: 5 },
    },
  );

describe("the work pool, the turns of the tasks on the database", () => {
  const of = (taskId: string, label: string, weight: WorkAsk["weight"]) => ({
    ...ask(label, weight),
    taskId,
  });

  it("grants a task that asked once before the next command of one that keeps asking", async () => {
    const home = temp("pool");
    // Two connections, as two processes have: the turns are the database's.
    const greedy = poolOf(home, 1);
    const other = poolOf(home, 1);
    const first = await greedy.enter(of("t-a", "first", 1));
    const queued = greedy.enter(of("t-a", "queued", 1));
    const once = other.enter(of("t-b", "once", 1));
    expect(await waitingLines(home)).toEqual([
      expect.stringMatching(/ queued {2}t-a .* turn after t-b$/),
      expect.stringMatching(/ once {2}t-b .* pid \d+$/),
    ]);
    first.done();
    const again = greedy.enter(of("t-a", "again", 1));
    const turn = await once;
    expect(await state(queued)).toBe("waiting");
    expect(await state(again)).toBe("waiting");
    // Passed by a command that now holds the units; `again` asked later and waits for units only.
    expect(await waitingLines(home)).toEqual([
      expect.stringMatching(/ queued {2}t-a .* turn after t-b$/),
      expect.stringMatching(/ again {2}t-a .* pid \d+$/),
    ]);
    turn.done();
    (await queued).done();
    (await again).done();
    greedy.close();
    other.close();
  });

  it("serves two tasks that both keep asking in turn", async () => {
    const pool = poolOf(temp("pool"), 1);
    const order: string[] = [];
    let running = await pool.enter(of("t-a", "job", 1));
    // Task a has two commands waiting at any time, task b one.
    const waiting = ["t-a", "t-a", "t-b"].map((task) => ({
      task,
      held: pool.enter(of(task, "job", 1)),
    }));
    for (let round = 0; round < 6; round += 1) {
      running.done();
      const next = await Promise.race(
        waiting.map(async (one) => ({ one, held: await one.held })),
      );
      order.push(next.one.task);
      running = next.held;
      next.one.held = pool.enter(of(next.one.task, "job", 1));
    }
    expect(order).toEqual(["t-b", "t-a", "t-b", "t-a", "t-b", "t-a"]);
    running.done();
    for (let left = waiting.length; left > 0; left -= 1) {
      const next = await Promise.race(
        waiting.map(async (one) => ({ one, held: await one.held })),
      );
      waiting.splice(waiting.indexOf(next.one), 1);
      next.held.done();
    }
    pool.close();
  });

  it("does not say `turn` of a waiter that was passed because it did not fit", async () => {
    const home = temp("pool");
    const pool = poolOf(home, 4);
    const holder = await pool.enter(of("t-a", "holder", 3));
    const heavy = pool.enter(of("t-b", "heavy", "all"));
    const light = await pool.enter(of("t-c", "light", 1));
    expect(readWorkPool({ OFS_HOME: home }).waiters).toEqual([
      expect.not.objectContaining({ turnAfter: expect.anything() }),
    ]);
    light.done();
    holder.done();
    (await heavy).done();
    pool.close();
  });

  it("names a command of no task without its process", async () => {
    const home = temp("pool");
    const pool = poolOf(home, 1);
    const first = await pool.enter(of("t-a", "first", 1));
    const queued = pool.enter(of("t-a", "queued", 1));
    const person = pool.enter(ask("person", 1));
    expect(readWorkPool({ OFS_HOME: home }).waiters).toMatchObject([
      { label: "queued", turnAfter: "a command of no task" },
      { label: "person" },
    ]);
    first.done();
    (await person).done();
    (await queued).done();
    pool.close();
  });
});

describe("the work pool, the model's events on the database", () => {
  it("changes nothing on a second release, or a release after another took the units", async () => {
    const home = temp("pool");
    let now = 1_000_000;
    const timing: WorkTiming = { pollMs: 5, staleMs: 60_000, now: () => now };
    const fixed = { units: 4, size: "fixed", weights: "learn" } as const;
    const open = () =>
      WorkPool.open({ OFS_HOME: home }, { settings: fixed, timing });
    const read = () => readWorkPool({ OFS_HOME: home }, { now, history: true });
    const hung = open();
    const pool = open();
    const first = await hung.enter(ask("hung", "all"));
    const second = pool.enter(ask("next", 3));
    expect(await state(second)).toBe("waiting");
    // The first is silent for longer than a row may be: the second takes its units.
    now += 60_001;
    const held = await second;
    const taken = { inUse: 3, holders: [{ label: "next", units: 3 }] };
    expect(read()).toMatchObject(taken);
    first.done({ wallMs: 3000, cpuMs: 3000, exitCode: 0 });
    expect(read()).toMatchObject(taken);
    first.done({ wallMs: 3000, cpuMs: 3000, exitCode: 0 });
    expect(read()).toMatchObject(taken);
    expect(read().history).toMatchObject([{ key: "hung", runs: 1 }]);
    held.done();
    held.done();
    expect(read()).toMatchObject({ inUse: 0, holders: [], waiters: [] });
    hung.close();
    pool.close();
  });

  it("lets a light command pass a heavy waiter only until the heavy one has waited its limit", async () => {
    const home = temp("pool");
    let now = 1_000_000;
    const timing: WorkTiming = {
      pollMs: 5,
      passMs: 60_000,
      staleMs: 600_000,
      now: () => now,
    };
    const pool = WorkPool.open(
      { OFS_HOME: home },
      { settings: { units: 4, size: "fixed", weights: "learn" }, timing },
    );
    const holder = await pool.enter(ask("holder", 3));
    const heavy = pool.enter(ask("heavy", "all"));
    expect(await state(heavy)).toBe("waiting");
    const passes = await pool.enter(ask("light", 1));
    passes.done();
    now += 60_001;
    const light = pool.enter(ask("light", 1));
    expect(await state(light)).toBe("waiting");
    holder.done();
    expect((await heavy).units).toBe(4);
    expect(await state(light)).toBe("waiting");
    (await heavy).done();
    (await light).done();
    pool.close();
  });
});
