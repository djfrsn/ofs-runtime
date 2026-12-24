import { expect, test } from "vitest";
import { guaranteesOf } from "./guarantees.ts";

const of = (kept: number, broken: number, error: number) => ({
  kept,
  broken,
  error,
});

test.each([
  ["running", of(5, 1, 0), { end: "broken", text: "Guarantee broke" }],
  ["waiting_gate", of(3, 2, 1), { end: "broken", text: "2 guarantees broke" }],
  ["completed", of(5, 1, 0), { end: "broken", text: "Guarantee broke" }],
  ["completed", of(6, 0, 0), { end: "kept", text: "6 kept" }],
  // Quiet while there is nothing to see: at work, not all judged, and nothing run.
  ["running", of(6, 0, 0), undefined],
  ["completed", of(5, 0, 1), undefined],
  ["completed", of(0, 0, 0), undefined],
  ["completed", undefined, undefined],
] as const)("a %s task with %o says %o", (status, guarantees, said) => {
  expect(guaranteesOf({ status, guarantees }).guarantees).toEqual(said);
});
