// @module-tag data
/**
 * A queued task is started in the transaction that creates its task, and only as the queue still has
 * it (`src/runtime/queue-start.ts`), and whose turn it is for a task that is run by hand (`queue-desk.ts`).
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, it } from "vitest";
import { nextTurn } from "../../src/queue/choose.js";
import { MachineState } from "../../src/runtime/machine.js";
import { thisBuild } from "../../src/runtime/taking-over.js";
import { nextOf, QueueDesk } from "../../src/runtime/queue-desk.js";
import {
  QueueChangedError,
  startQueued,
} from "../../src/runtime/queue-start.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { closeBeforeRemoval, personEnv, present } from "./helpers.js";
import {
  homeInRepo,
  list,
  plan,
  queue,
  taskOf,
  tasksPerKey,
} from "./queue-start-kit.js";
import {
  home,
  oldBuild,
  queue as run,
  runner,
  useHome,
} from "./take-over-kit.js";

useHome({ parallelRuns: 2 });

/** What one process that could start tasks has: it reads the queue, and starts what it read. */
function process() {
  const runtime = openRuntime({ env: personEnv({ OFS_HOME: home }) });
  closeBeforeRemoval(() => runtime.close());
  const entry = present(runtime.factories()[0], "the factory");
  const at = { entry, store: runtime.store(entry) };
  const desk = new QueueDesk(runtime);
  const read = async () => {
    const asked = { waiting: [], held: () => undefined };
    const look = present(
      await desk.look(at, { ...asked, config: runtime.config() }),
      "a queue in use",
    );
    const turn = nextTurn(look.load);
    const next = present(nextOf(look.load, turn), "whose turn it is");
    if (turn === undefined || "other" in turn) throw new Error("no lane");
    const key = next.id;
    return { key, start: () => startQueued(runtime, at, look, { turn, key }) };
  };
  return { runtime, at, desk, read };
}

it("AC10: two that read the same queue start its next task once", async () => {
  await plan("X-a", []);
  await plan("X-b", []);
  const [one, two] = [await process().read(), await process().read()];
  expect([one.key, two.key]).toEqual(["X-a", "X-a"]);
  const done = await Promise.allSettled([one.start(), two.start()]);
  expect(done.map(({ status }) => status).toSorted()).toEqual([
    "fulfilled",
    "rejected",
  ]);
  const refused = done.find((r) => r.status === "rejected");
  expect(refused?.reason).toBeInstanceOf(QueueChangedError);
  expect(await tasksPerKey()).toEqual(new Map([["X-a", 1]]));
});

it("AC4: what was paused, moved or changed since it was read does not start, and leaves no task behind", async () => {
  await plan("X-a", []);
  const { read } = process();
  const changes = [
    ["pause", "X-a"],
    ["resume", "X-a"],
    ["pause"],
    ["resume"],
    ["set", "X-a", "--request", "Something else"],
  ];
  for (const [at, change] of changes.entries()) {
    if (at === 1 || at === 3) {
      await queue(...change);
      continue;
    }
    const { start } = await read();
    await queue(...change);
    await expect(start()).rejects.toThrow(QueueChangedError);
  }
  expect(await tasksPerKey()).toEqual(new Map());
  await (await read()).start();
  expect((await taskOf("X-a")).state).toBe("started");
  expect(await queue("history")).toMatch(/started X-a as t-\w+/);
});

it("a task by hand waits behind a lane that is owed a slot while a runner is there, and not without one", async () => {
  await plan("X-a", []);
  const { id } = await run("by hand");
  const { runtime, at, desk } = process();
  expect(await desk.isTurnOf(at, id, runtime.config())).toBe(true);
  const machine = MachineState.open({ OFS_HOME: home });
  closeBeforeRemoval(() => machine.close());
  const { held } = machine.acquireRuntimeLock({ build: thisBuild() });
  expect(await desk.isTurnOf(at, id, runtime.config())).toBe(false);
  // The runner says that it leaves the queued one alone.
  held?.tellHolds(
    JSON.stringify({ [`${at.entry.id}/queue:X-a`]: { text: "it is broken" } }),
  );
  expect(await desk.isTurnOf(at, id, runtime.config())).toBe(true);
  expect((await list()).pool?.next).toMatchObject({ why: "it is broken" });
  held?.release();
});

it("AC5: beside a runner that starts nothing queued, the queue says so and a task by hand does not wait", async () => {
  await plan("X-a", []);
  const { id } = await run("by hand");
  const { runtime, at, desk } = process();
  const machine = MachineState.open({ OFS_HOME: home });
  closeBeforeRemoval(() => machine.close());
  const isTurn = () => desk.isTurnOf(at, id, runtime.config());

  const now = machine.acquireRuntimeLock({ build: thisBuild() }).held;
  expect(await isTurn()).toBe(false);
  expect(await queue("list")).toContain("next: X-a: it is starting");
  machine.askToStop("after-steps", { kind: "person", name: "sam", via: "cli" });
  expect(await isTurn()).toBe(true);
  const stopping = await queue("list");
  expect(stopping).not.toMatch(/is starting|can start/);
  expect(stopping).toContain(
    "next: X-a: the runner is stopping and starts no more tasks (ofs start)",
  );
  now?.release();

  const older = { ...thisBuild(), beside: 1 };
  const before = machine.acquireRuntimeLock({ build: older }).held;
  expect(await isTurn()).toBe(true);
  const old = await queue("list");
  expect(old).not.toMatch(/is starting|can start/);
  expect(old).toContain("the runner is of a build from before the queue");
  before?.release();
});

it("a slot that another factory took of those they share is said to be what is missing", async () => {
  await plan("X-a", []);
  const machine = MachineState.open({ OFS_HOME: home });
  closeBeforeRemoval(() => machine.close());
  const { held } = machine.acquireRuntimeLock({ build: thisBuild() });
  for (const taskId of ["t-1", "t-2"])
    machine.tryAcquireSlot({ factoryId: "f-other", taskId, limit: 2 });
  expect((await list()).pool?.next).toMatchObject({
    key: "X-a",
    why: "every slot it shares with other factories is taken",
  });
  held?.release();
});

it("nothing of the queue starts while git cannot say what landed, and what is run by hand does", async () => {
  await homeInRepo(2);
  const { at } = process();
  const ref = join(dirname(at.entry.path), ".git/refs/remotes/origin/main");
  mkdirSync(dirname(ref), { recursive: true });
  writeFileSync(ref, `${"12".repeat(20)}\n`);
  await plan("X-a", []);
  const { asked } = await run("by hand");
  const runs = runner(oldBuild);
  await runs.said(/queue: its queue cannot be read: /);
  await asked;
  expect(await taskOf("X-a")).toMatchObject({ state: "queued" });
});
