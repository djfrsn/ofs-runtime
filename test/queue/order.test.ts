// @module-tag data
/** The one rule of the order (`src/queue/order.ts`), in plain examples and under many random moves. */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addDraft, commitDraft } from "../../src/queue/drafts.js";
import {
  addTask,
  dropTask,
  moveTasks,
  type Target,
} from "../../src/queue/edits.js";
import { addLane, deleteLane } from "../../src/queue/lanes.js";
import { flat, type Queue, queueOf, taskSlots } from "../../src/queue/model.js";
import { brokenRule } from "../../src/queue/order.js";
import { useTemp } from "../runtime/helpers.js";
import { keysIn, openQueue } from "./helpers.js";

const temp = useTemp();
const MAIN = { lane: "Main" };

function chain() {
  const q = openQueue(temp("order"));
  q.lane("Main");
  q.lane("Side");
  q.add("X-other", MAIN);
  q.add("X-a", MAIN);
  q.add("X-b", MAIN, { after: ["X-a"] });
  q.add("X-c", { lane: "Side" }, { after: ["X-b"] });
  return q;
}

describe("a move", () => {
  it("AC4: to the front brings what the task needs, and says so", () => {
    const q = chain();
    const { moved, summary } = q.move(["X-b"], "top");
    expect(moved).toEqual(["X-a"]);
    expect(summary).toContain("with X-a");
    expect(keysIn(q, "Main")).toEqual(["X-a", "X-b", "X-other"]);
  });

  it("to the end takes what needs the task, and up and down go one step", () => {
    const q = chain();
    q.move(["X-a"], "top");
    expect(q.move(["X-a"], "end").moved).toEqual(["X-b"]);
    expect(keysIn(q, "Main")).toEqual(["X-other", "X-a", "X-b"]);
    q.move(["X-b"], "up");
    expect(keysIn(q, "Main")).toEqual(["X-a", "X-b", "X-other"]);
    q.move(["X-a"], "down");
    expect(keysIn(q, "Main")).toEqual(["X-other", "X-a", "X-b"]);
    expect(q.move(["X-b"], "down").change).toBeNull();
    q.move(["X-other"], { before: "X-b" });
    expect(keysIn(q, "Main")).toEqual(["X-a", "X-other", "X-b"]);
  });

  it("up past what has begun is no step, and changes nothing", () => {
    const q = chain();
    q.move(["X-other"], "end");
    q.add("X-begun", { lane: "Main", front: true });
    q.begun.set("X-begun", "t-aaaaaa");
    expect(q.move(["X-b"], "up").change).toBeNull();
    expect(keysIn(q, "Main")).toEqual(["X-begun", "X-a", "X-b", "X-other"]);
  });

  it("of a whole feature goes past a whole feature, and not in among its tasks", () => {
    const q = openQueue(temp("order-whole"));
    q.lane("Main");
    const add = (key: string, feature?: string) =>
      q.add(key, MAIN, feature === undefined ? {} : { feature });
    for (const key of ["X-a1", "X-a2"]) add(key, "One");
    for (const key of ["X-b1", "X-b2"]) add(key, "Two");
    add("X-c1", "Three");
    add("X-loose");
    q.move(["X-b1", "X-b2"], "up");
    expect(keysIn(q, "Main").slice(0, 4)).toEqual([
      "X-b1",
      "X-b2",
      "X-a1",
      "X-a2",
    ]);
    // A feature of one task too, and past a task without a feature it is one step.
    q.move(["X-c1"], "up");
    expect(keysIn(q, "Main").slice(2, 5)).toEqual(["X-c1", "X-a1", "X-a2"]);
    q.move(["X-a1", "X-a2"], "down");
    expect(keysIn(q, "Main").slice(3)).toEqual(["X-loose", "X-a1", "X-a2"]);
    // One task of a feature goes one step, and so does one without a feature.
    q.move(["X-b2"], "down");
    q.move(["X-a1"], "up");
    expect(keysIn(q, "Main")).toEqual([
      "X-b1",
      "X-c1",
      "X-b2",
      "X-a1",
      "X-loose",
      "X-a2",
    ]);
  });

  it("of a feature of a draft goes past the whole one beside it, also with tasks that were removed", () => {
    const q = openQueue(temp("order-removed"));
    q.draft("Search");
    const add = (key: string, feature: string) =>
      q.add(key, { draft: "Search" }, { feature });
    for (const key of ["X-a1", "X-a2", "X-a3"]) add(key, "One");
    for (const key of ["X-b1", "X-b2"]) add(key, "Two");
    for (const key of ["X-a2", "X-b2"])
      q.act("drop", (queue, writer) => dropTask(queue, writer, key));
    const [one, two] = [
      ["X-a1", "X-a2", "X-a3"],
      ["X-b1", "X-b2"],
    ];
    expect(q.move(["X-a1", "X-a3"], "down").moved).toEqual([]);
    expect(keysIn(q, "Search")).toEqual([...two, ...one]);
    q.move(["X-b1"], "down");
    expect(keysIn(q, "Search")).toEqual([...one, ...two]);
    expect(q.move(["X-b1"], "down").change).toBeNull();
  });

  it("to another lane brings what the task needs", () => {
    const q = chain();
    q.move(["X-b"], { lane: "Side", front: false });
    expect(keysIn(q, "Main")).toEqual(["X-other"]);
    expect(keysIn(q, "Side")).toEqual(["X-a", "X-b", "X-c"]);
  });

  it("AC15: to the Backlog takes what needs the task, from every lane, and out of it brings what it needs", () => {
    const q = chain();
    expect(q.move(["X-a"], "backlog").moved).toEqual(["X-b", "X-c"]);
    expect(keysIn(q, "Main")).toEqual(["X-other"]);
    expect(keysIn(q, "Side")).toEqual([]);
    expect(keysIn(q, "Backlog")).toEqual(["X-a", "X-b", "X-c"]);
    q.move(["X-b"], { lane: "Side", front: false });
    expect(keysIn(q, "Side")).toEqual(["X-a", "X-b"]);
    expect(keysIn(q, "Backlog")).toEqual(["X-c"]);
    // A task that comes to wait for one in the Backlog goes there too.
    q.add("X-kept", "backlog");
    q.add("X-d", MAIN);
    q.act("set", (queue) => {
      const task = queue.tasks.get("X-d");
      task?.after.push("X-kept");
      return { summary: "waits" };
    });
    expect(keysIn(q, "Backlog")).toContain("X-d");
  });
});

/** Tasks each of which may need earlier ones, and what is done with them. */
const COUNT = 9;
const LANES = ["One", "Two", "Three"];
const key = (at: number) => `X-${at}`;
const history = fc.record({
  needs: fc.array(fc.uniqueArray(fc.nat(COUNT - 1), { maxLength: 3 }), {
    minLength: COUNT,
    maxLength: COUNT,
  }),
  starts: fc.array(fc.nat(LANES.length), {
    minLength: COUNT,
    maxLength: COUNT,
  }),
  acts: fc.array(
    fc.record({
      task: fc.nat(COUNT - 1),
      to: fc.constantFrom(
        "top",
        "up",
        "down",
        "end",
        "backlog",
        "lane",
        "before",
        "delete",
        "commit",
      ),
      other: fc.nat(COUNT - 1),
      front: fc.boolean(),
    }),
    { maxLength: 25 },
  ),
});
type History = typeof history extends fc.Arbitrary<infer T> ? T : never;

type Act = History["acts"][number];
const laneOf = ({ other }: Act) => LANES[other % LANES.length];

function targetOf(act: Act): Target {
  const { to, other, front } = act;
  if (to === "before") return { before: key(other) };
  if (to === "lane" || to === "delete" || to === "commit")
    return { lane: laneOf(act), front };
  return to;
}

const WRITER = { session: undefined, editing: [], now: 0 };

function made({ needs, starts }: History): Queue {
  const queue = queueOf(new Map());
  for (const name of LANES) addLane(queue, name, name);
  for (const [at, lane] of starts.entries())
    addTask(
      queue,
      WRITER,
      key(at),
      {
        title: key(at),
        // Only of earlier ones, so none waits for itself.
        after: (needs[at] ?? []).filter((one) => one < at).map(key),
      },
      lane === LANES.length ? "backlog" : { lane: LANES[lane] ?? "" },
    );
  return queue;
}

const everyKey = (queue: Queue): string[] =>
  [
    ...queue.lanes.flatMap(({ tasks }) => tasks),
    ...queue.backlog,
    ...queue.drafts.flatMap(({ tasks }) => tasks),
  ].toSorted();

describe("many random moves", () => {
  it("never put a task before one it needs, leave one in a lane without what it needs, or lose one", async () => {
    await fc.assert(
      fc.property(history, (given) => {
        const queue = made(given);
        let extra = 0;
        for (const act of given.acts) {
          if (act.to === "delete" && queue.lanes.length > 1) {
            const lane = queue.lanes[act.other % queue.lanes.length];
            deleteLane(queue, lane?.name ?? "");
          } else if (act.to === "commit") {
            const name = `d${(extra += 1)}`;
            const lane = queue.lanes[act.other % queue.lanes.length];
            addDraft(queue, name, null, name);
            addTask(
              queue,
              WRITER,
              `X-new-${extra}`,
              { title: name, after: [key(act.task)] },
              { draft: name },
            );
            commitDraft(queue, WRITER, name, {
              lane: lane?.name ?? "",
              front: act.front,
            });
          } else {
            const isGone =
              ["lane", "delete"].includes(act.to) &&
              queue.lanes.every(({ name }) => name !== laneOf(act));
            if (!isGone) moveTasks(queue, [key(act.task)], targetOf(act));
          }
          expect(brokenRule(queue)).toBeUndefined();
          expect(everyKey(queue)).toEqual([...queue.tasks.keys()].toSorted());
          expect(queue.lanes.reduce((sum, { slots }) => sum + slots, 0)).toBe(
            taskSlots(queue),
          );
          // What is kept is what there is.
          expect(flat(queueOf(flat(queue)))).toEqual(flat(queue));
        }
      }),
      { seed: 20261226, numRuns: 400 },
    );
  });
});
