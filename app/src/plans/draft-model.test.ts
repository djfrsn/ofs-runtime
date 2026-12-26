// @module-tag ordinary
import { expect, test } from "vitest";
import { dropTarget, seatsOf } from "./draft-model.ts";

test("a drop names the task it goes in front of, the end, or nothing where nothing would change", () => {
  const order = ["a", "b", "c", "d"];
  const drop = (moving: string[], key: string, side: "before" | "after") =>
    dropTarget(order, moving, { key, side });
  expect(drop(["d"], "b", "before")).toEqual({ before: "b" });
  expect(drop(["a"], "b", "after")).toEqual({ before: "c" });
  expect(drop(["a"], "d", "after")).toBe("end");
  expect(drop(["a", "c"], "a", "after")).toEqual({ before: "b" });
  for (const [moving, key, side] of [
    [["b"], "a", "after"],
    [["b"], "b", "before"],
    [["b"], "c", "before"],
    [["c", "d"], "d", "after"],
  ] as const)
    expect(drop([...moving], key, side)).toBeUndefined();
});

const kinds = (order: string[], moved: string[]) =>
  seatsOf({ order, moved }, ["x", "y"]).map((seat) =>
    "key" in seat ? `${seat.kind} ${seat.key}` : `${seat.kind} ${seat.count}`,
  );

test("the small list has the draft as one line, what comes along, its neighbours, and counts the rest", () => {
  expect(kinds(["a", "b", "c", "x", "y"], [])).toEqual([
    "more 2",
    "beside c",
    "draft 2",
  ]);
  expect(kinds(["c", "x", "y", "a", "b"], ["c"])).toEqual([
    "along c",
    "draft 2",
    "beside a",
    "more 1",
  ]);
  expect(kinds(["x", "y"], [])).toEqual(["draft 2"]);
});
