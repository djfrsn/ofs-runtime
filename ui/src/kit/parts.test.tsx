import { fireEvent, render, screen } from "@testing-library/react";
import { expect, test, vi } from "vitest";
import { Badge, CountBadge, StatusBadge } from "./badge.tsx";
import { Button } from "./button.tsx";
import { Card, Panel } from "./card.tsx";
import { EmptyState } from "./empty-state.tsx";
import { SegmentedControl } from "./segmented.tsx";
import { Disclosure } from "./text.tsx";

test("a card and a panel pass an id, a tab index, aria-* and data-* to their outer element", () => {
  render(
    <>
      <Card
        labelledBy="c-t"
        id="card-1"
        tabIndex={-1}
        aria-describedby="c-d"
        data-task="t-1"
        data-slot="not-mine"
      >
        <h3 id="c-t">Card</h3>
      </Card>
      <Panel labelledBy="p-t" tone="attention" id="panel-1" data-region="r">
        <h2 id="p-t">Panel</h2>
      </Panel>
    </>,
  );
  const card = screen.getByRole("article", { name: "Card" });
  expect(card.id).toBe("card-1");
  expect(card.tabIndex).toBe(-1);
  expect(card.getAttribute("aria-describedby")).toBe("c-d");
  expect(card.getAttribute("data-task")).toBe("t-1");
  expect(card.getAttribute("data-slot")).toBe("card");
  expect(card.getAttribute("data-tone")).toBe("plain");
  const panel = screen.getByRole("region", { name: "Panel" });
  expect(panel.id).toBe("panel-1");
  expect(panel.getAttribute("data-region")).toBe("r");
  expect(panel.getAttribute("data-tone")).toBe("attention");
});

test("a button takes data-* and an icon drawn by the view, which wins over a named one", () => {
  render(
    <>
      <Button
        onPress={() => undefined}
        data-zoom="in"
        icon="copy"
        iconNode={<svg data-testid="own" />}
      >
        Zoom in
      </Button>
      <Button onPress={() => undefined} icon="copy">
        Copy
      </Button>
      <Button onPress={() => undefined}>Plain</Button>
    </>,
  );
  const zoom = screen.getByRole("button", { name: "Zoom in" });
  expect(zoom.getAttribute("data-zoom")).toBe("in");
  expect(zoom.getAttribute("data-slot")).toBe("button");
  expect(zoom.querySelector('[data-testid="own"]')).not.toBeNull();
  expect(zoom.querySelector('[data-icon="copy"]')).toBeNull();
  const copy = screen.getByRole("button", { name: "Copy" });
  expect(copy.querySelector('[data-icon="copy"]')).not.toBeNull();
  expect(
    screen.getByRole("button", { name: "Plain" }).querySelector("svg"),
  ).toBeNull();
});

test("a badge's slot name can be given; it is `badge` otherwise", () => {
  render(
    <>
      <Badge slot="who-badge">person</Badge>
      <Badge>gate</Badge>
    </>,
  );
  expect(screen.getByText("person").getAttribute("data-slot")).toBe(
    "who-badge",
  );
  expect(screen.getByText("gate").getAttribute("data-slot")).toBe("badge");
});

test("a count badge is the positioned box of its hidden words", () => {
  render(<CountBadge count={2} what="failed tasks" />);
  const badge = screen.getByTitle("2 failed tasks");
  expect(badge.className.split(" ")).toContain("relative");
});

test("a status badge wraps its label only when asked to", () => {
  const { container } = render(
    <>
      <StatusBadge status="running" stale wrap />
      <StatusBadge status="queued" />
    </>,
  );
  const [wrapping, plain] = [
    ...container.querySelectorAll('[data-slot="status-badge"]'),
  ];
  expect(wrapping?.getAttribute("data-wrap")).toBe("true");
  expect(wrapping?.className).not.toContain("whitespace-nowrap");
  expect(plain?.getAttribute("data-wrap")).toBeNull();
  expect(plain?.className).toContain("whitespace-nowrap");
});

test("an empty state shows children under its text and commands", () => {
  render(
    <EmptyState title="No tasks" text="None yet." commands={["ofs run x"]}>
      <a href="#/">Back to the overview</a>
    </EmptyState>,
  );
  const empty = screen.getByRole("heading", { name: "No tasks" }).parentElement;
  expect(empty?.lastElementChild?.textContent).toBe("Back to the overview");
});

test("a disclosure can start open, takes a slot name and reports a toggle", () => {
  const onToggle = vi.fn();
  const { container } = render(
    <>
      <Disclosure summary="Rules" open slot="rule-list" onToggle={onToggle}>
        <p>rule one</p>
      </Disclosure>
      <Disclosure summary="Closed">
        <p>hidden</p>
      </Disclosure>
    </>,
  );
  const [open, closed] = [...container.querySelectorAll("details")];
  expect(open?.open).toBe(true);
  expect(open?.getAttribute("data-slot")).toBe("rule-list");
  expect(closed?.open).toBe(false);
  expect(closed?.getAttribute("data-slot")).toBe("disclosure");
  const summary = screen.getByText("Rules");
  expect(summary.className).toContain("focus-ring");
  if (open !== undefined) {
    open.open = false;
    fireEvent(open, new Event("toggle"));
  }
  expect(onToggle).toHaveBeenCalledWith(false);
});

test("a segment may carry an icon beside its word", () => {
  render(
    <SegmentedControl
      label="Layout"
      value="list"
      onChange={() => undefined}
      segments={[
        { value: "list", label: "List", icon: "list" },
        { value: "board", label: "Board", iconNode: <svg data-testid="b" /> },
        { value: "none", label: "None" },
      ]}
    />,
  );
  expect(
    screen.getByRole("radio", { name: "List" }).querySelector("[data-icon]"),
  ).not.toBeNull();
  expect(
    screen
      .getByRole("radio", { name: "Board" })
      .querySelector('[data-testid="b"]'),
  ).not.toBeNull();
  expect(
    screen.getByRole("radio", { name: "None" }).querySelector("svg"),
  ).toBeNull();
});
