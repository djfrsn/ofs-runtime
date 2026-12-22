import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import type { GateView } from "../../../../src/ui/server/api-types.ts";
import { SAMPLE_GATE, SAMPLE_NOW } from "../kit/samples.ts";
import { GATE_REFRESH, GateCard } from "./gate-card.tsx";

/** The note line of the one card these tests render. */
const noteLine = () => document.querySelector('[data-slot="gate-note"]');

/** The sample gate with a note written five minutes before `SAMPLE_NOW`. */
const NOTED_GATE: GateView = {
  ...SAMPLE_GATE,
  note: {
    by: "delegate",
    delegate: "foreman-bot",
    text: "checks green, reading the diff",
    at: "2026-03-08T11:55:00.000Z",
    stale: false,
  },
};

/** The same note after the server read it past the machine's limit. */
const STALE_GATE: GateView = {
  ...SAMPLE_GATE,
  note: { ...NOTED_GATE.note!, at: "2026-03-08T11:00:00.000Z", stale: true },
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

test("a note the server read as stale says so, and decides nothing of its own", () => {
  render(<GateCard gate={STALE_GATE} now={SAMPLE_NOW} />);
  expect(noteLine()?.getAttribute("data-stale")).toBe("true");
  expect(noteLine()?.textContent).toContain("1h 00m ago, stale");
  // Staleness is the server's answer, by its clock and the machine's limit: a view that shows
  // gates asks again every minute (`GATE_REFRESH`), so no card ages a note on its own.
  expect(GATE_REFRESH.refreshMs).toBe(60_000);
});
