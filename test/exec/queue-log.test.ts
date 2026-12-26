// @module-tag ordinary
/** The words for a task that the factory's queue started (`src/exec/queue-log.ts`). */
import { expect, it } from "vitest";
import type { QueueStart } from "../../src/exec/events/queue.js";
import { queueStartText } from "../../src/exec/queue-log.js";

const START: QueueStart = {
  key: "X-page",
  lane: "Search",
  why: "owed",
  by: "longest",
  running: 0,
  slots: 2,
  used: 1,
  total: 4,
};

it("AC9: says the lane, why it was its turn and what was in use", () => {
  expect(queueStartText(START)).toBe(
    "lane Search: it was owed a slot, for the longest time (0 of its 2 running, 1 of 4 in the factory)",
  );
  expect(
    queueStartText({ ...START, lane: null, why: "reserved", by: "alone" }),
  ).toBe(
    "the queue: it was lent a slot kept for other work (0 of its 2 running, 1 of 4 in the factory)",
  );
});
