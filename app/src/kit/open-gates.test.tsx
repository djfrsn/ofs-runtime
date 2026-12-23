import { render, screen, within } from "@testing-library/react";
import { expect, test } from "vitest";
import { type OpenGate, OpenGates, waitingText } from "./open-gates.tsx";

const NOW = "2026-03-08T15:00:00.000Z";

const gate = (more: Partial<OpenGate> = {}): OpenGate => ({
  id: "g-1",
  to: { kind: "inside", path: "/storefront/tasks/t-1" },
  text: "checkout-limits",
  title: "checkout-limits · SHOP-7 · t-1",
  gate: "scope",
  question: "Is this the right scope?",
  at: "2026-03-08T14:48:00.000Z",
  ...more,
});

const draw = (gates: readonly OpenGate[]) =>
  render(
    <OpenGates
      label="Gates that wait"
      gates={gates}
      now={NOW}
      action="Review gate"
      empty="Nothing waiting on you"
    />,
  );

test("a card is one link to the task, with the gate, what it asks, how long it has waited and where it leads", () => {
  draw([gate(), gate({ id: "g-2", text: "gift-message" })]);
  const list = screen.getByRole("list", { name: "Gates that wait" });
  const [card] = within(list).getAllByRole("link");
  expect(within(list).getAllByRole("link")).toHaveLength(2);
  expect(card?.getAttribute("href")).toBe("/storefront/tasks/t-1");
  expect(card?.getAttribute("title")).toBe("checkout-limits · SHOP-7 · t-1");
  expect(card?.textContent).toBe(
    "Gate scopecheckout-limitsIs this the right scope? · waiting 12mReview gate: checkout-limits",
  );
  // Nothing on it acts: the button is a part of the link.
  expect(within(list).queryByRole("button")).toBeNull();
});

test("what a gate asks is text, whatever it holds, and a gate that asks nothing says how long it has waited", () => {
  const question = '<img src=x onerror="alert(1)"> **bold**';
  const { container } = draw([
    gate({ question }),
    gate({ id: "g-2", question: " " }),
  ]);
  const [first, second] = container.querySelectorAll(".ofs-waits-about");
  expect(first?.textContent).toBe(`${question} · waiting 12m`);
  expect(first?.getAttribute("title")).toBe(question);
  expect(second?.textContent).toBe("waiting 12m");
  expect(container.querySelector("img, strong")).toBeNull();
});

test("with no gate it says so", () => {
  draw([]);
  expect(screen.getByRole("status").textContent).toBe("Nothing waiting on you");
  expect(screen.queryByRole("list")).toBeNull();
});

test("how long a gate has waited is said in words at both ends", () => {
  expect(waitingText("2026-03-08T14:59:40.000Z", NOW)).toBe(
    "waiting under a minute",
  );
  expect(waitingText("2026-03-08T12:00:00.000Z", NOW)).toBe("waiting 3h");
  expect(waitingText("2026-03-07T12:00:00.000Z", NOW)).toBe(
    "waiting since yesterday",
  );
  expect(waitingText("2026-03-01T12:00:00.000Z", NOW)).toBe("waiting 7d");
});
