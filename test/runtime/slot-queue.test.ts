/**
 * The queue itself (`$OFS_HOME/runtime.db`, `command_slots`): slots are shared by every process
 * of one home without a daemon, taken first come first served, and never kept by a process that
 * is gone. A holder that runs past the generous limit is reported and not taken away
 * (docs/execution.md).
 */
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import {
  queueLimit,
  type HeldSlot,
  type QueueWait,
} from "../../src/exec/queue-types.js";
import { openSlotQueue, type SlotQueue } from "../../src/runtime/slot-queue.js";
import { useTemp } from "./helpers.js";
import { until } from "./queue-helpers.js";

const temp = useTemp();

/** A pid no process has, as a killed one leaves behind. */
const DEAD_PID = 2147483646;

/** Two handles on one home: two processes sharing one queue. */
function twoQueues(home: string, limits: Record<string, number>): SlotQueue[] {
  return [0, 1].map(() =>
    openSlotQueue({
      env: { OFS_HOME: home },
      limits: () => limits,
      pollMs: 5,
    }),
  );
}

/** Writes one row of `command_slots` by hand, as another process would have left it. */
function insertRow(
  home: string,
  row: { owner: string; ticket: number; pid: number; startedAt: number | null },
): void {
  const db = new DatabaseSync(join(home, "runtime.db"));
  try {
    db.prepare(
      `INSERT INTO command_slots
         (owner, queue, ticket, pid, state, label, factory_id, task_id, enqueued_at, started_at, heartbeat_at)
       VALUES (?, 'heavy', ?, ?, ?, ?, '', '', ?, ?, ?)`,
    ).run(
      row.owner,
      row.ticket,
      row.pid,
      row.startedAt === null ? "waiting" : "running",
      row.owner,
      Date.now(),
      row.startedAt,
      Date.now(),
    );
  } finally {
    db.close();
  }
}

describe("the slot queue", () => {
  it("shares its slots between two processes of one home", async () => {
    const home = temp("home");
    const [a, b] = twoQueues(home, { heavy: 1 });
    if (!a || !b) throw new Error("the test needs two queues");
    try {
      const first = await a.take({ queue: "heavy", label: "first" });
      let second: HeldSlot | undefined;
      const waiting = b
        .take({ queue: "heavy", label: "second" })
        .then((slot) => (second = slot));
      await until(
        () => b.rows().some((r) => r.label === "second"),
        "the second command joined",
      );
      expect(b.rows().map((r) => [r.label, r.state])).toEqual([
        ["first", "running"],
        ["second", "waiting"],
      ]);
      expect(second).toBeUndefined();
      first.release();
      await waiting;
      expect(second?.queue).toBe("heavy");
      second?.release();
      expect(a.rows()).toEqual([]);
    } finally {
      a.close();
      b.close();
    }
  }, 60_000);

  it("gives the slot to the command that asked first", async () => {
    const home = temp("home");
    const [a, b] = twoQueues(home, { heavy: 1 });
    if (!a || !b) throw new Error("the test needs two queues");
    try {
      const held = await a.take({ queue: "heavy", label: "holder" });
      const order: string[] = [];
      const second = b
        .take({ queue: "heavy", label: "second" })
        .then((s) => (order.push("second"), s));
      await until(
        () => b.rows().some((r) => r.label === "second"),
        "the second command joined",
      );
      const third = b
        .take({ queue: "heavy", label: "third" })
        .then((s) => (order.push("third"), s));
      await until(
        () => b.rows().some((r) => r.label === "third"),
        "the third command joined",
      );
      held.release();
      const got = await second;
      // The third is still waiting: the slot went to the one that asked first.
      expect(order).toEqual(["second"]);
      got.release();
      (await third).release();
      expect(order).toEqual(["second", "third"]);
    } finally {
      a.close();
      b.close();
    }
  }, 60_000);

  it("never keeps a slot of a process that is gone", async () => {
    const home = temp("home");
    const [a] = twoQueues(home, { heavy: 1 });
    if (!a) throw new Error("the test needs a queue");
    try {
      // A holder whose process was killed, and a waiter that was killed before it.
      insertRow(home, {
        owner: "dead-holder",
        ticket: 1,
        pid: DEAD_PID,
        startedAt: Date.now(),
      });
      insertRow(home, {
        owner: "dead-waiter",
        ticket: 2,
        pid: DEAD_PID,
        startedAt: null,
      });
      const slot = await a.take({ queue: "heavy", label: "mine" });
      expect(a.rows().map((r) => r.label)).toEqual(["mine"]);
      slot.release();
      expect(a.rows()).toEqual([]);
    } finally {
      a.close();
    }
  }, 60_000);

  it("reports a slot held past the generous limit and never takes it away", async () => {
    const home = temp("home");
    const [a] = twoQueues(home, { heavy: 1 });
    if (!a) throw new Error("the test needs a queue");
    try {
      // This process holds it, so it is alive and its heartbeat is fresh; it started long ago.
      insertRow(home, {
        owner: "a long check",
        ticket: 1,
        pid: process.pid,
        startedAt: Date.now() - 5 * 60 * 60 * 1000,
      });
      let wait: QueueWait | undefined;
      const mine = a.take({
        queue: "heavy",
        label: "mine",
        onWaiting: (w) => (wait = w),
      });
      await until(() => wait !== undefined, "the command was told it waits");
      expect(wait?.longHold?.label).toBe("a long check");
      expect(wait?.longHold?.heldMs).toBeGreaterThan(4 * 60 * 60 * 1000);
      // Reported, not evicted: the long holder still has the slot.
      expect(a.rows().map((r) => [r.label, r.state])).toEqual([
        ["a long check", "running"],
        ["mine", "waiting"],
      ]);
      const db = new DatabaseSync(join(home, "runtime.db"));
      db.prepare(
        "DELETE FROM command_slots WHERE owner = 'a long check'",
      ).run();
      db.close();
      (await mine).release();
    } finally {
      a.close();
    }
  }, 60_000);

  it("gives a queue the machine does not declare its documented limit", () => {
    expect(queueLimit({ heavy: 4 }, "heavy")).toBe(4);
    // The `heavy` queue's default is a plain number, a starting point for the foreman to tune.
    expect(queueLimit({}, "heavy")).toBe(2);
    // A queue only a factory names runs one command at a time until the machine says otherwise.
    expect(queueLimit({ heavy: 4 }, "browser")).toBe(1);
  });
});
