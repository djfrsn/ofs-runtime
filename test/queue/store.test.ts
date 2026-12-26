// @module-tag data
/**
 * The queue as the store keeps it: each change, what is refused, and what the record says of it
 * (docs/queue.md).
 */
import { describe, expect, it } from "vitest";
import { renameDraft, seeDraft } from "../../src/queue/drafts.js";
import { dropTask, restoreTask, setTask } from "../../src/queue/edits.js";
import { pause } from "../../src/queue/pause.js";
import { deleteLane, renameLane } from "../../src/queue/lanes.js";
import type { SomeContent } from "../../src/queue/model.js";
import { setLaneSlots, setSlots } from "../../src/queue/slots.js";
import { changeQueue, endEditing, markSeen } from "../../src/queue/write.js";
import { useTemp } from "../runtime/helpers.js";
import { DETAILS, keysIn, openQueue, taskIn } from "./helpers.js";

const temp = useTemp();
const opened = () => openQueue(temp("queue"));
type Opened = ReturnType<typeof opened>;

const MAIN = { lane: "Main" };
const after = (...keys: string[]): SomeContent => ({ ...DETAILS, after: keys });
const set = (q: Opened, key: string, given: SomeContent, session?: string) =>
  q.act("set", (queue, writer) => setTask(queue, writer, key, given), session);
const drop = (q: Opened, key: string, session?: string) =>
  q.act("drop", (queue, writer) => dropTask(queue, writer, key), session);
const removeLane = (q: Opened, name: string) =>
  q.act("delete-lane", (queue) => deleteLane(queue, name));

function twoLanes(): Opened {
  const q = opened();
  q.lane("Main");
  q.lane("Side");
  return q;
}

describe("a queued task", () => {
  it("AC7: is kept without a request or a criterion, needs details and cannot start", () => {
    const q = twoLanes();
    q.add("X-none", MAIN, {});
    q.add("X-half", MAIN, { request: "Only a request" });
    q.add("X-whole", MAIN);
    const told = (key: string) => {
      const { needsDetails, canStart } = taskIn(q, key);
      return { needsDetails, canStart };
    };
    expect(told("X-none")).toEqual({ needsDetails: true, canStart: false });
    expect(told("X-half")).toEqual({ needsDetails: true, canStart: false });
    expect(told("X-whole")).toEqual({ needsDetails: false, canStart: true });
  });

  it("says what it waits for and whether that has landed", () => {
    const q = twoLanes();
    q.add("X-a", MAIN);
    q.add("X-b", MAIN, after("X-a", "X-elsewhere"));
    expect(taskIn(q, "X-b").waitsFor).toEqual([
      { key: "X-a", title: "Task X-a", landed: false },
      { key: "X-elsewhere", landed: false },
    ]);
    q.landed.add("X-a").add("X-elsewhere");
    expect(taskIn(q, "X-a").state).toBe("landed");
    expect(taskIn(q, "X-b").canStart).toBe(true);
  });

  it("refuses a circle, a second task of a key, and a change of one that began", () => {
    const q = twoLanes();
    q.add("X-a", MAIN);
    q.add("X-b", MAIN, after("X-a"));
    expect(() => set(q, "X-a", { after: ["X-b"] })).toThrow(
      /wait for each other/,
    );
    expect(() => q.add("X-a", MAIN)).toThrow(/there already/);
    q.begun.set("X-a", "t-aaaaaa");
    expect(() => set(q, "X-a", { title: "New" })).toThrow(
      /has started as t-aaaaaa/,
    );
    expect(taskIn(q, "X-a")).toMatchObject({
      state: "started",
      taskId: "t-aaaaaa",
    });
  });
});

describe("the record", () => {
  it("AC6: refuses the second of two changes made from one state, with what changed", () => {
    const q = twoLanes();
    q.add("X-a", MAIN);
    const from = q.store.queue.version();
    const title = (text: string) =>
      q.act(
        "set",
        (queue, writer) => setTask(queue, writer, "X-a", { title: text }),
        undefined,
        from,
      );
    title("First");
    expect(() => title("Second")).toThrow(
      /nothing was changed.*\n.*sam \(person\) via cli {2}changed X-a: title/,
    );
    expect(taskIn(q, "X-a").title).toBe("First");
  });

  it("refuses an agent's write that names no version, and one that names none there is", () => {
    const q = twoLanes();
    const stop = (session?: string, from?: number) =>
      changeQueue({ ...q.writing(session), from }, "pause", (queue, by) =>
        pause(queue, by, {}, true),
      );
    expect(() => stop(undefined, 99)).toThrow(/the newest is 2/);
    expect(() => stop("s1")).toThrow(/names the version it read.*--from 2/);
    expect(q.view().paused).toBe(false);
    stop("s1", 2);
    expect(q.view().paused).toBe(true);
  });

  it("AC9: says of every change who made it, when, and what it was before and after", () => {
    const q = twoLanes();
    q.add("X-a", MAIN);
    q.later(60_000);
    set(q, "X-a", { title: "Another" }, "s1");
    const last = q.store.queue.changes().at(-1);
    expect(last).toMatchObject({
      actor: { kind: "agent", name: "agent" },
      at: Date.parse("2026-12-26T10:01:00Z"),
      kind: "set",
    });
    expect(last?.diffs).toContainEqual({
      thing: "task:X-a",
      field: "title",
      old: "Task X-a",
      new: "Another",
    });
    // Nothing is recorded where nothing changes.
    expect(set(q, "X-a", { title: "Another" }).change).toBeNull();
    expect(q.store.queue.changes().at(-1)).toEqual(last);
  });

  it("AC10: has a pause and a resume of the queue, a lane and a task, each kept apart", () => {
    const q = twoLanes();
    q.add("X-a", MAIN);
    const paused = () => {
      const view = q.view();
      return [view.paused, view.lanes[0]?.paused, taskIn(q, "X-a").paused];
    };
    const all = [{}, MAIN, { task: "X-a" }];
    for (const what of all)
      q.act("pause", (queue, by) => pause(queue, by, what, true));
    q.again();
    expect(paused()).toEqual([true, true, true]);
    q.act("resume", (queue, by) => pause(queue, by, {}, false));
    expect(paused()).toEqual([false, true, true]);
    expect(taskIn(q, "X-a").canStart).toBe(false);
    for (const what of all.slice(1))
      q.act("resume", (queue, by) => pause(queue, by, what, false));
    expect(paused()).toEqual([false, false, false]);
    const kinds = q.store.queue.changes().map(({ kind }) => kind);
    expect(kinds.filter((kind) => kind === "pause")).toHaveLength(3);
    expect(kinds.filter((kind) => kind === "resume")).toHaveLength(3);
  });
});

function drafted(): Opened {
  const q = twoLanes();
  q.add("X-1", MAIN);
  q.add("X-2", MAIN);
  q.draft("Search");
  q.add("X-a", { draft: "Search" });
  q.add("X-b", { draft: "Search" }, after("X-a"));
  return q;
}

describe("a draft", () => {
  it("AC2: is there unchanged a day later, beside a second", () => {
    const q = opened();
    q.draft("Search");
    q.add("X-a", { draft: "Search" }, { ...DETAILS, feature: "Index" });
    q.add("X-b", { draft: "Search" }, { ...after("X-a"), feature: "Page" });
    const [before] = q.view().drafts;
    expect(before?.groups).toEqual([
      { feature: "Index", tasks: ["X-a"] },
      { feature: "Page", tasks: ["X-b"] },
    ]);
    q.later(86_400_000);
    q.again();
    q.draft("Export");
    expect(q.view().drafts[0]).toEqual(before);
    expect(q.view().drafts.map(({ name }) => name)).toEqual([
      "Search",
      "Export",
    ]);
    expect(taskIn(q, "X-a").canStart).toBe(false);
  });

  it("AC3: is committed to the end of a lane, or to its front, in its order", () => {
    const end = drafted();
    expect(end.commit("Search", MAIN).order).toEqual([
      "X-1",
      "X-2",
      "X-a",
      "X-b",
    ]);
    const front = drafted();
    front.commit("Search", { ...MAIN, front: true });
    expect(keysIn(front, "Main")).toEqual(["X-a", "X-b", "X-1", "X-2"]);
    expect(front.view().drafts).toEqual([]);
  });

  it("brings what it needs from the lane and the Backlog, and leaves what is in another lane", () => {
    const q = twoLanes();
    q.add("X-far", MAIN);
    q.add("X-side", { lane: "Side" });
    q.add("X-kept", "backlog");
    q.draft("Search");
    q.add("X-a", { draft: "Search" }, after("X-far", "X-side", "X-kept"));
    const { moved } = q.commit("Search", { ...MAIN, front: true });
    expect(keysIn(q, "Main")).toEqual(["X-far", "X-kept", "X-a"]);
    expect(moved).toEqual(["X-far", "X-kept"]);
    expect(keysIn(q, "Side")).toEqual(["X-side"]);
  });

  it("AC12: is marked while an agent writes it, and the task it writes cannot be removed", () => {
    const q = opened();
    q.draft("Search", "s1");
    q.add("X-a", { draft: "Search" }, DETAILS, "s1");
    q.add("X-b", { draft: "Search" }, DETAILS, "s1");
    expect(q.view().drafts[0]?.editing).toBe(true);
    expect(taskIn(q, "X-b").editing).toBe(true);
    expect(() => drop(q, "X-b")).toThrow(/an agent is writing X-b/);
    expect(() => q.discard("Search")).toThrow(/an agent is writing X-b/);
    // Also after a write of the agent's that is of no task.
    q.act(
      "rename-draft",
      (queue) => renameDraft(queue, "Search", "Find"),
      "s1",
    );
    expect(() => drop(q, "X-b")).toThrow(/an agent is writing X-b/);
    drop(q, "X-a");
    // It lapses two minutes after the last write.
    q.later(119_000);
    expect(q.view().drafts[0]?.editing).toBe(true);
    q.later(1_000);
    expect(q.view().drafts[0]?.editing).toBe(false);
    drop(q, "X-b");
    // Or the agent says so.
    q.add("X-c", { draft: "Find" }, DETAILS, "s1");
    const search = q.view().drafts[0];
    if (search === undefined) throw new Error("no draft");
    endEditing(q.writing("s1"), () => search);
    expect(q.view().drafts[0]?.editing).toBe(false);
    drop(q, "X-c");
  });

  it("AC13: tells what an agent made new, changed and removed since it was seen", () => {
    const q = opened();
    q.draft("Search");
    for (const key of ["X-a", "X-b", "X-c"]) q.add(key, { draft: "Search" });
    const news = () => q.view().drafts[0]?.news;
    // A person's own changes are no news.
    set(q, "X-c", { title: "By sam" });
    expect(news()).toEqual({ new: 0, changed: 0, removed: 0 });

    set(q, "X-a", { request: "Rewritten" }, "s1");
    set(q, "X-a", { request: "Rewritten again" }, "s1");
    drop(q, "X-b", "s1");
    q.add("X-d", { draft: "Search" }, DETAILS, "s1");
    expect(news()).toEqual({ new: 1, changed: 1, removed: 1 });
    expect(taskIn(q, "X-a")).toMatchObject({
      news: "changed",
      was: { request: "Do it" },
    });
    expect(keysIn(q, "Search")).toContain("X-b");

    const restore = (key: string) =>
      q.act("restore", (queue) => restoreTask(queue, key));
    restore("X-a");
    restore("X-b");
    expect(taskIn(q, "X-a").request).toBe("Do it");
    expect(taskIn(q, "X-b").removed).toBeUndefined();
    expect(news()).toEqual({ new: 1, changed: 0, removed: 0 });

    drop(q, "X-b", "s1");
    const from = q.store.queue.version();
    markSeen(q.writing(), (queue) => seeDraft(queue, "Search"));
    expect(news()).toEqual({ new: 0, changed: 0, removed: 0 });
    expect(taskIn(q, "X-b").removed).toBe(true);
    // That a person looked is no reason to refuse an agent's write.
    q.act(
      "set",
      (queue, writer) => setTask(queue, writer, "X-a", { title: "A" }),
      "s1",
      from,
    );
    q.lane("Main");
    q.commit("Search", MAIN);
    expect(keysIn(q, "Main")).toEqual(["X-a", "X-c", "X-d"]);
  });
});

describe("a draft that was closed", () => {
  it("AC14: comes back when its commit is undone, and is closed to writes until then", () => {
    const q = drafted();
    set(q, "X-a", { request: "By an agent" }, "s1");
    const { change } = q.commit("Search", { ...MAIN, front: true });
    expect(() => q.add("X-c", { draft: "Search" })).toThrow(
      /was committed and is closed: its tasks are queued as X-a, X-b/,
    );
    // A queued task can still be changed, and says so.
    set(q, "X-b", { title: "Changed" });
    expect(taskIn(q, "X-b").news).toBe("changed");
    q.add("X-3", MAIN);

    q.undo(change);
    expect(keysIn(q, "Main")).toEqual(["X-1", "X-2", "X-3"]);
    expect(keysIn(q, "Search")).toEqual(["X-a", "X-b"]);
    expect(taskIn(q, "X-a")).toMatchObject({ state: "draft", news: "changed" });
    expect(() => q.undo(change)).toThrow(/was taken back by change/);

    const since = q.view().lanes;
    const again = q.commit("Search", MAIN);
    q.undo(again.change);
    expect(q.view().lanes).toEqual(since);
    const last = q.commit("Search", MAIN);
    q.begun.set("X-a", "t-aaaaaa");
    expect(() => q.undo(last.change)).toThrow(/X-a has started/);
  });

  it("is as before, lane and all, when its commit is undone at once", () => {
    const q = drafted();
    q.add("X-kept", "backlog");
    set(q, "X-a", after("X-kept", "X-2"));
    const before = q.view();
    const { change } = q.commit("Search", { ...MAIN, front: true });
    q.undo(change);
    const { version: _, drafts: __, tasks: ___, ...now } = q.view();
    expect(before).toMatchObject(now);
    expect(keysIn(q, "Search")).toEqual(["X-a", "X-b"]);
  });

  it("comes back when it was discarded", () => {
    const q = drafted();
    q.add("X-3", MAIN, after("X-a"));
    const { change, notes } = q.discard("Search");
    expect(notes).toEqual(["X-3 no longer waits for X-a"]);
    expect(q.view().tasks.map(({ key }) => key)).not.toContain("X-a");
    q.undo(change);
    expect(keysIn(q, "Search")).toEqual(["X-a", "X-b"]);
    expect(taskIn(q, "X-3").after).toEqual(["X-a"]);
  });
});

describe("a lane that is deleted", () => {
  it("AC5: leaves its waiting tasks in the Backlog in their order, with what needs them", () => {
    const q = twoLanes();
    for (const key of ["X-a", "X-b", "X-c"]) q.add(key, MAIN);
    q.add("X-needs", { lane: "Side" }, after("X-b"));
    q.add("X-stays", { lane: "Side" });
    q.begun.set("X-c", "t-cccccc");
    const before = q.view();
    const { change } = removeLane(q, "Main");
    expect(keysIn(q, "Backlog")).toEqual(["X-a", "X-b", "X-needs"]);
    // The one that runs is shown in the lane beside it.
    expect(keysIn(q, "Side")).toEqual(["X-stays", "X-c"]);
    for (const key of keysIn(q, "Backlog"))
      expect(taskIn(q, key).canStart).toBe(false);

    q.undo(change);
    expect(q.view().lanes).toEqual(before.lanes);
    expect(keysIn(q, "Backlog")).toEqual([]);
  });

  it("comes back beside what was changed since, with its slots", () => {
    const q = twoLanes();
    q.act("slots", (queue) => {
      setSlots(queue, "total", 6);
      return { summary: "six" };
    });
    q.add("X-a", MAIN);
    q.add("X-b", MAIN);
    const { change } = removeLane(q, "Main");
    q.lane("New");
    q.move(["X-b"], { lane: "New", front: false });
    q.undo(change);
    expect(keysIn(q, "Main")).toEqual(["X-a"]);
    expect(keysIn(q, "New")).toEqual(["X-b"]);
    expect(q.view().lanes.reduce((sum, { slots }) => sum + slots, 0)).toBe(6);
  });

  it("AC16: as the last one leaves one pool with every task slot, that a new lane takes over", () => {
    const q = opened();
    q.lane("Main");
    q.add("X-a", MAIN);
    removeLane(q, "Main");
    expect(q.view().lanes).toEqual([]);
    expect(q.view().pool).toMatchObject({ slots: 2, tasks: [] });
    q.add("X-b", {});
    q.add("X-c", {});
    q.move(["X-a"], { lane: undefined, front: false });
    q.move(["X-a"], "top");
    q.draft("Search");
    q.add("X-d", { draft: "Search" });
    q.commit("Search", {});
    expect(q.view().pool?.tasks).toEqual(["X-a", "X-b", "X-c", "X-d"]);
    expect(taskIn(q, "X-a").canStart).toBe(true);
    q.lane("Next");
    expect(q.view().pool).toBeUndefined();
    expect(q.view().lanes).toMatchObject([
      { name: "Next", slots: 2, tasks: ["X-a", "X-b", "X-c", "X-d"] },
    ]);
  });

  it("gives no two lanes one name", () => {
    const q = twoLanes();
    expect(() => q.lane("main")).toThrow(/there is a lane main already/);
    expect(() =>
      q.act("rename-lane", (queue) => renameLane(queue, "Side", "Main")),
    ).toThrow(/already/);
  });
});

const slots = (q: Opened, what: Parameters<typeof setSlots>[1], n: number) =>
  q.act("slots", (queue) => {
    setSlots(queue, what, n);
    return { summary: `${what} ${n}` };
  });

describe("slots", () => {
  it("AC11: are kept for benchmarks, automations and repairs, 0 when never set", () => {
    const q = twoLanes();
    expect(q.view().slots).toMatchObject({
      total: 2,
      tasks: 2,
      benchmarks: 0,
      automations: 0,
      repairs: 0,
    });
    slots(q, "total", 8);
    slots(q, "benchmarks", 1);
    slots(q, "automations", 2);
    slots(q, "repairs", 1);
    q.again();
    expect(q.view().slots).toMatchObject({
      total: 8,
      tasks: 4,
      benchmarks: 1,
      automations: 2,
      repairs: 1,
    });
  });

  it("AC17: always add up to the factory's, tasks keep one, and the lanes keep their ratio", () => {
    const q = twoLanes();
    q.lane("Third");
    const lanes = () => q.view().lanes.map((lane) => lane.slots);
    const give = (name: string, n: number) =>
      q.act("slots", (queue) => {
        const lane = queue.lanes.find((one) => one.name === name);
        if (lane === undefined) throw new Error(name);
        setLaneSlots(queue, lane, n);
        return { summary: `${name} ${n}` };
      });
    slots(q, "total", 8);
    give("Third", 2);
    give("Main", 4);
    expect(lanes()).toEqual([4, 2, 2]);
    expect(lanes().reduce((sum, one) => sum + one, 0)).toBe(8);
    slots(q, "total", 6);
    expect(lanes()).toEqual([3, 2, 1]);
    slots(q, "repairs", 5);
    expect(lanes().reduce((sum, one) => sum + one, 0)).toBe(1);
    expect(() => slots(q, "benchmarks", 1)).toThrow(/keep at least one/);
    expect(() => slots(q, "total", 5)).toThrow(/keep at least one/);
    expect(() => give("Main", 2)).toThrow(/1 slots? together/);
    removeLane(q, "Main");
    expect(lanes().reduce((sum, one) => sum + one, 0)).toBe(1);
  });
});
