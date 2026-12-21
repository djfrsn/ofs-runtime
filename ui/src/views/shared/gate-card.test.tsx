import { act, render, screen, within } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import type { GateView } from "../../../../src/ui/server/api-types.ts";
import { SAMPLE_GATE, SAMPLE_NOW } from "../kit/samples.ts";
import { GateCard } from "./gate-card.tsx";

/** The note line of the one card these tests render. */
const noteLine = () => document.querySelector('[data-slot="gate-note"]');

/** The sample gate with a note written five minutes before `SAMPLE_NOW`, stale after thirty. */
const NOTED_GATE: GateView = {
  ...SAMPLE_GATE,
  note: {
    by: "delegate",
    delegate: "foreman-bot",
    text: "checks green, reading the diff",
    at: "2026-03-08T11:55:00.000Z",
    stale: false,
    staleAfterSeconds: 1800,
  },
};

test("by default the question is a paragraph and the meta line names no stage", () => {
  render(<GateCard gate={SAMPLE_GATE} now={SAMPLE_NOW} />);
  const card = screen.getByRole("article", { name: "Ship this change?" });
  expect(card.querySelector('[data-slot="gate-question"]')?.tagName).toBe("P");
  expect(card.querySelector('[data-slot="gate-stage"]')).toBeNull();
  expect(within(card).queryByRole("heading")).toBeNull();
});

test("each copy button says which gate of which task it answers", () => {
  render(<GateCard gate={SAMPLE_GATE} now={SAMPLE_NOW} />);
  expect(
    screen.getByRole("button", {
      name: "Copy: ofs answer g-sample yes (answers gate ship of task t-sample1)",
    }),
  ).toBeTruthy();
  expect(
    screen.getByRole("button", {
      name: "Copy: ofs answer g-sample no (answers gate ship of task t-sample1)",
    }),
  ).toBeTruthy();
});

test("a view may ask for the stage, a heading for the question, and children under the card", () => {
  render(
    <GateCard gate={SAMPLE_GATE} now={SAMPLE_NOW} showStage level={3}>
      <p>What the inbox shows beside the gate</p>
    </GateCard>,
  );
  const card = screen.getByRole("article", { name: "Ship this change?" });
  const heading = within(card).getByRole("heading", {
    level: 3,
    name: "Ship this change?",
  });
  expect(heading.getAttribute("data-slot")).toBe("gate-question");
  expect(heading.className).toContain("verbatim");
  expect(card.querySelector('[data-slot="gate-stage"]')?.textContent).toBe(
    "stage review",
  );
  expect(card.lastElementChild?.textContent).toBe(
    "What the inbox shows beside the gate",
  );
});

test("the note says who is looking at the gate and how long ago", () => {
  render(<GateCard gate={NOTED_GATE} now={SAMPLE_NOW} />);
  expect(noteLine()?.textContent).toBe(
    "foreman-bot (delegate)is looking at this gate (5m ago)checks green, reading the diff",
  );
  expect(noteLine()?.getAttribute("data-stale")).toBe(null);
});

test("a note goes stale on a page left open, with no event to reload it", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  try {
    render(<GateCard gate={NOTED_GATE} now={SAMPLE_NOW} />);
    expect(noteLine()?.getAttribute("data-stale")).toBe(null);

    // Nobody touches the gate, so no event arrives and nothing reloads the page. The note is
    // five minutes old and goes stale at thirty: twenty-six minutes later it says so, by the
    // card's own clock (the response's `now` plus the time that has passed since).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(26 * 60_000);
    });
    expect(noteLine()?.getAttribute("data-stale")).toBe("true");
    expect(noteLine()?.textContent).toContain("31m ago, stale");
  } finally {
    vi.useRealTimers();
  }
});
