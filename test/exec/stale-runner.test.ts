// @module-tag data
/**
 * A runner that returns after another took its task over, or after a person cancelled it: the
 * reference schedule of section 1 of docs/design/runtime-verification.md and its variants. The
 * order of every step is the test's own (`held-runners.ts`).
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LeaseLostError, TaskBusyError } from "../../src/exec/errors.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { reply } from "../../src/exec/fake-agent.js";
import { cancelTask } from "../../src/exec/interventions.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import type { Store } from "../../src/exec/store.js";
import type { EffectiveFactory } from "../../src/model/types.js";
import {
  HeldRunner,
  heldTurn,
  TestClock,
  type HeldTurn,
  type RunnerEvent,
} from "./held-runners.js";
import { makeFactory, useTempHome } from "./helpers.js";

const ctx = useTempHome();

/** Two stages in a row, so that a runner that goes on is seen asking for the second. */
function twoStages(): EffectiveFactory {
  return makeFactory({
    name: "relay",
    root: join(ctx.home, "checkouts", "relay"),
    workers: { writer: { role: "foreman" } },
    blueprint: {
      worker: "writer",
      start: "draft",
      stages: {
        draft: { worker: "writer", to: "polish" },
        polish: { worker: "writer", to: "end" },
      },
    },
  });
}

/** What a turn that is kept leaves behind: the position, the outputs and the transcript. */
function kept(store: Store, taskId: string) {
  return {
    position: store.getPosition(taskId),
    outputs: store.outputs(taskId),
    turns: store.turns(taskId).length,
  };
}

const types = (events: OfsEvent[]) => events.map((e) => e.type);

function expectReplayAgrees(store: Store, taskId: string): void {
  expect(rebuildTaskState(store.events(taskId))).toEqual(
    store.taskState(taskId),
  );
}

function expectLeaseLost(event: RunnerEvent): void {
  expect(event).toMatchObject({
    kind: "threw",
    error: expect.any(LeaseLostError),
  });
}

/** Runner A stalled in the turn of `draft`; `checkpoint` is what was committed before it. */
async function stalled() {
  const factory = twoStages();
  const clock = new TestClock();
  const a = new HeldRunner(factory, clock);
  const taskId = a.executor.createTask("Write a note.").id;
  const aTurn = heldTurn(await a.start(taskId));
  expect(aTurn.request.meta.stage).toBe("draft");
  const aOwner = a.store.leaseOwner(taskId)?.owner;
  const checkpoint = kept(a.store, taskId);
  expect(checkpoint).toMatchObject({
    position: { phase: { kind: "turn", stage: "draft" } },
    outputs: {},
    turns: 0,
  });
  return { factory, clock, taskId, a, aTurn, aOwner, checkpoint };
}

/** A's lease expired and B took the task over: both are in the turn of `draft`. */
async function takenOver() {
  const s = await stalled();
  s.clock.expireLeases();
  const b = new HeldRunner(s.factory, s.clock);
  const bTurn = heldTurn(await b.start(s.taskId));
  expect(bTurn.request.meta.stage).toBe("draft");
  return { ...s, b, bTurn };
}

function cancel(store: Store, taskId: string): void {
  cancelTask(store, taskId, { by: "someone", channel: "cli" });
}

/**
 * B's turn returns on a cancelled task: B stops with nothing kept, and all it adds to the log is
 * that it stopped.
 */
async function expectDropped(
  s: { a: HeldRunner; b: HeldRunner; taskId: string },
  turn: HeldTurn,
): Promise<void> {
  const before = kept(s.a.store, s.taskId);
  const log = s.a.store.events(s.taskId);
  expect(log.at(-1)?.type).toBe("task.cancelled");
  turn.release(reply.done({ by: "B, after the cancel" }));
  expect(await s.b.next()).toMatchObject({
    kind: "ended",
    outcome: { status: "cancelled" },
  });
  expect(s.a.store.getTask(s.taskId)?.status).toBe("cancelled");
  expect(kept(s.a.store, s.taskId)).toEqual(before);
  expect(types(s.a.store.events(s.taskId).slice(log.length))).toEqual([
    "runner.stopped",
  ]);
}

describe("a runner that returns after another took over", () => {
  it("gives the task to the second runner with nothing of the first one's turn committed", async () => {
    const { a, aTurn, aOwner, b, taskId, checkpoint } = await takenOver();

    const owner = b.store.leaseOwner(taskId)?.owner;
    expect(owner).toBeDefined();
    expect(owner).not.toBe(aOwner);
    const events = b.store.events(taskId);
    expect(
      events.filter((e) => e.type === "runner.started").at(-1)?.payload,
    ).toEqual({ runner: owner, takeover: { previousRunner: aOwner } });

    expect(aTurn.pending).toBe(true);
    expect(types(events)).not.toContain("turn.completed");
    expect(kept(b.store, taskId)).toEqual(checkpoint);
    expect(kept(a.store, taskId)).toEqual(checkpoint);
  });

  it("refuses the first runner's result before the second commits, and keeps the second's", async () => {
    const { a, aTurn, b, bTurn, taskId, checkpoint } = await takenOver();
    const log = b.store.events(taskId);
    const lease = b.store.leaseOwner(taskId);

    aTurn.release(reply.done({ by: "A" }));
    expectLeaseLost(await a.next());
    expect(kept(b.store, taskId)).toEqual(checkpoint);
    expect(b.store.events(taskId)).toEqual(log);
    // A does not give B's lease back on its way out either.
    expect(b.store.leaseOwner(taskId)).toEqual(lease);

    bTurn.release(reply.done({ by: "B" }));
    expect(heldTurn(await b.next()).request.meta.stage).toBe("polish");
    expect(b.store.outputs(taskId)).toEqual({
      draft: { visit: 1, outputs: { by: "B" } },
    });
    expectReplayAgrees(b.store, taskId);
  });

  it("stays cancelled at its position when the second runner returns, also after a restart", async () => {
    const s = await takenOver();
    const { factory, clock, taskId, a, aTurn, b, bTurn, checkpoint } = s;
    aTurn.release(reply.done({ by: "A" }));
    expectLeaseLost(await a.next());

    cancel(a.store, taskId);
    await expectDropped(s, bTurn);
    expect(kept(a.store, taskId)).toEqual(checkpoint);

    const log = a.store.events(taskId);
    a.store.close();
    b.store.close();
    const resumed = new HeldRunner(factory, clock);
    // The first thing the resumed run does is end: it asked its agent for nothing.
    expect(await resumed.start(taskId)).toMatchObject({
      kind: "ended",
      outcome: { status: "cancelled" },
    });
    expect(resumed.store.events(taskId)).toEqual(log);
    expect(kept(resumed.store, taskId)).toEqual(checkpoint);
    expectReplayAgrees(resumed.store, taskId);
  });
});

describe("variants of the schedule", () => {
  it("keeps what the second runner committed before the cancel, and nothing after it", async () => {
    const s = await takenOver();
    const { taskId, a, aTurn, b, bTurn } = s;
    bTurn.release(reply.done({ by: "B" }));
    const polish = heldTurn(await b.next());
    expect(polish.request.meta.stage).toBe("polish");
    const committed = kept(b.store, taskId);
    expect(committed).toMatchObject({
      position: { phase: { kind: "turn", stage: "polish" } },
      outputs: { draft: { visit: 1, outputs: { by: "B" } } },
      turns: 1,
    });

    cancel(a.store, taskId);
    await expectDropped(s, polish);
    expect(b.store.leaseOwner(taskId)).toBeUndefined();

    // A returns last of all, when nobody holds the lease.
    const log = b.store.events(taskId);
    aTurn.release(reply.done({ by: "A" }));
    expectLeaseLost(await a.next());
    expect(b.store.events(taskId)).toEqual(log);
    expect(kept(b.store, taskId)).toEqual(committed);
    expectReplayAgrees(b.store, taskId);
  });

  it("keeps the first runner's result when it returns after its lease expired but before a takeover", async () => {
    const { factory, clock, taskId, a, aTurn, aOwner } = await stalled();
    clock.expireLeases();
    aTurn.release(reply.done({ by: "A" }));
    const late = heldTurn(await a.next());
    expect(late.request.meta.stage).toBe("polish");
    const committed = kept(a.store, taskId);
    expect(committed.outputs).toEqual({
      draft: { visit: 1, outputs: { by: "A" } },
    });

    // Its commit renewed the lease, so a second runner is refused until that one expires too.
    const b = new HeldRunner(factory, clock);
    expect(await b.start(taskId)).toMatchObject({
      kind: "threw",
      error: expect.any(TaskBusyError),
    });
    expect(a.store.leaseOwner(taskId)?.owner).toBe(aOwner);

    clock.expireLeases();
    const bTurn = heldTurn(await b.start(taskId));
    expect(bTurn.request.meta.stage).toBe("polish");
    late.release(reply.done({ by: "A, too late" }));
    expectLeaseLost(await a.next());
    expect(kept(b.store, taskId)).toEqual(committed);

    bTurn.release(reply.done({ by: "B" }));
    expect(await b.next()).toMatchObject({
      kind: "ended",
      outcome: { status: "completed" },
    });
    expect(b.store.outputs(taskId)).toEqual({
      draft: { visit: 1, outputs: { by: "A" } },
      polish: { visit: 1, outputs: { by: "B" } },
    });
    expectReplayAgrees(b.store, taskId);
  });

  it("asks a dead runner's turn again once its lease expired, and the dead one cannot return", async () => {
    const { factory, clock, taskId, a, aTurn, aOwner, checkpoint } =
      await stalled();
    await a.kill(aTurn);
    expect(() => aTurn.release(reply.done({ by: "A" }))).toThrow(
      /already ended/,
    );

    // The dead runner gave nothing back: its lease stands until it expires.
    const b = new HeldRunner(factory, clock);
    expect(b.store.leaseOwner(taskId)?.owner).toBe(aOwner);
    expect(await b.start(taskId)).toMatchObject({
      kind: "threw",
      error: expect.any(TaskBusyError),
    });

    clock.expireLeases();
    const bTurn = heldTurn(await b.start(taskId));
    expect(bTurn.request.meta.stage).toBe("draft");
    expect(kept(b.store, taskId)).toEqual(checkpoint);

    bTurn.release(reply.done({ by: "B" }));
    expect(heldTurn(await b.next()).request.meta.stage).toBe("polish");
    expect(b.store.outputs(taskId)).toEqual({
      draft: { visit: 1, outputs: { by: "B" } },
    });
    // Asked twice and announced twice; completed once.
    const draft = types(
      b.store.events(taskId).filter((e) => e.stage === "draft"),
    );
    expect(draft.filter((t) => t === "turn.started")).toHaveLength(2);
    expect(draft.filter((t) => t === "turn.completed")).toHaveLength(1);
    expectReplayAgrees(b.store, taskId);
  });
});
