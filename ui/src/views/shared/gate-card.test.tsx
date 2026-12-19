import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { SAMPLE_GATE, SAMPLE_NOW } from "../kit/samples.ts";
import { GateCard } from "./gate-card.tsx";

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
