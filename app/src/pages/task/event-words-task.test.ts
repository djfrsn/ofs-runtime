/** The words of the events of a task's lifecycle and of what was done to it from outside. */
import { expect, test } from "vitest";
import { event, said } from "./event-said.ts";
import { rowOf } from "./event-words.ts";

test("a task opened again says which round began, where, who opened it and why", () => {
  const given = { round: 2, by: "human", channel: "cli" };
  expect(said("task.reopened", { ...given, from: "implement" })).toBe(
    "Round 2 began: task opened again at stage implement · human via cli",
  );
  const check = { name: "browser", url: "https://ci.example.test/1" };
  const payload = { ...given, check, reason: "Main is red." };
  expect(said("task.reopened", payload)).toBe(
    "Round 2 began: task opened again · human via cli · browser",
  );
  expect(rowOf(event("task.reopened", payload))?.quote).toBe("Main is red.");
});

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

test("a runner that took over says from which version to which", () => {
  const from = { pid: 11, version: "1.0.0" };
  const to = { pid: 12, version: "2.0.0" };
  expect(said("runner.handover", { from, to, steps: 1 })).toBe(
    "Another runner took over · version 1.0.0 to 2.0.0",
  );
  const back = { from: to, to: from, steps: 0, died: true };
  expect(said("runner.handover", back)).toBe(
    "The runner that took over died; the one before it goes on · version 2.0.0 to 1.0.0",
  );
});

test("the choice of a branch says which, what it was cut from and why, or what was wrong", () => {
  expect(
    said("branch.making", { branch: "epic/gifts", from: "main", why: "Long." }),
  ).toBe("Making the branch epic/gifts · from main");
  expect(
    said("branch.chosen", {
      use: "new",
      branch: "epic/gifts",
      from: "main",
      why: "Long.",
    }),
  ).toBe("Branch chosen: epic/gifts · new, from main · Long.");
  expect(
    said("branch.chosen", { use: "existing", branch: "epic", why: "Fits." }),
  ).toBe("Branch chosen: epic · Fits.");
  expect(said("branch.chosen", { use: "default", problem: "No block." })).toBe(
    "Branch chosen: the factory's · No block.",
  );
});

test("a pause, a stop and a resume say who gave them and the note", () => {
  const given = { by: "human", channel: "cli" };
  expect(
    said("task.paused", { ...given, how: "pause", note: "look first" }),
  ).toBe("Task paused · human via cli · look first");
  expect(said("task.paused", { ...given, how: "stop" })).toBe(
    "Task stopped · human via cli",
  );
  expect(said("task.resumed", { ...given, note: "go on" })).toBe(
    "Task resumed · human via cli · go on",
  );
  expect(said("work.stopped", { during: "turn", reason: "stopped" })).toContain(
    "the task was stopped",
  );
});
