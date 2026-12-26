// @module-tag data
/** Which task gets the next free slot (`src/queue/choose.ts`, `load.ts`), over many generated queues. */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  freeOf,
  isOwed,
  type LaneLoad,
  type Load,
  nextAfter,
  nextTurn,
  owedSince,
  usedOf,
} from "../../src/queue/choose.js";
import type { Facts } from "../../src/queue/facts.js";
import { loadOf } from "../../src/queue/load.js";
import type { JsonObject } from "../../src/model/types.js";
import { type Fields, type Queue, queueOf } from "../../src/queue/model.js";
import { setSlots } from "../../src/queue/slots.js";

const NONE = { benchmarks: 0, automations: 0, repairs: 0 };

const lane = (name: string, given: Partial<LaneLoad> = {}): LaneLoad => ({
  id: name,
  name,
  slots: 1,
  running: 0,
  ready: [`X-${name}`],
  ...given,
});

const loadWith = (lanes: LaneLoad[], given: Partial<Load> = {}): Load => ({
  total: 4,
  reserved: NONE,
  running: NONE,
  ready: NONE,
  lanes,
  ...given,
});

/** Whose turn it is, in short. */
function turnIn(load: Load) {
  const turn = nextTurn(load);
  if (turn === undefined || "other" in turn) return turn?.other;
  return [turn.lane.name, turn.why, turn.by];
}

describe("the next free slot", () => {
  it("AC2: goes to the lane that was owed one the longest", () => {
    const load = loadWith([
      lane("a", { since: 20 }),
      lane("b", { since: 10 }),
      lane("c", { slots: 0 }),
    ]);
    expect(turnIn(load)).toEqual(["b", "owed", "longest"]);
  });

  it("goes among those owed together to the one that uses the least of its slots, then to the first", () => {
    const at = { slots: 4, since: 10 };
    const used = [lane("a", { ...at, running: 2 }), lane("b", { ...at })];
    expect(turnIn(loadWith(used))).toEqual(["b", "owed", "least"]);
    const alike = [lane("a", at), lane("b", at)];
    expect(turnIn(loadWith(alike))).toEqual(["a", "owed", "place"]);
  });

  it("AC2: is lent when no lane is owed one, to the lane that uses the least of its own", () => {
    const lanes = [
      lane("a", { running: 2 }),
      lane("b", { running: 1 }),
      lane("idle", { ready: [] }),
    ];
    expect(turnIn(loadWith(lanes))).toEqual(["b", "lent", "least"]);
  });

  it("is lent out of what is kept for benchmarks and automations, and never out of what is kept for repairs", () => {
    const lanes = [lane("a", { slots: 2, running: 2 })];
    const kept = { ...NONE, benchmarks: 1, automations: 1 };
    expect(turnIn(loadWith(lanes, { reserved: kept }))).toEqual([
      "a",
      "reserved",
      "alone",
    ]);
    const repairs = { ...NONE, repairs: 2 };
    expect(turnIn(loadWith(lanes, { reserved: repairs }))).toBeUndefined();
  });

  it("goes to other work below its own number first, then to the lanes, and last to other work without one", () => {
    const ready = { ...NONE, automations: 1, benchmarks: 1 };
    const reserved = { ...NONE, benchmarks: 1 };
    const lanes = [lane("a")];
    expect(turnIn(loadWith(lanes, { ready, reserved }))).toBe("benchmarks");
    const running = { ...NONE, benchmarks: 1 };
    expect(turnIn(loadWith(lanes, { ready, reserved, running }))).toEqual([
      "a",
      "owed",
      "alone",
    ]);
    expect(turnIn(loadWith([], { ready }))).toBe("automations");
  });

  it("AC6: goes to a repair before all others, also when every slot for tasks is taken", () => {
    const ready = { ...NONE, repairs: 1 };
    const full = loadWith([lane("a", { running: 3 })], {
      ready,
      reserved: { ...NONE, repairs: 1 },
    });
    expect(freeOf(full)).toBe(0);
    expect(turnIn(full)).toBe("repairs");
    expect(turnIn(loadWith([lane("a")], { ready }))).toBe("repairs");
  });

  it("is said ahead while every slot is taken", () => {
    const load = loadWith([lane("a", { running: 4 }), lane("b")]);
    expect(nextTurn(load)).toBeUndefined();
    expect(nextAfter(load)).toMatchObject({ lane: { name: "b" }, why: "owed" });
  });

  it("is owed from the time it was first seen on, and no longer once it is not", () => {
    const first = owedSince([lane("a"), lane("b", { running: 1 })], 5);
    expect([...first]).toEqual([["a", 5]]);
    const later = [lane("a", { since: 5 }), lane("b")];
    expect([...owedSince(later, 9)]).toEqual([
      ["a", 5],
      ["b", 9],
    ]);
  });
});

// ---------------------------------------------------------------------------
// Many queues
// ---------------------------------------------------------------------------

const laneArb = fc.record({
  slots: fc.nat(4),
  paused: fc.boolean(),
  tasks: fc.array(
    fc.record({
      paused: fc.boolean(),
      request: fc.constantFrom("Do it", ""),
      /** How many tasks before it, over all lanes, is the one it waits for. */
      after: fc.option(fc.integer({ min: 1, max: 5 }), { nil: undefined }),
    }),
    { maxLength: 6 },
  ),
});

const stepArb = fc.oneof(
  fc.record({ is: fc.constant("end" as const), which: fc.nat() }),
  fc.record({ is: fc.constant("land" as const), which: fc.nat() }),
  fc.record({
    is: fc.constant("total" as const),
    count: fc.integer({ min: 1, max: 8 }),
  }),
  fc.record({ is: fc.constant("pause" as const), which: fc.nat() }),
  fc.record({ is: fc.constant("hold" as const) }),
  fc.record({ is: fc.constant("trial" as const) }),
);

const of = (given: JsonObject) => new Map(Object.entries(given));

type LaneGiven = typeof laneArb extends fc.Arbitrary<infer T> ? T : never;

/** The queue of the generated lanes, with 1 of its slots kept for repairs when `repairs` says so. */
function queueWith(lanes: readonly LaneGiven[], repairs: boolean): Queue {
  const fields: Fields = new Map();
  const ids = lanes.map((_, at) => `l-${at}`);
  const keys: string[] = [];
  for (const [at, { slots, paused, tasks }] of lanes.entries()) {
    const own = tasks.map((task) => {
      const { after } = task;
      const needed = after === undefined ? undefined : keys.at(-after);
      const key = `X-${keys.length}`;
      keys.push(key);
      fields.set(
        `task:${key}`,
        of({
          title: key,
          request: task.request,
          criteria: ["It is there"],
          state: "queued",
          paused: task.paused,
          after: needed === undefined ? [] : [needed],
        }),
      );
      return key;
    });
    fields.set(
      `lane:l-${at}`,
      of({ name: `Lane ${at}`, slots, paused, tasks: own }),
    );
  }
  const slots = lanes.reduce((sum, one) => sum + one.slots, 0) + 1;
  fields.set("queue", of({ lanes: ids, total: slots }));
  // A share for the lanes that adds up is worked out as a person's change is.
  const queue = queueOf(fields);
  setSlots(queue, "repairs", 0);
  setSlots(queue, "total", slots + (repairs ? 1 : 0));
  if (repairs) setSlots(queue, "repairs", 1);
  return queue;
}

it("AC2, AC4, AC5: over many queues, no slot stays free while a task is ready, none is used over the number, and what is paused or waits never starts", async () => {
  await fc.assert(
    fc.property(
      fc.array(laneArb, { minLength: 1, maxLength: 4 }),
      fc.boolean(),
      fc.array(stepArb, { maxLength: 25 }),
      (lanes, repairs, steps) => {
        const queue = queueWith(lanes, repairs);
        const landed = new Set<string>();
        const facts: Facts = {
          tickets: landed,
          pulls: new Set(),
          begun: new Map(),
          ended: new Map(),
          slots: 2,
          here: "here",
        };
        const running: string[] = [];
        const trials: string[] = [];
        const load = () =>
          loadOf(queue, facts, undefined, { running, waiting: trials });

        /** Gives out what is free, as the runner does. */
        const give = () => {
          const before = running.length;
          for (;;) {
            const now = load();
            const turn = nextTurn(now);
            if (turn === undefined) break;
            if ("other" in turn) {
              running.push(trials.shift() ?? "none");
              continue;
            }
            const [key = ""] = turn.lane.ready;
            const task = queue.tasks.get(key);
            const place = queue.lanes.find(({ tasks }) => tasks.includes(key));
            expect(place?.id).toBe(turn.lane.id);
            expect([queue.paused, place?.paused, task?.paused]).toEqual([
              false,
              false,
              false,
            ]);
            expect(task?.state).toBe("queued");
            expect(task?.request).not.toBe("");
            expect(task?.after.every((one) => landed.has(one))).toBe(true);
            // Every one before it in the lane has begun or cannot start.
            const earlier = place?.tasks.slice(0, place.tasks.indexOf(key));
            for (const one of earlier ?? []) {
              const other = queue.tasks.get(one);
              expect(
                other?.state !== "queued" ||
                  other.paused ||
                  other.request === "" ||
                  other.after.some((needed) => !landed.has(needed)),
              ).toBe(true);
            }
            expect(turn.why === "owed").toBe(now.lanes.some(isOwed));
            if (task !== undefined)
              queue.tasks.set(key, {
                ...task,
                state: "started",
                taskId: `t-${key}`,
              });
            running.push(`t-${key}`);
          }
          const after = load();
          const most = after.total - after.reserved.repairs;
          expect(usedOf(after)).toBe(running.length);
          // Over the number only what ran before it was lowered.
          expect(running.length).toBeLessThanOrEqual(Math.max(most, before));
          if (running.length < most) {
            expect(after.lanes.flatMap(({ ready }) => ready)).toEqual([]);
            expect(trials).toEqual([]);
          }
        };

        give();
        for (const step of steps) {
          if (step.is === "end" && running.length > 0)
            running.splice(step.which % running.length, 1);
          if (step.is === "land") {
            const begun = [...queue.tasks].filter(
              ([, { state }]) => state === "started",
            );
            const [key] = begun[step.which % (begun.length || 1)] ?? [];
            if (key !== undefined) landed.add(key);
          }
          if (step.is === "total")
            setSlots(queue, "total", step.count + queue.repairs);
          if (step.is === "pause") {
            const one = queue.lanes[step.which % queue.lanes.length];
            if (one !== undefined) one.paused = !one.paused;
          }
          if (step.is === "hold") queue.paused = !queue.paused;
          if (step.is === "trial") trials.push(`run/${running.length}`);
          give();
        }
      },
    ),
    { numRuns: 400 },
  );
});
