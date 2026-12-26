// @module-tag ordinary
/** The words of a task that the factory's queue started. */
import { expect, test } from "vitest";
import { said } from "./event-said.ts";

test("a start by the queue says the lane, why it was its turn, and the key", () => {
  const start = {
    key: "X-page",
    lane: "Search",
    why: "owed",
    by: "longest",
    running: 0,
    slots: 2,
    used: 1,
    total: 4,
  };
  expect(said("queue.started", start)).toBe(
    "Started by the queue from lane Search · owed a slot · X-page",
  );
  expect(said("queue.started", { ...start, lane: null, why: "reserved" })).toBe(
    "Started by the queue · lent a slot kept for other work · X-page",
  );
});
