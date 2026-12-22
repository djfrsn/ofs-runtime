import { render, screen, within } from "@testing-library/react";
import { beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { Timeline, type TimelineRow } from "./timeline.tsx";

beforeEach(() => {
  // The test DOM lays nothing out: every element is as high as the list, and a row is 36 high.
  for (const side of ["clientHeight", "offsetHeight"] as const) {
    const height = vi
      .spyOn(HTMLElement.prototype, side, "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.tagName === "LI" ? 36 : 360;
      });
    onTestFinished(() => height.mockRestore());
  }
  document.documentElement.style.setProperty("--ofs-size-row", "36px");
  onTestFinished(() => {
    document.documentElement.removeAttribute("style");
  });
});

const row = (id: number): TimelineRow => ({
  id: String(id),
  at: "2026-12-22T14:05:09",
  status: { tone: "good", word: "passed" },
  text: `Turn ${id}`,
});

test("a row has its time, its state's word, its text and where it is from", () => {
  render(
    <Timeline
      label="Events"
      rows={[
        {
          ...row(1),
          from: "example.ci",
          to: { kind: "inside", path: "/tasks/t-1" },
        },
      ]}
    />,
  );
  const [item] = screen.getAllByRole("listitem");
  expect(item?.textContent).toBe(
    "2026-12-22 14:05:09passedTurn 1from outside: example.ci",
  );
  expect(screen.getByRole("link").getAttribute("href")).toBe("/tasks/t-1");
});

test("of a long list only the rows in view are in the document, with their place", () => {
  render(
    <Timeline
      label="Events"
      rows={Array.from({ length: 5000 }, (_, index) => row(index))}
    />,
  );
  const region = screen.getByRole("region", { name: "Events" });
  expect(region.tabIndex).toBe(0);
  const items = within(region).getAllByRole("listitem");
  expect(items.length).toBeLessThan(40);
  expect(items[0]?.getAttribute("aria-setsize")).toBe("5000");
  expect(items[0]?.getAttribute("aria-posinset")).toBe("1");
});

test("loading holds a height; an empty and a failed list say why", () => {
  const { rerender } = render(
    <Timeline label="Events" rows={[]} state={{ kind: "loading" }} holds={3} />,
  );
  const line = screen.getByText("Loading").closest("p");
  expect(line?.getAttribute("style")).toContain("3 * var(--ofs-size-row)");
  rerender(<Timeline label="Events" rows={[]} state={{ kind: "loading" }} />);
  expect(line?.getAttribute("style")).toContain("var(--ofs-size-list)");
  rerender(<Timeline label="Events" rows={[]} empty="Not started" />);
  expect(screen.getByText("Not started")).toBeTruthy();
  rerender(
    <Timeline
      label="Events"
      rows={[row(1)]}
      state={{ kind: "error", message: "No log" }}
    />,
  );
  expect(screen.getByText("Error")).toBeTruthy();
  expect(screen.queryByRole("listitem")).toBeNull();
});
