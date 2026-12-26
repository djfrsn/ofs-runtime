// @module-tag ordinary
/** What a verdict says of trials that were cut or never started: their cost, and why they do not count. */
import { expect, it } from "vitest";
import { verdictOf } from "../../src/measure/verdict.js";
import { CLEAR, reportOf, trialAt } from "./verdict-kit.js";

it("a trial that was cut and never run again makes the cost of its configuration a lower bound too", () => {
  const report = reportOf(CLEAR);
  Object.assign(trialAt(report, "middle", "task-1"), {
    outcome: "not-run",
    ran: false,
    cut: true,
    costUnknown: true,
    reason: "the runner stopped while the trial ran",
    usage: {},
  });
  const [large, middle] = verdictOf(report).configurations;
  expect(large?.cost.known).toBe(true);
  expect(middle).toMatchObject({
    counted: 59,
    cost: {
      usd: 2.3,
      known: false,
      text: "≥ $2.30",
      note: "Not known for 1 cut attempt",
    },
  });
});

it("reasons that differ for each trial are summed up after the three most frequent", () => {
  const report = reportOf(CLEAR);
  const setUp = (task: string, reason: string) =>
    Object.assign(trialAt(report, "large", task), {
      outcome: "error",
      ran: false,
      reason,
    });
  for (const at of [1, 2, 3, 4]) setUp(`task-${at}`, `no folder /tmp/${at}`);
  const four = [1, 2, 3, 4].map(
    (at) => `1 never started: no folder /tmp/${at}`,
  );
  expect(verdictOf(report).trials.notes).toEqual(four);
  for (const at of [5, 6]) setUp(`task-${at}`, "no space left");
  expect(verdictOf(report).trials).toEqual({
    counted: 174,
    planned: 180,
    notes: [
      "2 never started: no space left",
      ...four.slice(0, 2),
      "2 left out for 2 other reasons",
    ],
  });
});
