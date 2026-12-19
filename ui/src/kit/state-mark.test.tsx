import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { StateMark } from "./state-mark.tsx";

test("a state mark is a hidden symbol and a word, with its own slot and data hooks", () => {
  const { container } = render(
    <StateMark
      symbol="disc-tick"
      meaning="outcome-pass"
      word="pass"
      strong
      slot="outcome"
      data-outcome="pass"
    />,
  );
  const mark = container.querySelector('[data-slot="outcome"]');
  expect(mark?.getAttribute("data-outcome")).toBe("pass");
  expect(mark?.className).toContain("font-semibold");
  expect(mark?.textContent).toBe("pass");
  const icon = mark?.querySelector("svg");
  expect(icon?.getAttribute("data-icon")).toBe("outcome-pass");
  expect(icon?.getAttribute("aria-hidden")).toBe("true");
  expect(mark?.querySelector('[data-slot="outcome-word"]')?.textContent).toBe(
    "pass",
  );
});

test("framed as a status, a state that waits for a person takes the accent; the word slot can be named", () => {
  render(
    <StateMark
      frame="status"
      symbol="ring-half"
      word="open"
      emphasis="attention"
      title="not merged yet"
      slot="proposal-state"
      wordSlot="proposal-state-label"
    />,
  );
  const mark = screen.getByTitle("not merged yet");
  expect(mark.className).toContain("rounded-status");
  expect(mark.className).toContain("text-accent-ink");
  expect(mark.querySelector(".text-accent")).not.toBeNull();
  expect(
    mark.querySelector('[data-slot="proposal-state-label"]')?.textContent,
  ).toBe("open");
  expect(mark.querySelector("svg")?.getAttribute("data-icon")).toBe(
    "ring-half",
  );
});

test("as a badge, a state mark is a badge with the symbol and the word", () => {
  const { container } = render(
    <>
      <StateMark
        frame="badge"
        tone="outline"
        symbol="triangle-bar"
        word="unvalidated"
      />
      <StateMark
        frame="badge"
        symbol="ring-tick"
        word="validated"
        emphasis="quiet"
      />
    </>,
  );
  const badges = [...container.querySelectorAll('[data-slot="badge"]')];
  expect(badges.map((b) => b.getAttribute("data-tone"))).toEqual([
    "outline",
    "neutral",
  ]);
  expect(badges[0]?.querySelector("svg")?.getAttribute("width")).toBe("12");
  expect(badges[0]?.textContent).toBe("unvalidated");
  expect(
    container.querySelectorAll('[data-slot="state-mark"]')[1]?.className,
  ).toContain("text-muted");
});
