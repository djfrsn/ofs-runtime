import { expect, test } from "vitest";
import { startKey, startWord, StartedBy } from "./start.ts";

const by = (kind: string, name: string, via: string) =>
  ({ kind: "manual", by: { kind, name, via } }) as const;

test.each([
  [
    by("person", "sam", "cli"),
    "manual",
    ["person", "sam", "CLI"],
    "Started by sam in a terminal",
  ],
  [
    by("person", "sam", "control-room"),
    "manual",
    ["person", "sam", undefined],
    "Started by sam in the control room",
  ],
  [
    by("agent", "agent", "cli"),
    "agent",
    ["agent", "Agent", "CLI"],
    "Started by an agent in a terminal",
  ],
  [
    by("delegate", "foreman-bot", "mcp"),
    "agent",
    ["agent", "foreman-bot", undefined],
    "Started by foreman-bot through an agent's session",
  ],
  // An older log: that nobody's trigger started it is all it says.
  [
    { kind: "manual" } as const,
    "manual",
    ["person", "Person", undefined],
    "Started by hand",
  ],
  [
    { kind: "trigger", automation: "issues", key: "412" } as const,
    "by:issues",
    ["automation", "issues", "#412"],
    "Started by the poll trigger issues for 412",
  ],
  [
    {
      kind: "trigger",
      automation: "repeated-problems",
      key: "p-1a2b3c4d-0f0f0f0f0f0f",
      loop: "self-improvement",
    } as const,
    "by:repeated-problems",
    ["automation", "repeated-problems", undefined],
    "Started by the loop repeated-problems",
  ],
  [
    {
      kind: "trigger",
      automation: "self-healing",
      key: "4be1c0d",
      loop: "self-improvement",
    } as const,
    "by:self-healing",
    ["automation", "self-healing", "4be1c0d"],
    "Started by the loop self-healing for 4be1c0d",
  ],
  [
    {
      kind: "trigger",
      automation: "nightly",
      key: "2026-01-15T03:00:00.000Z",
      cause: "schedule",
    } as const,
    "by:nightly",
    ["automation", "nightly", "Schedule"],
    "Started by the schedule of nightly",
  ],
  [
    {
      kind: "trigger",
      automation: "nightly",
      key: "2026-01-15T03:00:00.000Z",
      cause: "asked",
      by: { kind: "person", name: "sam", via: "control-room" },
    } as const,
    "by:nightly",
    ["automation", "nightly", "Run now"],
    "Started by nightly, run now by sam in the control room",
  ],
])("%j is %s, and says %s", (start, key, [kind, name, more], detail) => {
  expect(startKey(start)).toBe(key);
  expect(startWord(start)).toEqual({ kind, name, more, detail });
});

test.each([
  ["example-org/storefront#31", "#31"],
  ["4f1c2d9a8b7e6f5041322314051607f8a9b0c1d2", "4f1c2d9"],
  ["checkout", "checkout"],
])("what an automation took it up for, %s, is said short", (key, more) => {
  expect(startWord({ kind: "trigger", automation: "issues", key })?.more).toBe(
    more,
  );
});

test("a start this page does not know has no word", () => {
  expect(StartedBy.parse({ kind: "tide" })).toBeUndefined();
  expect(startWord(undefined)).toBeUndefined();
  expect(startKey(undefined)).toBe("");
});
