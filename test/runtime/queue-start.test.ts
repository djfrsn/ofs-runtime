// @module-tag data
/**
 * The runner starts queued tasks by itself (docs/queue.md): real runner processes over a scratch
 * home, whose agent is a script that files hold. Nothing waits for a time.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { cli } from "./helpers.js";
import {
  allow,
  homeInRepo,
  idOf,
  list,
  ofs,
  plan,
  queue,
  repair,
  runningKeys,
  startOf,
  taskOf,
  tasksPerKey,
} from "./queue-start-kit.js";
import {
  eventsOf,
  FACTORY,
  home,
  newBuild,
  oldBuild,
  queue as run,
  runner,
  status,
  temp,
  until,
  useHome,
} from "./take-over-kit.js";

useHome({ parallelRuns: 2 });

/** Two lanes with a slot each: Search with a, b and c, Site with d and e. */
async function twoLanes() {
  await queue("lane", "add", "Search");
  await queue("lane", "add", "Site");
  const search = ["--lane", "Search"];
  const site = ["--lane", "Site"];
  return {
    a: await plan("X-a", search),
    b: await plan("X-b", search),
    c: await plan("X-c", search),
    d: await plan("X-d", site),
    e: await plan("X-e", site),
  };
}

it("AC1: starts a ready task by itself, with exactly the request, the criteria and the documents of the queue", async () => {
  const folder = temp("given");
  // Its one criterion holds a list, which stays one criterion.
  const criterion = "Given a cart:\n1. with a thing\n2. with two";
  writeFileSync(
    join(folder, "c.md"),
    `- ${criterion.replaceAll("\n", "\n  ")}`,
  );
  writeFileSync(join(folder, "design.md"), "# The design\n");
  const runs = runner(oldBuild);
  await runs.said(/runner started/);
  await queue(
    "add",
    "X-cart",
    "--title",
    "The cart",
    "--request",
    "Build it\n@write change.txt none",
    "--criteria",
    join(folder, "c.md"),
    "--attach",
    join(folder, "design.md"),
  );
  await runs.said(/waiting_gate/);

  const shown = await taskOf("X-cart");
  expect(shown.state).toBe("started");
  const events = await eventsOf({ id: await idOf("X-cart") });
  const created = events.find((e) => e.type === "task.created");
  expect(created?.payload).toMatchObject({
    request: shown.request,
    ticket: "X-cart",
    name: "The cart",
    criteria: shown.criteria.map((text, at) => ({ id: `AC${at + 1}`, text })),
  });
  expect(shown.criteria).toHaveLength(1);
  const attached = events.find((e) => e.type === "document.attached");
  expect(attached?.payload).toMatchObject({ name: "design.md" });
});

it("AC2, AC5, AC9: runs two lanes dry, each up to its slots and in its order, and lends what a lane does not use", async () => {
  const { a, b, c, d, e } = await twoLanes();
  const runs = runner(oldBuild, "--drain");
  await Promise.all([a.asked, d.asked]);
  expect(await runningKeys()).toEqual(["X-a", "X-d"]);
  expect(await startOf("X-a")).toMatchObject({ lane: "Search", why: "owed" });
  expect(await startOf("X-d")).toMatchObject({ lane: "Site", why: "owed" });
  const view = await list();
  expect(view.slots).toMatchObject({ total: 2, used: 2, own: false });
  expect(view.lanes.map(({ next }) => next)).toMatchObject([
    { key: "X-b", ready: true },
    { key: "X-e", ready: true },
  ]);

  d.go();
  await e.asked;
  expect(await runningKeys()).toEqual(["X-a", "X-e"]);
  e.go();
  // Site has nothing left: its slot is lent to Search.
  await b.asked;
  expect(await runningKeys()).toEqual(["X-a", "X-b"]);
  expect(await startOf("X-b")).toEqual({
    key: "X-b",
    lane: "Search",
    why: "lent",
    by: "alone",
    running: 1,
    slots: 1,
    used: 1,
    total: 2,
  });
  expect((await list()).lanes[0]).toMatchObject({ lent: 1 });
  expect(await ofs("show", await idOf("X-b"))).toContain(
    "started by the queue: X-b, from lane Search: it was lent a free slot (1 of its 1 running, 1 of 2 in the factory)",
  );
  expect(await ofs("log", await idOf("X-b"))).toContain(
    "started by the queue as X-b, from lane Search: it was lent a free slot",
  );
  a.go();
  await c.asked;
  b.go();
  c.go();
  expect(await runs.exited, runs.out).toBe(0);
  expect((await list()).tasks.map(({ state }) => state)).toEqual(
    Array(5).fill("started"),
  );
});

it("AC3: a task starts once the one it waits for has landed, which the runner finds out itself, and nothing of a draft or the Backlog does", async () => {
  const { lands } = await homeInRepo(2);
  const first = await plan("X-first", []);
  const then = await plan("X-then", ["--after", "X-first"]);
  await plan("X-later", ["--backlog"]);
  await queue("draft", "new", "Ideas");
  const text = join(temp("draft"), "c.md");
  writeFileSync(text, "- It is there");
  await queue(
    "draft",
    "add",
    "Ideas",
    "X-idea",
    "--title",
    "An idea",
    "--request",
    "Do it",
    "--criteria",
    text,
  );
  const runs = runner(oldBuild);
  await first.asked;
  first.go();
  const id = await idOf("X-first");
  await runs.said(new RegExp(`${id} waiting_gate at gate ship`));
  const gate = /at gate ship \((g-\w+)\)/.exec(runs.out)?.[1] ?? "";
  // A slot is free, and what it waits for is done but for the landing.
  expect((await list()).pool?.next).toEqual({
    key: "X-then",
    task: null,
    ready: false,
    why: "it waits until X-first landed",
  });
  expect((await taskOf("X-then")).state).toBe("queued");
  lands("X-first");
  await ofs("answer", gate, "approve", "--no-run");
  await then.asked;
  expect((await taskOf("X-first")).state).toBe("landed");
  expect([...(await tasksPerKey()).keys()].toSorted()).toEqual([
    "X-first",
    "X-then",
  ]);
});

it("AC3, AC4: a task to check again starts with what changed at the end of its request, and one whose ticket has landed is gone past", async () => {
  const { lands, fetch } = await homeInRepo(2);
  const criteria = join(temp("again"), "c.md");
  writeFileSync(criteria, "- It is there");
  const request = "Say it in README.md\n@write change.txt none";
  for (const key of ["X-there", "X-next"])
    await queue(
      "add",
      key,
      "--title",
      key,
      "--request",
      request,
      "--criteria",
      criteria,
    );
  lands("X-there", "# another shop\n");
  fetch();
  const runs = runner(oldBuild, "--drain");
  expect(await runs.exited, runs.out).toBe(0);

  const events = await eventsOf({ id: await idOf("X-next") });
  const created = events.find((e) => e.type === "task.created");
  if (created?.type !== "task.created") throw new Error("not created");
  const [before, since] = created.payload.request.split(
    "\n\n## Changed since this was written\n",
  );
  expect(before).toBe(request);
  expect(since).toMatch(/- README\.md changed in \w{9} \(Do it\)/);
  // What a person wrote is as it was.
  expect((await taskOf("X-next")).request).toBe(request);

  expect(await taskOf("X-there")).toMatchObject({
    state: "queued",
    taskId: null,
  });
  const { pool } = await list();
  expect(pool?.next).toMatchObject({ key: "X-there", ready: false });
  expect(await queue("list")).toMatch(
    /next: X-there.*its ticket is already on the branch it lands on, in \w{9}/,
  );
});

it("AC4: a paused lane, task or queue starts nothing new, what runs goes on, and it holds after a restart and a takeover", async () => {
  const { a, b, d, e } = await twoLanes();
  await queue("pause", "--lane", "Search");
  const first = runner(oldBuild);
  await Promise.all([d.asked, e.asked]);
  expect(await runningKeys()).toEqual(["X-d", "X-e"]);
  await queue("pause", "X-a");
  await queue("resume", "--lane", "Search");
  d.go();
  await b.asked;
  expect((await taskOf("X-a")).state).toBe("queued");
  await queue("pause");
  e.go();
  await first.said(new RegExp(`${await idOf("X-e")} waiting_gate`));
  await queue("resume", "X-a");

  const second = runner(newBuild, "--take-over");
  await second.said(/took over/);
  // What the old one runs goes on; a task by hand shows that the new one looked, and starts it.
  const byHand = await run("by hand");
  await byHand.asked;
  expect((await taskOf("X-a")).state).toBe("queued");
  b.go();
  byHand.go();
  await first.exited;
  await second.said(new RegExp(`${byHand.id} waiting_gate`));
  await ofs("stop");
  await second.exited;

  const third = runner(newBuild, "--drain");
  expect(await third.exited, third.out).toBe(0);
  const view = await list();
  expect(view.paused).toBe(true);
  expect(view.lanes[0]?.next?.why).toBe("the queue is paused");
  expect((await taskOf("X-a")).state).toBe("queued");

  await queue("resume");
  runner(newBuild);
  await a.asked;
});

it("AC5: a lowered number stops nothing and starts nothing until fewer run, and a raised one starts at once", async () => {
  await allow(3);
  await queue("slots", "total", "3");
  const [a, b, c, d] = [
    await plan("X-a", []),
    await plan("X-b", []),
    await plan("X-c", []),
    await plan("X-d", []),
  ];
  const runs = runner(oldBuild);
  await Promise.all([a.asked, b.asked, c.asked]);
  await queue("slots", "total", "1");
  a.go();
  await runs.said(new RegExp(`${await idOf("X-a")} waiting_gate`));
  b.go();
  await runs.said(new RegExp(`${await idOf("X-b")} waiting_gate`));
  // The runner says how a run ended before it gives its slot back.
  await until(() => (status().slots.length === 1 ? true : undefined));
  expect(await runningKeys()).toEqual(["X-c"]);
  expect((await taskOf("X-d")).state).toBe("queued");
  expect((await list()).pool?.next?.why).toBe(
    "every slot is taken; it gets the next free one",
  );
  await queue("slots", "total", "2");
  await d.asked;
  expect(await runningKeys()).toEqual(["X-c", "X-d"]);
});

it("AC8: a started task that was cancelled or failed does not start again until a person puts it back, and the queue says so", async () => {
  const a = await plan("X-a", []);
  const b = await plan("X-b", [], "fail");
  const first = runner(oldBuild);
  await Promise.all([a.asked, b.asked]);
  const id = await idOf("X-a");
  a.go();
  await first.said(new RegExp(`${id} waiting_gate`));
  await ofs("cancel", id);
  b.go();
  const failed = await idOf("X-b");
  await first.said(new RegExp(`${failed} failed`));
  await ofs("stop");
  await first.exited;

  const drained = runner(oldBuild, "--drain");
  expect(await drained.exited, drained.out).toBe(0);
  expect(await taskOf("X-a")).toMatchObject({ state: "cancelled", taskId: id });
  const said = await queue("list");
  expect(said).toContain(
    `X-a  Task X-a  (cancelled as ${id}: retry that, or put this back)`,
  );
  expect(said).toContain(
    `X-b  Task X-b  (failed as ${failed}: retry that, or put this back)`,
  );
  expect(await tasksPerKey()).toEqual(
    new Map([
      ["X-a", 1],
      ["X-b", 1],
    ]),
  );

  await queue("put-back", "X-a");
  expect((await taskOf("X-a")).canStart).toBe(true);
  const again = runner(oldBuild, "--drain");
  expect(await again.exited, again.out).toBe(0);
  expect(await taskOf("X-a")).toMatchObject({ state: "started" });
  expect(await idOf("X-a")).not.toBe(id);
  expect((await tasksPerKey()).get("X-a")).toBe(2);
});

it("AC3: a failed task that is paused, changed and resumed while the runner is there starts with the changed text", async () => {
  const a = await plan("X-a", [], "fail");
  const runs = runner(oldBuild);
  a.go();
  await runs.said(/X-a[\s\S]* failed/);
  const failed = await idOf("X-a");
  await queue("pause", "X-a");
  await queue("set", "X-a", "--request", "Another way\n@write change.txt none");
  expect(await queue("list")).toContain(
    `(failed as ${failed}, paused: resume it to start it again)`,
  );
  expect(await queue("resume", "X-a")).toContain("resumed X-a and put it back");
  await runs.said(/waiting_gate/);
  const next = await idOf("X-a");
  expect(next).not.toBe(failed);
  const [created] = await eventsOf({ id: next });
  expect(created?.payload).toMatchObject({
    request: "Another way\n@write change.txt none",
  });
});

it("AC10: during a takeover each queued task is started once", async () => {
  await allow(3);
  await queue("slots", "total", "3");
  const keys = ["X-a", "X-b", "X-c", "X-d", "X-e", "X-f"];
  const all = [];
  for (const key of keys) all.push(await plan(key, []));
  const old = runner(oldBuild);
  await all[0]?.asked;
  const next = runner(newBuild, "--take-over");
  await next.said(/took over/);
  for (const one of all) one.go();
  await old.exited;
  await next.said(/(waiting_gate[\s\S]*){3}/);
  await until(() => (status().slots.length === 0 ? true : undefined));
  await Promise.all(all.map(({ asked }) => asked));
  expect(await tasksPerKey()).toEqual(new Map(keys.map((key) => [key, 1])));
  for (const key of keys)
    expect(
      (await eventsOf({ id: await idOf(key) })).filter(
        ({ type }) => type === "queue.started",
      ),
    ).toHaveLength(1);
});

it("AC6: a repair starts at once in the slot kept for it, though every slot for tasks is taken, and without one it takes the next that frees", async () => {
  await queue("slots", "total", "2");
  await queue("slots", "repairs", "1");
  const a = await plan("X-a", []);
  const b = await plan("X-b", []);
  const c = await plan("X-c", []);
  runner(oldBuild);
  await a.asked;
  // The kept slot is lent to nobody.
  expect(await list()).toMatchObject({
    slots: { used: 1, repairs: 1, own: true },
    pool: {
      next: {
        key: "X-b",
        why: "every slot but those kept for repairs is taken; it gets the next free one",
      },
    },
  });
  const mend = await repair("mend");
  await mend.asked;
  expect(status().slots).toHaveLength(2);
  expect((await list()).slots.running.repairs).toBe(1);
  mend.go();
  await until(() => (status().slots.length === 1 ? true : undefined));
  expect((await taskOf("X-b")).state).toBe("queued");

  await queue("slots", "repairs", "0");
  await b.asked;
  const more = await repair("more");
  await until(() =>
    status().waiting.some(({ taskId }) => taskId === more.id)
      ? true
      : undefined,
  );
  a.go();
  await more.asked;
  expect((await taskOf("X-c")).state).toBe("queued");
  more.go();
  await c.asked;
});

it("says why it could not start a task, and starts the others", async () => {
  await queue("add", "X-long", "--title", "L", "--request", "Do it");
  const text = join(temp("many"), "c.md");
  writeFileSync(text, "- It is there");
  await queue("set", "X-long", "--criteria", text, "--branch", "no..branch");
  const b = await plan("X-b", []);
  const runs = runner(oldBuild);
  await runs.said(/X-long: it could not be started: /);
  await b.asked;
  await until(() => status().runtimeProcess?.holds?.includes("X-long"));
  const long = await taskOf("X-long");
  expect(long.state).toBe("queued");
  expect(long.held).toContain("it could not be started: ");
  expect((await tasksPerKey()).has("X-long")).toBe(false);
});

it("counts a task that is run by hand in the lane Unplanned, which has no slots, and lets the lanes go first", async () => {
  const a = await plan("X-a", []);
  const b = await plan("X-b", []);
  const runs = runner(oldBuild);
  await Promise.all([a.asked, b.asked]);
  const byHand = await run("by hand");
  const c = await plan("X-c", []);
  a.go();
  // The pool has two slots and runs one: it is owed the free one.
  await c.asked;
  expect(status().slots.map(({ taskId }) => taskId)).not.toContain(byHand.id);
  expect((await list()).unplanned).toMatchObject({
    name: "Unplanned",
    slots: 0,
    next: { key: null, task: byHand.id, ready: true },
  });
  b.go();
  await byHand.asked;
  byHand.go();
  await runs.said(new RegExp(`${byHand.id} waiting_gate`));
  // The runner says how a run ended before it gives its slot back.
  await until(() =>
    status().slots.some(({ taskId }) => taskId === byHand.id)
      ? undefined
      : true,
  );
  expect((await list()).unplanned).toBeUndefined();
});

it("AC7: with an empty queue the runner starts what is run by hand, as many at once as the config says", async () => {
  const tasks = [await run("one"), await run("two"), await run("three")];
  const runs = runner(oldBuild);
  await runs.said(/up to 2 tasks at a time/);
  await Promise.all([tasks[0]?.asked, tasks[1]?.asked]);
  expect(status().slots).toHaveLength(2);
  tasks[0]?.go();
  await tasks[2]?.asked;
  const { out } = await cli(["queue", "list", "--json", "--factory", FACTORY], {
    home,
  });
  expect(JSON.parse(out)).toMatchObject({ version: 0, tasks: [] });
});
