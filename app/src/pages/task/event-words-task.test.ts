/** The words of the events of a task's lifecycle and of what was done to it from outside. */
import { expect, test } from "vitest";
import { said } from "./event-said.ts";

test("a near match says how much of the work the commit holds, and a no who gave it", () => {
  const commit = "0123456789abcdef0123456789abcdef01234567";
  expect(
    said("task.near_match", { kind: "found", commit, matching: 41, total: 42 }),
  ).toBe("Near match found: 0123456 · 41 of 42 lines");
  expect(
    said("task.near_match", {
      kind: "refused",
      commit,
      by: "person",
      channel: "cli",
      note: "another fix",
    }),
  ).toBe("Near match refused: 0123456 · person via cli · another fix");
});

test("a step-in has the words of its card, and a kind that is not known says which", () => {
  const actor = { kind: "person", name: "sam" };
  for (const [kind, title] of [
    ["take", "Took the work over"],
    ["push", "Pushed to the task's branch"],
    ["merge", "Merged it by hand"],
    ["note", "Note"],
  ])
    expect(said("task.intervened", { kind, by: "human", actor })).toBe(
      `${title} · sam`,
    );
  expect(said("task.intervened", { kind: "newer", by: "human" })).toBe(
    "Stepped in · newer · human",
  );
});

test("a rename says the new name, or that it was taken away, and who did it", () => {
  const given = { by: "human", channel: "cli" };
  expect(said("task.renamed", { ...given, name: "Fix login" })).toBe(
    "Task renamed: Fix login · human via cli",
  );
  expect(said("task.renamed", given)).toBe(
    "The task's name was taken away · human via cli",
  );
});
