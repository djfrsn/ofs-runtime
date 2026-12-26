// @module-tag data
/**
 * The queue changed from the tab Plans (docs/ui.md, "Changing the queue"): tasks moved within a lane,
 * to another and to the Backlog, lanes, and pauses, each by the act that `ofs queue` has too; and
 * what the page asks before it acts (`GET …/queue/steps`, `…/move`, `…/delete-lane`) is what then
 * happens.
 */
import { describe, expect, it } from "vitest";
import { isStep, type QueueTarget } from "../../src/app/act-queue.js";
import type { QueueView } from "../../src/queue/view.js";
import { useTemp } from "../runtime/helpers.js";
import { refusal } from "./act-helpers.js";
import { draftedIn } from "./queue-helpers.js";

const temp = useTemp();

const lane = ({ lanes }: QueueView, name: string) =>
  lanes.find((one) => one.name === name)?.tasks;
const SIDE = { lane: "Side", front: false };

/**
 * Main has X-1, X-2 and a feature of two, X-rank after X-find; Side has X-s, which needs X-rank, and the
 * Backlog X-later.
 */
async function queued() {
  const q = await draftedIn(temp("act-lanes"));
  const add = (key: string, ...more: string[]) =>
    q.person("add", key, "--title", `Task ${key}`, ...more);
  const find = ["--lane", "Main", "--feature", "Find"];
  await add("X-find", ...find);
  await add("X-rank", ...find, "--after", "X-find");
  await add("X-s", "--lane", "Side", "--after", "X-rank");
  await add("X-later", "--backlog");
  return q;
}
/** The address of what a move would do. */
function previewAt(keys: readonly string[], to: QueueTarget): string {
  const params = new URLSearchParams();
  for (const key of keys) params.append("key", key);
  if (to === "backlog") params.set("backlog", "1");
  else if (isStep(to)) throw new Error("a step has no preview");
  else if ("before" in to) params.set("before", to.before);
  else {
    if (to.lane !== undefined) params.set("lane", to.lane);
    if (to.front) params.set("front", "1");
  }
  return `/move?${params}`;
}

const places = ({ lanes, pool, backlog }: QueueView) => ({
  lanes: lanes.map(({ name, tasks }) => [name, tasks]),
  pool: pool?.tasks,
  backlog,
});

/** What breaks the rule of the order, in words. */
function broken({ lanes, pool, backlog, tasks }: QueueView): string[] {
  const after = new Map(tasks.map((task) => [task.key, task.after]));
  return [...lanes.map((one) => one.tasks), pool?.tasks ?? []].flatMap((keys) =>
    keys.flatMap((key, at) =>
      (after.get(key) ?? []).flatMap((needed) => [
        ...(keys.indexOf(needed) > at ? [`${key} before ${needed}`] : []),
        ...(backlog.includes(needed) ? [`${needed} is set aside`] : []),
      ]),
    ),
  );
}

describe("a move from the tab Plans", () => {
  it("AC1: stands where it was put with what it needs, as was asked before, and Undo puts everything back", async () => {
    const q = await queued();
    const before = places(await q.read());
    const cases: [QueueTarget, string, string[], string[]][] = [
      [
        { before: "X-1" },
        "Main",
        ["X-find", "X-rank", "X-1", "X-2"],
        ["X-find"],
      ],
      [
        { lane: "Side", front: true },
        "Side",
        ["X-find", "X-rank", "X-s"],
        ["X-find"],
      ],
      [{ before: "X-s" }, "Side", ["X-find", "X-rank", "X-s"], ["X-find"]],
    ];
    for (const [to, where, order, moved] of cases) {
      const would = await q.get(previewAt(["X-rank"], to));
      expect(would).toMatchObject({ moved, same: false });
      const done = await q.acted("move", { keys: ["X-rank"], to });
      expect(done).toMatchObject({ moved, order });
      expect(lane(await q.read(), where)).toEqual(order);
      await q.acted("undo", { change: done.change });
      expect(places(await q.read())).toEqual(before);
    }
    expect(
      await q.get(previewAt(["X-rank"], { before: "X-rank" })),
    ).toMatchObject({
      same: true,
    });
  });

  it("AC1, AC5: the menu has the steps, each other lane and the Backlog, with what comes along", async () => {
    const q = await queued();
    const steps = async (...keys: string[]) =>
      (await q.get(`/steps?${keys.map((key) => `key=${key}`).join("&")}`))
        .steps;
    expect(await steps("X-rank")).toEqual([
      { to: "top", moved: ["X-find"] },
      { to: "up", moved: ["X-find"] },
      { to: { lane: "Side", front: true }, moved: ["X-find"] },
      { to: "backlog", moved: ["X-s"] },
    ]);
    // A whole feature is asked for by its tasks.
    expect(await steps("X-find", "X-rank")).toEqual([
      { to: "top", moved: [] },
      { to: "up", moved: [] },
      { to: { lane: "Side", front: true }, moved: [] },
      { to: "backlog", moved: ["X-s"] },
    ]);
    // Out of the Backlog it goes behind what is planned.
    expect(await steps("X-later")).toEqual([
      { to: { lane: "Main", front: false }, moved: [] },
      { to: { lane: "Side", front: false }, moved: [] },
    ]);
  });

  it("AC5: goes to the Backlog with what needs it, and back to the end of a lane with what it needs", async () => {
    const q = await queued();
    await q.acted("move", { keys: ["X-find", "X-rank"], to: "backlog" });
    const aside = await q.read();
    expect(places(aside)).toMatchObject({
      lanes: [
        ["Main", ["X-1", "X-2"]],
        ["Side", []],
      ],
      backlog: ["X-later", "X-find", "X-rank", "X-s"],
    });
    const { moved } = await q.acted("move", { keys: ["X-s"], to: SIDE });
    expect(moved).toEqual(["X-find", "X-rank"]);
    await q.acted("move", {
      keys: ["X-later"],
      to: { lane: "Main", front: false },
    });
    expect(places(await q.read())).toMatchObject({
      lanes: [
        ["Main", ["X-1", "X-2", "X-later"]],
        ["Side", ["X-find", "X-rank", "X-s"]],
      ],
      backlog: [],
    });
  });

  it("AC2: many moves of any kind leave no task before one it needs, and none that needs one set aside", async () => {
    const q = await queued();
    const keys = ["X-1", "X-2", "X-find", "X-rank", "X-s", "X-later"];
    // The same moves at every run.
    let seed = 20261226;
    const pick = <T>(from: readonly T[]): T => {
      seed = (seed * 48271) % 2147483647;
      const one = from[seed % from.length];
      if (one === undefined) throw new Error("nothing to pick from");
      return one;
    };
    for (let move = 0; move < 40; move += 1) {
      const to = pick<QueueTarget>([
        "top",
        "up",
        "down",
        "end",
        "backlog",
        { before: pick(keys) },
        { lane: pick(["Main", "Side"]), front: pick([true, false]) },
      ]);
      await q.acted("move", { keys: [pick(keys)], to });
      const view = await q.read();
      expect(broken(view)).toEqual([]);
      const stands = [...view.lanes.flatMap((one) => one.tasks), view.backlog];
      expect(stands.flat().toSorted()).toEqual(keys.toSorted());
    }
  });

  it("AC7: a task that has started is not moved, and the refusal says so", async () => {
    const q = await queued();
    await q.start("X-1");
    const before = places(await q.read());
    for (const to of ["end", "backlog", SIDE] as const) {
      const refused = await q.send("move", { keys: ["X-1"], to });
      expect(refused.status).toBe(422);
      expect(refusal(refused).error).toContain("X-1 has started");
    }
    expect(places(await q.read())).toEqual(before);
  });
});

describe("a lane from the tab Plans", () => {
  it("AC3: is added, renamed and moved", async () => {
    const q = await queued();
    await q.acted("add-lane", { name: "Fixes" });
    await q.acted("rename-lane", { lane: "Side", name: "Pages" });
    await q.acted("order-lanes", { lanes: ["Fixes", "Main", "Pages"] });
    const { lanes } = await q.read();
    expect(lanes.map(({ name, tasks }) => [name, tasks.length])).toEqual([
      ["Fixes", 0],
      ["Main", 4],
      ["Pages", 1],
    ]);
    const twice = await q.send("add-lane", { name: "main" });
    expect(twice.status).toBe(422);
    expect(refusal(twice).error).toContain("there is a lane main already");
    expect(
      refusal(await q.send("rename-lane", { lane: "Fixes", name: "Main" }))
        .command,
    ).toContain("ofs queue lane rename Fixes Main");
  });

  it("AC3: is deleted as was said before: what waits goes to the Backlog, what runs beside it, and Undo brings it back", async () => {
    const q = await queued();
    await q.start("X-1");
    const before = places(await q.read());
    const would = await q.get("/delete-lane?lane=Main");
    expect(would).toMatchObject({
      moved: ["X-2", "X-find", "X-rank", "X-s"],
      beside: "Side",
    });
    const { change, moved } = await q.acted("delete-lane", { lane: "Main" });
    expect(moved).toEqual(would.moved);
    const after = await q.read();
    expect(places(after)).toMatchObject({
      lanes: [["Side", ["X-1"]]],
      backlog: ["X-later", "X-2", "X-find", "X-rank", "X-s"],
    });
    // It goes on: only where it is shown is another lane.
    expect(after.tasks.find(({ key }) => key === "X-1")?.state).toBe("started");
    await q.acted("undo", { change });
    expect(places(await q.read())).toEqual(before);
  });

  it("AC4: without the last one the queue is one pool that can be ordered, and a new lane takes it over", async () => {
    const q = await queued();
    await q.acted("delete-lane", { lane: "Side" });
    expect(await q.get("/delete-lane?lane=Main")).toMatchObject({
      beside: null,
    });
    await q.acted("delete-lane", { lane: "Main" });
    const { steps } = await q.get("/steps?key=X-1");
    expect(steps).toContainEqual({ to: { front: false }, moved: [] });
    for (const key of ["X-1", "X-2"])
      await q.acted("move", { keys: [key], to: { front: false } });
    expect(places(await q.read())).toMatchObject({
      lanes: [],
      pool: ["X-1", "X-2"],
    });
    await q.acted("move", { keys: ["X-2"], to: "up" });
    await q.acted("add-lane", { name: "Work" });
    expect(places(await q.read())).toMatchObject({
      lanes: [["Work", ["X-2", "X-1"]]],
    });
  });
});

describe("a pause from the tab Plans", () => {
  it("AC6: of the queue, a lane and a task are kept apart, and what is next stays next", async () => {
    const q = await queued();
    for (const key of ["X-2", "X-s"])
      await q.person("set", key, "--request", "Words");
    const states = async () => {
      const { paused, lanes, tasks } = await q.read();
      return [
        paused,
        lanes.find(({ name }) => name === "Side")?.paused,
        tasks.find(({ key }) => key === "X-1")?.paused,
      ];
    };
    const next = async () => (await q.read()).lanes[0]?.next?.key;
    const was = await next();
    await q.acted("pause", {});
    await q.acted("pause", { what: { lane: "Side" } });
    await q.acted("pause", { what: { task: "X-1" } });
    expect(await states()).toEqual([true, true, true]);
    expect(await next()).toBe(was);
    await q.acted("resume", {});
    expect(await states()).toEqual([false, true, true]);
    await q.acted("resume", { what: { lane: "Side" } });
    await q.acted("resume", { what: { task: "X-1" } });
    expect(await states()).toEqual([false, false, false]);
  });
});
