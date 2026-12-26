// @module-tag ordinary
import { expect, test } from "vitest";
import {
  boardOf,
  connectedTo,
  foldsOverTask,
  isInUse,
  needsAny,
  nowFold,
} from "./board-model.ts";
import { FACTORY, stateOf } from "./plans.testing.tsx";
import { Queue, queuePath } from "./queue-reads.ts";

const queue = Queue.parse(
  stateOf("queue-board").answers?.get(queuePath(FACTORY)),
);
const board = boardOf(queue, new Map());

test("a lane has what has begun, what comes next and the rest, and none of them twice", () => {
  const [main] = board.columns;
  expect(main?.now.map(({ key }) => key)).toHaveLength(6);
  expect(main?.next?.key).toBe("Q-again");
  const later = main?.later.flatMap(({ tasks }) => tasks.map(({ key }) => key));
  expect(["Q-again", ...(later ?? [])].toSorted()).toEqual(
    [...(main?.order ?? [])].toSorted(),
  );
  expect(board.aside).toEqual(["Q-store", "Q-hours", "Q-stars"]);
});

test("while the runtime's next one has begun, the first that can start after it is next", () => {
  const [first, ...rest] = queue.lanes;
  if (first === undefined) throw new Error("no lane");
  const begun = { ...first, next: { key: "Q-pay", task: "t-pay" } };
  const { columns } = boardOf({ ...queue, lanes: [begun, ...rest] }, new Map());
  expect(columns[0]?.next?.key).toBe("Q-again");
  // It is the one that gets the next free slot, and not the card of the queued one.
  const own = { ...queue, nextFree: { lane: first.name } };
  const [main] = boardOf(
    { ...own, lanes: [begun, ...rest] },
    new Map(),
  ).columns;
  expect(main?.free).toBe("Q-pay");
  expect(main?.now[0]?.key).toBe("Q-pay");
});

test("a task is connected with all it needs and all that waits for it, however far", () => {
  const lit = connectedTo(board.byKey, "Q-find");
  expect(Object.fromEntries(lit)).toEqual({
    "Q-find": "same",
    "Q-sort": "waits",
    "Q-keep-search": "waits",
  });
  expect(needsAny(board.byKey, ["Q-sort"], ["Q-find"])).toBe(true);
  expect(needsAny(board.byKey, ["Q-find"], ["Q-sort"])).toBe(false);
});

test("what hides a row is named: its feature, or the rest of what runs", () => {
  expect(foldsOverTask(board, "Q-slip")).toEqual([nowFold("lane Main")]);
  expect(foldsOverTask(board, "Q-stars")).toHaveLength(1);
  expect(foldsOverTask(board, "Q-again")).toEqual([]);
});

test("a queue nobody has used leaves the order that is kept as a file", () => {
  const unused = { ...queue, lanes: [], tasks: [], backlog: [] };
  expect(isInUse(unused, [])).toBe(false);
  expect(isInUse(unused, null)).toBe(true);
  expect(isInUse(queue, [])).toBe(true);
});
