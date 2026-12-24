/** The words of the events of a delivery. */
import { expect, test } from "vitest";
import { rowOf } from "./event-words.ts";

test("a delivery with nothing to deliver names the base and its commit", () => {
  const row = rowOf({
    id: "e2",
    seq: 2,
    time: "2026-01-01T10:00:00.000Z",
    type: "deliver.nothing",
    kind: "runtime",
    stage: "deliver",
    payload: { base: "main", commit: "8c1d0e47b2a95f3360d1" },
  });
  expect(row?.words).toEqual([
    { text: "Nothing to deliver: the work is on " },
    { code: "main" },
    { text: " as " },
    { code: "8c1d0e4" },
  ]);
});
