// @module-tag data
/**
 * The slots changed from the control room (docs/queue.md, "Pauses and slots"): the factory's number,
 * what a lane has, a line dragged between two lanes and what is kept for other work, each as
 * `ofs queue` changes it; and every factory of the machine with its number (`GET /api/slots`).
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it } from "vitest";
import type { QueueView } from "../../src/queue/view.js";
import type { SlotsResponse } from "../../src/ui/server/api/slots-types.js";
import { registerFactory } from "../../src/registry/registry.js";
import { RUNTIME_ACTOR } from "../../src/exec/actor.js";
import { factoryPaths } from "../../src/exec/home.js";
import { Store } from "../../src/exec/store.js";
import { personEnv, useTemp, writeFactory } from "../runtime/helpers.js";
import { AGENT, refusal } from "./act-helpers.js";
import { draftedIn } from "./queue-helpers.js";

const temp = useTemp();
const drafted = (started?: NodeJS.ProcessEnv) =>
  draftedIn(temp("act-slots"), started === undefined ? {} : { started });

const lanesOf = ({ lanes }: QueueView) =>
  Object.fromEntries(lanes.map(({ name, slots }) => [name, slots]));
/** The lanes and what is reserved, which are the factory's number together. */
const sumOf = ({ lanes, slots }: QueueView) =>
  lanes.reduce((all, lane) => all + lane.slots, 0) +
  slots.benchmarks +
  slots.automations +
  slots.repairs;

it("AC1, AC2: the factory's number, a lane and what is reserved add up after every change, and tasks keep one", async () => {
  const q = await drafted();
  await q.allow(8);
  await q.acted("add-lane", { name: "Third" });
  await q.acted("slots", { what: "total", slots: 8 });
  await q.acted("lane-slots", { lane: "Third", slots: 2 });
  await q.acted("lane-slots", { lane: "Main", slots: 4 });
  expect(lanesOf(await q.read())).toEqual({ Main: 4, Side: 2, Third: 2 });
  // A line between two lanes leaves the third alone.
  const { summary } = await q.acted("lane-slots", {
    lane: "Main",
    slots: 1,
    with: "Side",
  });
  expect(summary).toBe("set the slots of the lane Main to 1, and of Side to 5");
  expect(lanesOf(await q.read())).toEqual({ Main: 1, Side: 5, Third: 2 });
  const beyond = await q.send("lane-slots", {
    lane: "Main",
    slots: 7,
    with: "Side",
  });
  expect(beyond.status).toBe(422);
  expect(refusal(beyond)).toMatchObject({
    error: "Main and Side have 6 slots together",
    command: expect.stringContaining("ofs queue lane slots Main 7 --with Side"),
  });
  for (const what of ["benchmarks", "automations", "repairs"]) {
    await q.acted("slots", { what, slots: 2 });
    const view = await q.read();
    expect(sumOf(view)).toBe(8);
    expect(view.slots).toMatchObject({ [what]: 2 });
  }
  const none = await q.send("slots", { what: "total", slots: 6 });
  expect(none.status).toBe(422);
  expect(refusal(none).error).toContain("tasks keep at least one slot");
  await q.acted("slots", { what: "total", slots: 7 });
  const view = await q.read();
  expect(view.slots.tasks).toBe(1);
  expect(sumOf(view)).toBe(7);
});

it("AC1: an agent's control room changes the lanes and what is reserved, and not the factory's number", async () => {
  const q = await drafted(AGENT);
  const refused = await q.send("slots", { what: "total", slots: 9 });
  expect(refused.status).toBe(422);
  expect(refusal(refused)).toMatchObject({
    error: expect.stringContaining(
      "how many tasks run at once is for a person to set",
    ),
    command: expect.stringContaining("ofs queue slots total 9"),
  });
  await q.acted("lane-slots", { lane: "Main", slots: 2 });
  const first = await q.send("slots", { what: "repairs", slots: 1 });
  expect(first.status).toBe(422);
  expect((await q.read()).slots).toMatchObject({ own: false, repairs: 0 });
  await q.person("slots", "total", "2");
  await q.acted("slots", { what: "repairs", slots: 1 });
  expect((await q.read()).slots).toMatchObject({ total: 2, repairs: 1 });
});

it("AC5: every factory is listed with its number, whether it is its own, and what the machine has in all", async () => {
  const q = await drafted();
  const read = async (): Promise<SlotsResponse> =>
    JSON.parse((await q.r.get("/api/slots")).body);
  const { version } = await q.read();
  expect(await read()).toMatchObject({
    factories: [
      { id: q.factory, running: 0, slots: 2, own: false, reserved: 0, version },
    ],
    total: 2,
  });
  await q.acted("slots", { what: "benchmarks", slots: 1 });
  const beyond = await q.send("slots", { what: "total", slots: 5 });
  expect(beyond.status).toBe(422);
  expect(refusal(beyond).error).toContain("raise limits.parallelRuns");
  await q.allow(5);
  await q.acted("slots", { what: "total", slots: 5 });
  expect(await read()).toMatchObject({
    factories: [{ slots: 5, own: true, reserved: 1 }],
    total: 5,
  });
});

it("AC4: a factory whose queue cannot be read is named, and the others are answered", async () => {
  const dir = temp("act-slots-broken");
  const q = await draftedIn(dir);
  const env = personEnv({ OFS_HOME: join(dir, "home") });
  const stateOf = async (name: string) => {
    const root = writeFactory(join(dir, name), { name, repositories: [] });
    const { factory } = await registerFactory(root, { env });
    const of = { name, root: factory.path };
    Store.open(of, { env }).close();
    return { id: factory.id, name, file: factoryPaths(of, env).stateDb };
  };
  // One whose store is no database, and one whose queue holds what none does.
  const torn = await stateOf("torn");
  writeFileSync(torn.file, "not a database");
  const odd = await stateOf("odd");
  const store = Store.open({ name: "odd", root: join(dir, "odd") }, { env });
  store.queue.add(
    {
      actor: RUNTIME_ACTOR,
      kind: "slots",
      summary: "set",
      diffs: [{ thing: "queue", field: "total", old: null, new: 3 }],
      aside: false,
      undoes: null,
    },
    store.now(),
  );
  store.close();
  const db = new DatabaseSync(odd.file);
  db.exec("UPDATE queue_fields SET value = '\"many\"' WHERE field = 'total'");
  db.close();
  const sent = await q.r.get("/api/slots");
  expect(sent.status, sent.body).toBe(200);
  const answer: SlotsResponse = JSON.parse(sent.body);
  expect(answer.factories.map(({ id }) => id)).toEqual([q.factory]);
  expect(answer.unreadable).toEqual(
    [torn, odd].map(({ id, name }) => ({ id, name })),
  );
  expect(answer.total).toBe(2);
  expect(sent.body).not.toContain(dir);
});
