/**
 * What the executor asks the queue of heavy commands for, with a queue of the test's own: which
 * commands take a slot, and what a runtime that dies while a check waits leaves behind — the step
 * was never committed, so the next run asks for a slot again and the check runs on the same
 * attempt. A wait is no failed attempt, and while it lasts the task's own log says it waits
 * (docs/execution.md).
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SimulatedCrash } from "../../src/exec/errors.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { taskSlotWait } from "../../src/exec/queue-log.js";
import type { CommandQueue } from "../../src/exec/queue-types.js";
import { Store } from "../../src/exec/store.js";
import { drive, makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

/** A queue that reports a wait and then does what `act` says: crash, or hand over a slot. */
function stubQueue(act: (take: number) => void, freed: number[]): CommandQueue {
  let takes = 0;
  return {
    take: async (ask) => {
      takes += 1;
      const take = takes;
      ask.onWaiting?.({ queue: ask.queue, limit: 1, ahead: 2 });
      act(take);
      return {
        queue: ask.queue,
        waitedMs: 1234,
        release: () => freed.push(take),
      };
    },
  };
}

describe("which commands ask for a slot", () => {
  it("asks only for the commands a queue has, and names what waits", async () => {
    const asked: Array<{ queue: string; label: string }> = [];
    const queue: CommandQueue = {
      take: async (ask) => {
        asked.push({ queue: ask.queue, label: ask.label });
        return { queue: ask.queue, waitedMs: 0, release: () => undefined };
      },
    };
    const factory = makeFactory({
      name: "queue-which",
      root: join(ctx.home, "checkouts", "queue-which"),
      workers: { foreman: { role: "foreman" } },
      blueprint: {
        worker: "foreman",
        start: "work",
        stages: {
          work: {
            worker: "foreman",
            outputs: "A summary.",
            to: "end",
            gates: {
              release: {
                prompt: "Release it?",
                outputs: "yes or no",
                // An `openIf` is light unless the factory names a queue; this one names one.
                x: { openIf: { run: "node --version", queue: "browser" } },
              },
            },
            x: {
              checks: [
                // Heavy by default, and light because the factory says so.
                { name: "heavy-one", run: "node --version" },
                { name: "light-one", run: "node --version", queue: "none" },
              ],
            },
          },
        },
      },
    });
    const store = Store.open(factory);
    const agent = new FakeAgent(
      scriptTable([
        { kind: "stage", stage: "work", reply: reply.done({ summary: "ok" }) },
      ]),
      { sessions: store.sessions },
    );
    const executor = new Executor({ factory, store, driver: agent, queue });
    const task = executor.createTask("Run the checks.");
    const { outcome } = await drive(executor, task.id, [
      { gate: "release", text: "yes" },
    ]);
    expect(outcome.status).toBe("completed");
    expect(asked.map((a) => a.queue)).toEqual(["heavy", "browser"]);
    expect(asked[0]?.label).toContain("check heavy-one: node --version");
    expect(asked[1]?.label).toContain("openIf release: node --version");
    // Nothing was logged: a command that found a slot at once never waited.
    expect(store.eventsOf(task.id, ["slot.waiting", "slot.taken"])).toEqual([]);
    store.close();
  });
});

describe("a restart while a check waits for a slot", () => {
  it("asks for a slot again and uses no attempt", async () => {
    const factory = makeFactory({
      name: "queue-restart",
      root: join(ctx.home, "checkouts", "queue-restart"),
      workers: { foreman: { role: "foreman" } },
      blueprint: {
        worker: "foreman",
        start: "work",
        stages: {
          work: {
            worker: "foreman",
            outputs: "A summary.",
            to: "end",
            // `node --version` runs on every machine the suite runs on, and on both shells.
            x: { checks: [{ name: "gate", run: "node --version" }] },
          },
        },
      },
    });
    // A killed run keeps its lease; the next process takes it over once it is past its expiry,
    // which the test's clock reaches by itself (`test/exec/crash.test.ts` does the same).
    let offset = 0;
    const store = Store.open(factory, { now: () => Date.now() + offset });
    const freed: number[] = [];
    const agent = new FakeAgent(
      scriptTable([
        { kind: "stage", stage: "work", reply: reply.done({ summary: "ok" }) },
      ]),
      { sessions: store.sessions },
    );
    const build = (crashing: boolean): Executor =>
      new Executor({
        factory,
        store,
        driver: agent,
        queue: stubQueue((take) => {
          if (crashing && take === 1)
            throw new SimulatedCrash("killed while the check waited");
        }, freed),
      });
    const first = build(true);
    const task = first.createTask("Run the check.");
    let crashed = false;
    const { outcome } = await drive(first, task.id, [], () => {
      crashed = true;
      offset += 300_000;
      // While the runtime was away, the task's own log says a command of it waits for a slot.
      const waiting = taskSlotWait(store, present(store.getTask(task.id)));
      expect(waiting?.queue).toBe("heavy");
      expect(waiting?.what).toBe("check gate");
      expect(waiting?.message).toContain(
        "check gate waits for a slot of the heavy queue (2 ahead, 1 at a time)",
      );
      return build(false);
    });
    expect(crashed).toBe(true);
    expect(outcome.status).toBe("completed");
    // The step was asked for again: two waits, one slot taken, and one check at attempt 1.
    expect(store.eventsOf(task.id, ["slot.waiting"])).toHaveLength(2);
    expect(store.eventsOf(task.id, ["slot.taken"])).toHaveLength(1);
    const checks = store.eventsOf(task.id, ["check.ran"]);
    expect(checks.map((c) => [c.payload.passed, c.payload.attempt])).toEqual([
      [true, 1],
    ]);
    expect(store.eventsOf(task.id, ["output.rejected"])).toEqual([]);
    // One slot was taken and freed: the crashed run never got one, so it kept none.
    expect(freed).toHaveLength(1);
    // The wait is over, so nothing says the task waits any more.
    expect(
      taskSlotWait(store, present(store.getTask(task.id))),
    ).toBeUndefined();
    store.close();
  });
});

/** The value, or a failure that names what the test needed. */
function present<T>(value: T | undefined): T {
  if (value === undefined) throw new Error("the test needs the task's row");
  return value;
}
