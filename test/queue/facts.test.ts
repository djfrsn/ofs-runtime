// @module-tag data
/** What became of a queued task whose task ended without landing (`src/queue/facts.ts`), and the slots of the config. */
import { describe, expect, it } from "vitest";
import { setTask } from "../../src/queue/edits.js";
import { pause, putBack } from "../../src/queue/pause.js";
import { setLaneSlots, setSlots } from "../../src/queue/slots.js";
import { useTemp } from "../runtime/helpers.js";
import { DETAILS, openQueue, taskIn } from "./helpers.js";

const temp = useTemp();
const back = (q: ReturnType<typeof openQueue>, key: string) =>
  q.act("put-back", (queue) => putBack(queue, key));

describe("AC8: a queued task whose task failed or was cancelled", () => {
  it("cannot start until a person puts it back, and then what ended says nothing of it", () => {
    const q = openQueue(temp("facts"));
    q.add("X-a", {});
    q.begun.set("X-a", "t-1");
    expect(taskIn(q, "X-a")).toMatchObject({ state: "started", taskId: "t-1" });
    q.begun.delete("X-a");
    q.ended.set("X-a", { id: "t-1", state: "failed" });
    expect(taskIn(q, "X-a")).toMatchObject({
      state: "failed",
      taskId: "t-1",
      canStart: false,
    });
    back(q, "X-a");
    q.again();
    expect(taskIn(q, "X-a")).toMatchObject({
      state: "queued",
      taskId: null,
      canStart: true,
    });
    // The next one to end is another matter.
    q.ended.set("X-a", { id: "t-2", state: "cancelled" });
    expect(taskIn(q, "X-a")).toMatchObject({
      state: "cancelled",
      taskId: "t-2",
    });
    // Retried, it goes on.
    q.ended.delete("X-a");
    q.begun.set("X-a", "t-2");
    expect(taskIn(q, "X-a").state).toBe("started");
  });

  it("does not keep a new one of its key from starting, and one that did not end has nothing to put back", () => {
    const q = openQueue(temp("facts"));
    q.ended.set("X-a", { id: "t-1", state: "failed" });
    q.add("X-a", {});
    expect(taskIn(q, "X-a")).toMatchObject({ state: "queued", canStart: true });
    expect(() => back(q, "X-a")).toThrow(/did not fail and was not cancelled/);
  });

  it("is landed all the same once its commit is there", () => {
    const q = openQueue(temp("facts"));
    q.add("X-a", {});
    q.ended.set("X-a", { id: "t-1", state: "cancelled" });
    q.landed.add("X-a");
    expect(taskIn(q, "X-a").state).toBe("landed");
  });
});

describe("AC3: a task that ended and is to be changed before it starts again", () => {
  const ended = () => {
    const q = openQueue(temp("facts"));
    q.add("X-a", {});
    q.ended.set("X-a", { id: "t-1", state: "failed" });
    const paused = (is: boolean, session?: string) =>
      q.act(
        is ? "pause" : "resume",
        (queue, by) => pause(queue, by, { task: "X-a" }, is),
        session,
      );
    const set = (session?: string) =>
      q.act(
        "set",
        (queue, by) => setTask(queue, by, "X-a", { request: "Another way" }),
        session,
      );
    return { ...q, q, paused, set };
  };

  it("says that it would start at once, and is changed while it is paused", () => {
    const { q, paused, set } = ended();
    expect(() => set()).toThrow(
      /failed as t-1\. Put back, it starts at its next turn.*ofs queue pause X-a/,
    );
    expect(() => paused(false)).toThrow(/not paused: put it back/);
    paused(true, "s1");
    set("s1");
    expect(taskIn(q, "X-a")).toMatchObject({ state: "failed", paused: true });
    expect(() => q.move(["X-a"], "top")).toThrow(/put it back first/);
    // An agent may do all but say that it starts again.
    expect(() => paused(false, "s1")).toThrow(/for a person to say/);
    paused(false);
    expect(taskIn(q, "X-a")).toMatchObject({
      state: "queued",
      paused: false,
      request: "Another way",
      canStart: true,
    });
  });

  it("stays paused when it is put back", () => {
    const { q, paused } = ended();
    paused(true);
    expect(back(q, "X-a").summary).toContain("once it is resumed");
    expect(taskIn(q, "X-a")).toMatchObject({
      state: "queued",
      canStart: false,
    });
    paused(false, "s1");
    expect(taskIn(q, "X-a").canStart).toBe(true);
  });
});

it("a task for another machine cannot start here, whatever the case and the ending of the names", () => {
  const q = openQueue(temp("facts"));
  q.add("X-here", {}, { ...DETAILS, on: "This-Machine.local" });
  q.add("X-there", {}, { ...DETAILS, on: "Windows PC" });
  expect(taskIn(q, "X-here").canStart).toBe(true);
  expect(taskIn(q, "X-there").canStart).toBe(false);
});

it("AC7: the slots are what the config gives until a person sets a number, and the lanes keep their ratio", () => {
  const q = openQueue(temp("facts"));
  q.lane("Main");
  q.lane("Side");
  q.facts.slots = 8;
  q.act("slots", (queue) => {
    const [main] = queue.lanes;
    if (main !== undefined) setLaneSlots(queue, main, 6);
    return { summary: "six" };
  });
  const slots = () => q.view().lanes.map((lane) => lane.slots);
  expect(slots()).toEqual([6, 2]);
  q.facts.slots = 4;
  expect(slots()).toEqual([3, 1]);
  expect(q.view().slots).toMatchObject({ total: 4, own: false });
  q.act("slots", (queue) => {
    setSlots(queue, "total", 8);
    return { summary: "eight" };
  });
  q.facts.slots = 2;
  expect(q.view().slots).toMatchObject({ total: 8, own: true });
});

it("AC7: a number that is lowered and raised back gives each lane the slots it had, by the config or by a person", () => {
  const q = openQueue(temp("facts"));
  for (const name of ["Main", "Side", "Third"]) q.lane(name);
  q.facts.slots = 8;
  const give = (lane: number, count: number) =>
    q.act("slots", (queue) => {
      const one = queue.lanes[lane];
      if (one !== undefined) setLaneSlots(queue, one, count);
      return { summary: "given" };
    });
  const total = (count: number) =>
    q.act("slots", (queue) => {
      setSlots(queue, "total", count);
      return { summary: "total" };
    });
  const slots = () => q.view().lanes.map((lane) => lane.slots);
  give(0, 5);
  give(1, 2);
  const had = slots();
  expect(had.reduce((sum, one) => sum + one, 0)).toBe(8);
  let writes = 0;
  // A write in between keeps what the lanes have meanwhile.
  const write = () => q.add(`X-${(writes += 1)}`, "backlog");
  for (const low of [1, 3, 2]) {
    q.facts.slots = low;
    write();
    expect(slots()).not.toEqual(had);
  }
  q.facts.slots = 8;
  expect(slots()).toEqual(had);
  write();
  expect(slots()).toEqual(had);
  for (const count of [1, 5, 16, 8]) total(count);
  expect(slots()).toEqual(had);
  // Divided anew while it is low, that is what they have.
  total(4);
  give(0, 2);
  const now = slots();
  total(2);
  total(4);
  expect(slots()).toEqual(now);
});
