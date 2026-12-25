/** The words of the events of scores, and of a benchmark run and its trials. */
import { expect, test } from "vitest";
import { said } from "./event-said.ts";

test("a grade the server hides says that it was given, why it is not shown, and what may be known", () => {
  const hidden = said("score.recorded", {
    scorer: "Clarity",
    hidden: {
      why: "no agreement record yet",
      graded: 7,
      cost: "cost $0.2800, $0.0400 on average over 7 judge calls",
      labelled: 3,
      needs: 20,
    },
  });
  for (const part of [
    "Graded by Clarity; the grade is hidden",
    "no agreement record yet",
    "7 graded",
    "cost $0.2800",
    "3 of 20 labels done",
  ])
    expect(hidden).toContain(part);
  expect(
    said("score.recorded", {
      scorer: "Quality",
      label: "solid",
      score: 1,
      passed: true,
      reason: "It does what was asked.",
    }),
  ).toContain("Score Quality: solid");
});

test("a second judgement says whether the label was the same, and the label only when it is shown", () => {
  expect(said("score.repeated", { scorer: "Clarity", same: true })).toContain(
    "Clarity judged a second time: the same label",
  );
  const other = said("score.repeated", {
    scorer: "Quality",
    same: false,
    label: "weak",
  });
  expect(other).toContain("another label");
  expect(other).toContain("weak");
});

test("a setup step of a benchmark trial says in which copy it ran and how it ended", () => {
  const step = { step: "install", copy: "agent", durationMs: 2000 };
  expect(
    said("bench.setup.ran", { ...step, result: "success", exitCode: 0 }),
  ).toContain("Benchmark setup step install (agent copy) ended");
  const failed = said("bench.setup.ran", {
    ...step,
    copy: "exam",
    result: "failed",
    exitCode: 1,
    reason: "no network",
  });
  expect(failed).toContain("Benchmark setup step install (exam copy) failed");
  expect(failed).toContain("no network");
});

test("a queued benchmark run says what it does, what became of its trials and how it ended", () => {
  expect(
    said("bench.run.queued", {
      name: "Which model",
      suite: { slug: "core" },
      configurations: ["a", "b"],
      tasks: ["one"],
      trials: 3,
      kind: "comparison",
    }),
  ).toContain(
    "Benchmark run queued · Which model · core · 2 configurations · 1 task · 3 trials",
  );
  const cell = { configuration: "a", task: "one", trial: 2, index: 7 };
  expect(said("bench.run.trial.started", cell)).toContain(
    "Benchmark trial a / one #2 started",
  );
  expect(
    said("bench.run.trial.ended", { ...cell, outcome: "pass", costUsd: 0.5 }),
  ).toContain("Benchmark trial a / one #2: pass · $0.50");
  expect(
    said("bench.run.trial.ended", { ...cell, outcome: "not-run", cut: true }),
  ).toContain("cut, counted as not run");
  expect(said("bench.run.hurried", {})).toContain("ahead of the tasks");
  expect(said("bench.run.waiting", { reason: "at its limit" })).toContain(
    "Benchmark run waits · at its limit",
  );
  expect(said("bench.run.cancelled", {})).toContain("no further trial starts");
  for (const state of ["succeeded", "failed", "cancelled"])
    expect(said("bench.run.ended", { state })).toContain(
      `Benchmark run ${state}`,
    );
});
