import { render, screen } from "@testing-library/react";
import { expect, test } from "vitest";
import { StatGrid, StatTile } from "./stat-tile.tsx";

test("a tile can carry a note, a sample, a definition and a link on its value with its own label", () => {
  render(
    <StatGrid label="Rework" columns="fit" slot="number-grid">
      <StatTile
        slot="number"
        data-number="rework"
        labelFirst
        label="Rework rate"
        value="12%"
        href="#/tasks?ids=t-1"
        link="value"
        linkLabel="Rework rate: 12%. Show the tasks behind it."
        note="0.4 per task"
        sample="of 7 tasks that finished"
        definition="A stage visited more than once."
      />
    </StatGrid>,
  );
  const grid = screen.getByRole("list", { name: "Rework" });
  expect(grid.getAttribute("data-columns")).toBe("fit");
  expect(grid.getAttribute("data-slot")).toBe("number-grid");
  const tile = grid.querySelector('[data-number="rework"]');
  expect(tile?.getAttribute("data-slot")).toBe("number");
  const parts = [...(tile?.querySelectorAll("[data-slot]") ?? [])].map((el) =>
    el.getAttribute("data-slot"),
  );
  expect(parts).toEqual([
    "number-label",
    "number-value",
    "number-note",
    "number-sample",
    "number-definition",
  ]);
  const link = screen.getByRole("link", {
    name: "Rework rate: 12%. Show the tasks behind it.",
  });
  expect(link.textContent).toBe("12%");
  expect(link.getAttribute("href")).toBe("#/tasks?ids=t-1");
});

test("a value that was not reported says so, with its reason, and is never a zero", () => {
  render(
    <StatGrid label="Cost">
      <StatTile
        label="cost today"
        value="not reported"
        missing
        why="No agent turn reported a cost."
      />
      <StatTile label="cost this week" value="not reported" missing />
      <StatTile label="failed" value="0" zero why="ignored when present" />
    </StatGrid>,
  );
  const [first, second, third] = screen.getAllByRole("listitem");
  expect(first?.getAttribute("data-missing")).toBe("true");
  expect(first?.querySelector('[data-slot="stat-why"]')?.textContent).toBe(
    "No agent turn reported a cost.",
  );
  expect(first?.querySelector('[data-slot="stat-value"]')?.className).toContain(
    "italic",
  );
  expect(second?.querySelector('[data-slot="stat-why"]')).toBeNull();
  expect(third?.getAttribute("data-zero")).toBe("true");
  expect(third?.querySelector('[data-slot="stat-why"]')).toBeNull();
  expect(third?.querySelector('[data-slot="stat-value"]')?.className).toContain(
    "text-faint",
  );
});

test("a whole tile is the link unless only its value is", () => {
  render(
    <StatGrid>
      <StatTile label="at a gate" value="2" href="#/inbox" attention />
    </StatGrid>,
  );
  const link = screen.getByRole("link");
  expect(link.querySelector('[data-slot="stat-label"]')).not.toBeNull();
  expect(link.querySelector('[data-slot="stat-value"]')?.className).toContain(
    "text-accent-ink",
  );
});
