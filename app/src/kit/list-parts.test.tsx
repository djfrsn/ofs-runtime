/**
 * What the parts of a page with a long list do and say, without a browser: the tabs by state, the
 * bar, the rows and the first-use picture. Their look: `test/browser/next/tasks.test.ts`.
 */
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, test, vi } from "vitest";
import { FirstUse } from "./first-use.tsx";
import { FilterMenu, ListBar, ListPage, Segments } from "./list-bar.tsx";
import { type LongRow, LongRows } from "./long-rows.tsx";
import type { RowMark } from "./row-mark.tsx";
import { StateTabs } from "./state-tabs.tsx";

const TABS = [
  { value: "all", label: "All" },
  { value: "waiting", label: "Waiting", count: 1204, waiting: true },
  { value: "queued", label: "Queued", count: 0 },
  { value: "blocked", label: "Blocked", notBuilt: true },
];

test("a tab says how many it holds, with the mark of what waits; at zero it has its label alone", () => {
  render(
    <StateTabs label="By state" tabs={TABS} value="all" onChange={vi.fn()} />,
  );
  const waiting = screen.getByRole("tab", { name: /^Waiting/ });
  expect(waiting.textContent).toBe("Waiting1,204");
  expect(waiting.querySelector(".ofs-state-tab-mark")).not.toBeNull();
  expect(screen.getByRole("tab", { name: "Queued" }).textContent).toBe(
    "Queued",
  );
});

const stops = () =>
  screen.getAllByRole("tab").map((tab) => tab.getAttribute("tabindex"));

test("the keyboard has one stop in the tabs: the one shown, or the first when none is", () => {
  const page = render(
    <StateTabs
      label="By state"
      tabs={TABS}
      value="queued"
      onChange={vi.fn()}
    />,
  );
  expect(stops()).toEqual(["-1", "-1", "0", "-1"]);
  page.rerender(
    <StateTabs label="By state" tabs={TABS} value="gone" onChange={vi.fn()} />,
  );
  expect(stops()).toEqual(["0", "-1", "-1", "-1"]);
  expect(screen.queryByRole("tab", { selected: true })).toBeNull();
});

test("a key that moves nothing, or one from outside the tabs, changes nothing", () => {
  const onChange = vi.fn();
  render(
    <StateTabs label="By state" tabs={TABS} value="all" onChange={onChange} />,
  );
  fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowRight" });
  screen.getByRole("tab", { name: "All" }).focus();
  fireEvent.keyDown(screen.getByRole("tablist"), { key: "Enter" });
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.keyDown(screen.getByRole("tablist"), { key: "ArrowLeft" });
  expect(document.activeElement?.textContent).toBe("Blocked");
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab", { name: "Blocked" }));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("tab", { name: "Queued" }));
  expect(onChange).toHaveBeenCalledWith("queued");
});

test("a filter says the value it has, also one that is not among its choices; one not built opens nothing", () => {
  const choices = [{ value: "", label: "All" }];
  const page = render(
    <FilterMenu
      label="Stage"
      choices={choices}
      value="spec"
      onChoose={vi.fn()}
    />,
  );
  expect(screen.getByRole("button").textContent).toBe("Stagespec");
  page.rerender(
    <FilterMenu
      label="Stage"
      choices={choices}
      value=""
      onChoose={vi.fn()}
      notBuilt
    />,
  );
  const off = screen.getByRole("button");
  expect(off.textContent).toBe("StageAll");
  expect(off.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(off);
  expect(screen.queryByRole("menu")).toBeNull();
});

test("the way a list is looked at is pressed, and one that is not built cannot be", () => {
  const onChange = vi.fn();
  render(
    <Segments
      label="View"
      items={[
        { value: "list", label: "List", icon: "list" },
        { value: "grid", label: "Grid", icon: "dashboard" },
        { value: "board", label: "Board", icon: "dashboard", notBuilt: true },
      ]}
      value="list"
      onChange={onChange}
    />,
  );
  const view = within(screen.getByRole("group", { name: "View" }));
  expect(
    view.getByRole("button", { name: "List", pressed: true }),
  ).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Board" }));
  expect(onChange).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: "Grid" }));
  expect(onChange).toHaveBeenCalledWith("grid");
});

test("a bar without a note keeps the place of one, and a page without a bar has none", () => {
  const page = render(
    <ListPage tabs="tabs" bar={<ListBar>search</ListBar>}>
      rows
    </ListPage>,
  );
  expect(screen.getByRole("status").textContent).toBe("");
  expect(page.container.querySelector(".ofs-list-page-bar")).not.toBeNull();
  page.rerender(<ListPage tabs="tabs">rows</ListPage>);
  expect(page.container.querySelector(".ofs-list-page-bar")).toBeNull();
});

test("the first-use picture is not read out, and it has its ways on and its foot only when given", () => {
  const page = render(
    <FirstUse title="Nothing yet" text="It fills by itself." />,
  );
  expect(screen.getByRole("heading", { level: 2 }).textContent).toBe(
    "Nothing yet",
  );
  const picture = page.container.querySelector(".ofs-first-picture");
  expect(picture?.getAttribute("aria-hidden")).toBe("true");
  expect(page.container.querySelector(".ofs-first-actions")).toBeNull();
  expect(page.container.querySelector(".ofs-first-foot")).toBeNull();
  page.rerender(
    <FirstUse
      title="Nothing yet"
      text="It fills by itself."
      actions={<button type="button">Start</button>}
      foot={{ state: "ok", text: "Runner online" }}
    />,
  );
  expect(screen.getByRole("button", { name: "Start" })).toBeTruthy();
  expect(page.container.querySelector(".ofs-first-foot")?.textContent).toBe(
    "Runner online",
  );
});

beforeEach(() => {
  // The test DOM lays nothing out: what scrolls is given a height here, and each row its own.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(400);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(40);
  // It has no style sheet either. The list reads the height of a row it has not drawn from this
  // token: without it every row is no height at all, all of them are in view, and all are drawn.
  document.documentElement.style.setProperty("--ofs-size-long-row", "40px");
  return () => {
    document.documentElement.removeAttribute("style");
    vi.restoreAllMocks();
  };
});

const row = (id: string, other: Partial<LongRow> = {}): LongRow => ({
  id,
  to: { kind: "inside", path: `/shop/tasks/${id}` },
  text: `task ${id}`,
  mark: "running",
  state: "Running",
  cost: "$1.00",
  at: "2026-01-15T10:30:00.000Z",
  ...other,
});
const NOW = "2026-01-15T10:42:00.000Z";

test("a row is a link named by its text and its state, with its facts in one order", () => {
  render(
    <LongRows
      label="Tasks"
      now={NOW}
      rows={[
        row("1", {
          back: 1200,
          pill: { state: "fail", word: "Failed at check", detail: "why" },
          place: { text: "Check", detail: "check" },
          start: {
            kind: "automation",
            name: "nightly",
            more: "Schedule",
            detail: "Started by the schedule of nightly",
          },
        }),
        row("2", {
          pill: { state: "none", word: "Queued", detail: "It waits" },
          at: null,
        }),
      ]}
    />,
  );
  const [first, second] = within(
    screen.getByRole("list", { name: "Tasks" }),
  ).getAllByRole("link");
  expect(first?.getAttribute("href")).toBe("/shop/tasks/1");
  expect(first?.textContent).toBe(
    "task 1, Running sent back 1,200× Failed at check: why Check Automation: nightly · Schedule $1.00 12m",
  );
  // What it says when it is pointed at is the kit's, not a title of the browser's.
  expect(first?.querySelector(".ofs-long-text")?.hasAttribute("title")).toBe(
    false,
  );
  expect(second?.textContent).toBe(
    "task 2, Running  Queued: It waits   $1.00 not recorded",
  );
});

test.each([
  ["waiting", "[data-state=warn]"],
  ["failed", "[data-state=fail]"],
  ["held", ".ofs-long-bars"],
  ["running", ".ofs-long-play"],
  ["queued", "[data-mark=queued] .kit-icon"],
  ["done", "[data-mark=done] [data-icon=done]"],
  ["ended", "[data-mark=ended] .kit-icon"],
] satisfies [RowMark, string][])(
  "a row that is %s has its own mark, which is not read out",
  (mark, drawn) => {
    render(<LongRows label="Tasks" now={NOW} rows={[row("1", { mark })]} />);
    const link = screen.getByRole("link");
    expect(link.getAttribute("data-mark")).toBe(mark);
    expect(link.querySelector(drawn)).not.toBeNull();
    expect(link.textContent).toBe("task 1, Running     $1.00 12m");
  },
);

const says = (id: string) => `The words of ${id}`;

test("a row that has the focus says more of itself, by the one tooltip of the list, until Escape", async () => {
  const rows = [row("1"), row("2")];
  const { rerender } = render(
    <LongRows label="Tasks" now={NOW} rows={rows} says={says} />,
  );
  const [first, second] = screen.getAllByRole("link");
  expect(screen.queryByRole("tooltip")).toBeNull();
  act(() => first?.focus());
  const tip = await screen.findByRole("tooltip");
  expect(tip.textContent).toBe("The words of 1");
  expect(first?.getAttribute("aria-describedby")).toBe(tip.id);
  expect(second?.hasAttribute("aria-describedby")).toBe(false);
  // Its words change in their place: it is the same card.
  rerender(
    <LongRows label="Tasks" now={NOW} rows={rows} says={(id) => `Now ${id}`} />,
  );
  expect(screen.getByRole("tooltip")).toBe(tip);
  expect(tip.textContent).toBe("Now 1");
  act(() => second?.focus());
  await expect
    .poll(() => screen.getByRole("tooltip").textContent)
    .toBe("Now 2");
  expect(first?.hasAttribute("aria-describedby")).toBe(false);
  expect(second?.getAttribute("aria-describedby")).toBe(tip.id);
  fireEvent.keyDown(document.body, { key: "Escape" });
  await expect.poll(() => screen.queryByRole("tooltip")).toBeNull();
});

test("of a long list only the rows near what is seen are in the document, each with its place of all, and no other was ever drawn", () => {
  const rows = Array.from({ length: 3000 }, (_, at) => row(String(at)));
  const made = vi.spyOn(document, "createElement");
  render(
    <div style={{ overflowY: "auto" }}>
      <LongRows label="Tasks" now={NOW} rows={rows} />
    </div>,
  );
  const drawn = screen.getAllByRole("listitem");
  expect(drawn.length).toBeGreaterThan(8);
  expect(drawn.length).toBeLessThan(40);
  const everDrawn = made.mock.calls.filter(([name]) => name === "li");
  expect(everDrawn.length).toBeLessThan(40);
  expect(drawn[2]?.getAttribute("aria-posinset")).toBe("3");
  expect(drawn[2]?.getAttribute("aria-setsize")).toBe("3000");
});
