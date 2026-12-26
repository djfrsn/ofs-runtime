/**
 * Tasks that go first, on the machine's database (`runtime.db`): the run slots
 * (`src/runtime/slots.ts`) and the work pool, each asked through two connections, as two
 * processes ask. The clock is the test's own. The factory side is in `urgent-factory.test.ts`,
 * the order of the pool in the model check (docs/work-pool.md, "Checked").
 */
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import type { WorkAsk } from "../../src/exec/work.js";
import { MachineState } from "../../src/runtime/machine.js";
import { SlotAsker, type SlotRequest } from "../../src/runtime/slots.js";
import { WorkPool } from "../../src/runtime/work-pool.js";
import { readWorkPool } from "../../src/runtime/work-status.js";
import { closeBeforeRemoval, present, useTemp } from "./helpers.js";

const temp = useTemp();

/** Two connections to one home, each with an asker of its own, and the clock they share. */
function machines() {
  const env = { OFS_HOME: temp("home") };
  const clock = { now: 1_000_000 };
  const open = () => {
    const machine = MachineState.open(env, { now: () => clock.now });
    closeBeforeRemoval(() => machine.close());
    return { machine, asker: new SlotAsker(machine) };
  };
  return { env, clock, one: open(), two: open() };
}

const ask = (
  taskId: string,
  extra: Partial<SlotRequest> = {},
): SlotRequest => ({ factoryId: "f-1", taskId, limit: 1, ...extra });

describe("a run slot, for a task that goes first", () => {
  it("is given to the urgent task, though another waited longer, whichever process asks", () => {
    const { clock, one, two } = machines();
    const holder = present(one.asker.tryAcquire(ask("t-holder")), "a slot");
    expect(holder.waitedMs).toBeUndefined();
    const ordinary = ask("t-old", { factoryId: "f-2" });
    const urgent = ask("t-urgent", { urgent: true });
    expect(one.asker.tryAcquire(ordinary)).toBeUndefined();
    clock.now += 5_000;
    expect(two.asker.tryAcquire(urgent)).toBeUndefined();
    holder.release();
    clock.now += 1_000;
    // Neither its own process nor the urgent task's gives the free slot to the ordinary one.
    expect(one.asker.tryAcquire(ordinary)).toBeUndefined();
    expect(
      two.asker.tryAcquire(ask("t-new", { factoryId: "f-3" })),
    ).toBeUndefined();
    const first = present(two.asker.tryAcquire(urgent), "the urgent slot");
    expect(first.waitedMs).toBe(1_000);
    first.release();
    expect(one.asker.tryAcquire(ordinary)?.waitedMs).toBe(6_000);
  });

  it("is given among urgent tasks to the one that began to wait first, whichever process asks", () => {
    const { clock, one, two } = machines();
    const holder = one.asker.tryAcquire(ask("t-holder"));
    const first = ask("t-a", { urgent: true });
    const second = ask("t-b", { urgent: true, slotOnly: true });
    expect(one.asker.tryAcquire(first)).toBeUndefined();
    clock.now += 1_000;
    expect(two.asker.tryAcquire(second)).toBeUndefined();
    // Asking again does not cost the first its place.
    clock.now += 1_000;
    expect(one.asker.tryAcquire(first)).toBeUndefined();
    holder?.release();
    expect(two.asker.tryAcquire(second)).toBeUndefined();
    const slot = one.asker.tryAcquire(first);
    expect(slot).toBeDefined();
    slot?.release();
    expect(two.asker.tryAcquire(second)).toBeDefined();
  });

  it("is given among ordinary tasks to the first that asks once it is free", () => {
    const { one, two } = machines();
    const holder = one.asker.tryAcquire(ask("t-holder"));
    expect(one.asker.tryAcquire(ask("t-a"))).toBeUndefined();
    expect(two.asker.tryAcquire(ask("t-b"))).toBeUndefined();
    holder?.release();
    expect(two.asker.tryAcquire(ask("t-b"))).toBeDefined();
    expect(one.asker.tryAcquire(ask("t-a"))).toBeUndefined();
  });

  it("is not kept free by a task that waits on but goes first no longer", () => {
    const { one, two } = machines();
    const holder = one.asker.tryAcquire(ask("t-holder"));
    const accepted = ask("t-a", { urgent: true, slotOnly: true });
    expect(one.asker.tryAcquire(accepted)).toBeUndefined();
    // Another process ran its step meanwhile, and this one asks for the next.
    expect(one.asker.tryAcquire(ask("t-a"))).toBeUndefined();
    holder?.release();
    expect(two.asker.tryAcquire(ask("t-b"))).toBeDefined();
  });

  it("is left for as many urgent tasks as wait, and no more", () => {
    const { one, two } = machines();
    const limit = 3;
    const held = ["t-1", "t-2", "t-3"].map((id) =>
      one.asker.tryAcquire(ask(id, { limit })),
    );
    const urgent = ask("t-urgent", { limit, urgent: true });
    expect(two.asker.tryAcquire(urgent)).toBeUndefined();
    held[0]?.release();
    expect(one.asker.tryAcquire(ask("t-old", { limit }))).toBeUndefined();
    held[1]?.release();
    // Two are free, one is the urgent task's.
    expect(one.asker.tryAcquire(ask("t-old", { limit }))).toBeDefined();
    expect(two.asker.tryAcquire(urgent)).toBeDefined();
  });

  it("is not kept free for an urgent task whose factory has used its share", () => {
    const { one, two } = machines();
    const mine = { limit: 2, share: 1 };
    const running = one.asker.tryAcquire(ask("t-running", mine));
    const urgent = ask("t-urgent", { ...mine, urgent: true });
    expect(two.asker.tryAcquire(urgent)).toBeUndefined();
    const other = ask("t-other", { factoryId: "f-2", limit: 2 });
    expect(one.asker.tryAcquire(other)).toBeDefined();
    running?.release();
    expect(two.asker.tryAcquire(urgent)).toBeDefined();
  });

  it("AC6: that its factory keeps for repairs is given to a repair at once, and to no other", () => {
    const { one, two } = machines();
    const mine = { limit: 2, keep: 1, counts: (id: string) => id === "f-1" };
    const running = one.asker.tryAcquire(ask("t-a", mine));
    expect(running).toBeDefined();
    expect(one.asker.tryAcquire(ask("t-b", mine))).toBeUndefined();
    // One that goes first for the slot alone is no repair.
    const answered = ask("t-c", { ...mine, urgent: true, slotOnly: true });
    expect(one.asker.tryAcquire(answered)).toBeUndefined();
    const repair = ask("t-mend", { ...mine, urgent: true });
    expect(two.asker.tryAcquire(repair)).toBeDefined();
    // It is used now, so a second repair takes the next that frees, after the one that waits.
    const next = ask("t-next", { ...mine, urgent: true });
    expect(two.asker.tryAcquire(next)).toBeUndefined();
    running?.release();
    expect(two.asker.tryAcquire(next)).toBeUndefined();
    expect(one.asker.tryAcquire(answered)).toBeDefined();
  });

  it("of a factory with a number of its own does not count for the others, nor theirs for it", () => {
    const { one } = machines();
    const own = { limit: 1, counts: (id: string) => id === "f-1" };
    const shared = {
      factoryId: "f-2",
      limit: 1,
      counts: (id: string) => id !== "f-1",
    };
    expect(one.asker.tryAcquire(ask("t-a", own))).toBeDefined();
    expect(one.asker.tryAcquire(ask("t-b", shared))).toBeDefined();
    expect(one.asker.tryAcquire(ask("t-c", own))).toBeUndefined();
    expect(one.asker.tryAcquire(ask("t-d", shared))).toBeUndefined();
  });

  it("is free for the others once the urgent task is not asked for any more", () => {
    const { clock, one, two } = machines();
    const urgent = ask("t-urgent", { urgent: true });
    const ordinary = ask("t-old");
    const waits = () => {
      const holder = one.asker.tryAcquire(ask("t-holder"));
      expect(two.asker.tryAcquire(urgent)).toBeUndefined();
      holder?.release();
      expect(one.asker.tryAcquire(ordinary)).toBeUndefined();
    };
    // Its process ends or is stopped, and says so.
    waits();
    two.asker.end();
    one.asker.tryAcquire(ordinary)?.release();
    // It hangs: its last ask is older than a heartbeat may be.
    waits();
    clock.now += 60_001;
    expect(one.asker.tryAcquire(ordinary)).toBeDefined();
  });
});

const command = (
  taskId: string,
  label: string,
  kind: WorkAsk["kind"] = "exec",
): WorkAsk => ({ kind, label, key: label, weight: 1, taskId });

/** A command that takes the whole pool. */
const all = (taskId: string, label: string): WorkAsk => ({
  ...command(taskId, label),
  weight: "all",
});

describe("a run slot, for a trial of a benchmark", () => {
  const trial = (id: string, extra: Partial<SlotRequest> = {}) =>
    ask(id, { factoryId: "f-bench", last: true, ...extra });

  it("is left for every task that waits, whichever process asks, and counts under the machine's limit", () => {
    const { one, two } = machines();
    const limit = 2;
    const first = present(
      one.asker.tryAcquire(trial("trial-1", { limit })),
      "a slot",
    );
    const second = present(
      one.asker.tryAcquire(trial("trial-2", { limit })),
      "a slot",
    );
    // The two trials hold all there is, so a task waits.
    expect(two.asker.tryAcquire(ask("t-real", { limit }))).toBeUndefined();
    first.release();
    expect(one.asker.tryAcquire(trial("trial-3", { limit }))).toBeUndefined();
    const real = two.asker.tryAcquire(ask("t-real", { limit }));
    expect(real).toBeDefined();
    second.release();
    expect(one.asker.tryAcquire(trial("trial-3", { limit }))).toBeDefined();
  });

  it("is taken before a task that waits when a person starts the run now", () => {
    const { one, two } = machines();
    const holder = present(one.asker.tryAcquire(ask("t-holder")), "a slot");
    const real = ask("t-real");
    const now = ask("trial-1", { factoryId: "f-bench", urgent: true });
    expect(two.asker.tryAcquire(real)).toBeUndefined();
    expect(one.asker.tryAcquire(now)).toBeUndefined();
    holder.release();
    expect(two.asker.tryAcquire(real)).toBeUndefined();
    expect(one.asker.tryAcquire(now)).toBeDefined();
  });
});

describe("the work pool, for a task that goes first", () => {
  const settings = { units: 2, size: "fixed", weights: "declared" } as const;
  /** Longer than the test's clock jumps, so a jump makes nobody's row stale. */
  const staleMs = 3_600_000;
  /** Tasks `t-u1` and `t-u2` run and are urgent, `t-old` runs and is not. */
  function pools() {
    const { env, clock, one } = machines();
    const limit = 9;
    const slots = [
      one.asker.tryAcquire(ask("t-u1", { limit, urgent: true })),
      one.asker.tryAcquire(ask("t-u2", { limit, urgent: true })),
      one.asker.tryAcquire(ask("t-old", { limit })),
    ];
    const open = () => {
      const timing = { pollMs: 2, staleMs, now: () => clock.now };
      const pool = WorkPool.open(env, { settings, timing });
      closeBeforeRemoval(() => pool.close());
      return pool;
    };
    const labels = (rows: "holders" | "waiters") =>
      readWorkPool(env, { now: clock.now, staleMs })[rows].map((r) => r.label);
    return {
      env,
      clock,
      asker: one.asker,
      slots,
      a: open(),
      b: open(),
      labels,
    };
  }

  it("grants its command first, its checks as its agent's, and stops nothing that runs", async () => {
    const { clock, a, b, labels } = pools();
    const long = await a.enter(command("t-old", "long"));
    const short = await a.enter(command("t-old", "short"));
    const old = a.enter(command("t-old", "old"));
    // Past the pass limit, after which nothing passes a waiter but the command of such a task.
    clock.now += 61_000;
    const check = b.enter(command("t-u1", "check", "check"));
    const exec = b.enter(command("t-u1", "exec"));
    expect(labels("waiters")).toEqual(["old", "check", "exec"]);
    expect(labels("holders")).toEqual(["long", "short"]);
    short.done();
    const first = await check;
    expect(labels("holders")).toEqual(["long", "check"]);
    first.done();
    const second = await exec;
    expect(labels("holders")).toEqual(["long", "exec"]);
    // It asks for nothing more: the ordinary command is next.
    second.done();
    (await old).done();
    long.done();
  });

  it("grants two such tasks by turns, as two ordinary ones", async () => {
    const { a, b } = pools();
    const order: string[] = [];
    let running = await a.enter(all("t-u1", "u1 first"));
    const waiting = [
      { label: "u1 again", held: a.enter(all("t-u1", "u1 again")) },
      { label: "old", held: a.enter(all("t-old", "old")) },
      { label: "u2", held: b.enter(all("t-u2", "u2")) },
    ];
    while (waiting.length > 0) {
      running.done();
      const next = await Promise.race(
        waiting.map(async (one) => ({ one, held: await one.held })),
      );
      order.push(next.one.label);
      waiting.splice(waiting.indexOf(next.one), 1);
      running = next.held;
    }
    running.done();
    expect(order).toEqual(["u2", "u1 again", "old"]);
  });

  it("knows a task by its run slot: without one its commands wait their turn", async () => {
    for (const slot of [
      "held",
      "given back",
      "of a killed runner",
      "first for the slot alone",
    ]) {
      const { env, asker, slots, a, b } = pools();
      if (slot === "first for the slot alone") {
        slots[0]?.release();
        const request = { limit: 9, urgent: true, slotOnly: true };
        expect(asker.tryAcquire(ask("t-u1", request))).toBeDefined();
      }
      if (slot === "given back") slots[0]?.release();
      if (slot === "of a killed runner") {
        // Nobody has asked for a slot since, so its rows are still there.
        const db = new DatabaseSync(join(env.OFS_HOME, "runtime.db"));
        db.exec("UPDATE slots SET pid = 2147483646 WHERE task_id = 't-u1'");
        db.close();
      }
      // Task t-u1 was granted units last, so by the turns alone the other one is next.
      const holder = await b.enter(all("t-u1", "first"));
      const waiting = [
        a.enter(all("t-old", "old")).then((held) => ({ held, label: "old" })),
        b.enter(all("t-u1", "again")).then((held) => ({ held, label: "u1" })),
      ];
      holder.done();
      const next = await Promise.race(waiting);
      expect(next.label, slot).toBe(slot === "held" ? "u1" : "old");
      next.held.done();
      for (const one of await Promise.all(waiting)) one.held.done();
    }
  });
});
