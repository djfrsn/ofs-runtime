import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import type { StageVisitView } from "../../../../src/ui/server/api-types.ts";
import { StageSummary } from "./stage-summary.tsx";
import { TASK } from "./test-data.ts";

const NO_COST = {
  usd: null,
  reported: 0,
  estimatedUsd: null,
  estimated: 0,
  notReported: 1,
  inputTokens: null,
  outputTokens: null,
};

const REVIEW: StageVisitView = {
  stage: "review",
  visit: 2,
  startedAt: "2026-03-08T10:00:00Z",
  worker: "reviewer",
  reviewer: {
    adapter: "codex",
    model: "m-2",
    independence: "other vendor",
    escalated: true,
  },
  checks: [
    { name: "lint", passed: false, runs: 2, failedBefore: false },
    { name: "test", passed: true, runs: 3, failedBefore: true },
  ],
  cost: NO_COST,
  turns: 1,
};

test("a reviewed visit names its reviewer, and its checks say how they ended", () => {
  render(<StageSummary taskId={TASK} visits={[REVIEW]} />);
  const row = document.querySelector('[data-slot="visit-row"]');
  expect(row?.getAttribute("data-rework")).toBe("true");
  expect(row?.textContent).toContain(
    "reviewer reviewed by codex / m-2 · the review policy chose it: other vendor, escalated for high risk",
  );
  expect(row?.textContent).toContain("not ended");
  expect(screen.getByText("failed")).toBeTruthy();
  expect(
    screen.getByText("after failing earlier in this visit (3 runs)"),
  ).toBeTruthy();
});

test("a task that entered no stage says so", () => {
  render(<StageSummary taskId={TASK} visits={[]} />);
  expect(screen.getByText("This task has entered no stage yet.")).toBeTruthy();
});
