// @module-tag ordinary
/** What the card of the moment says, each fact under its label. */
import { expect, test } from "vitest";
import type { LineFact } from "../kit/line-facts.tsx";
import type { StandingTask } from "./doing-facts.ts";
import { nowFacts } from "./now-facts.ts";

const NOW = "2026-01-15T12:00:00.000Z";
const SINCE = "2026-01-15T11:52:00.000Z";
const facts = (task: Partial<StandingTask>) =>
  Object.fromEntries(
    nowFacts({ status: "running", stage: "implement", ...task }, NOW).map(
      ({ label, value }: LineFact) => [label, value],
    ),
  );

test("an agent: its round, what sent it back, and its action with when it began or ended", () => {
  expect(facts({ doing: { kind: "agent", since: SINCE, round: 2 } })).toEqual({
    Round: "2",
    "Last action": "None yet",
  });
  expect(
    facts({
      doing: {
        kind: "agent",
        since: SINCE,
        again: { kind: "check", name: "unit-tests", attempt: 2, of: 3 },
      },
    }),
  ).toMatchObject({ "Failed check": "unit-tests", Attempt: "2 of 3" });
});

test("checks: which one, and how many are done where there are several", () => {
  const checks = { kind: "checks", since: SINCE, name: "browser" } as const;
  expect(facts({ doing: { ...checks, done: 2, of: 3 } })).toEqual({
    Check: "browser",
    Done: "2 of 3",
  });
  expect(facts({ doing: { ...checks, done: 0, of: 1 } })).toEqual({
    Check: "browser",
  });
});

test("what is not known, and what waits on a person, has no fact", () => {
  expect(facts({})).toEqual({});
  expect(
    facts({ doing: { kind: "gate", since: SINCE, question: "Ship?" } }),
  ).toEqual({});
  expect(facts({ status: "waiting_retry", waiting: "a limit\nmore" })).toEqual({
    "Waiting for": "a limit",
  });
});
