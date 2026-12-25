import { expect, test } from "vitest";
import { startKey, startWord, StartedBy } from "./start.ts";

const by = (kind: string, name: string, via: string) =>
  ({ kind: "manual", by: { kind, name, via } }) as const;

test.each([
  [
    by("person", "sam", "cli"),
    "manual",
    "Manual",
    "Started by sam in a terminal",
  ],
  [
    by("person", "sam", "control-room"),
    "manual",
    "Manual",
    "Started by sam in the control room",
  ],
  [
    by("agent", "agent", "cli"),
    "agent",
    "Agent",
    "Started by an agent in a terminal",
  ],
  [
    by("delegate", "foreman-bot", "mcp"),
    "agent",
    "Agent",
    "Started by foreman-bot through an agent's session",
  ],
  // An older log: that nobody's trigger started it is all it says.
  [{ kind: "manual" } as const, "manual", "Manual", "Started by hand"],
  [
    { kind: "trigger", automation: "issues", key: "412" } as const,
    "by:issues",
    "issues",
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
    "repeated-problems",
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
    "self-healing",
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
    "nightly",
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
    "nightly",
    "Started by nightly, run now by sam in the control room",
  ],
])("%j is %s, and says %s", (start, key, text, detail) => {
  expect(startKey(start)).toBe(key);
  expect(startWord(start)).toEqual({ text, detail });
});

test("a start this page does not know has no word", () => {
  expect(StartedBy.parse({ kind: "tide" })).toBeUndefined();
  expect(startWord(undefined)).toBeUndefined();
  expect(startKey(undefined)).toBe("");
});
