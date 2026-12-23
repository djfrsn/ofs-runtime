/** What a list of records does and says, without a browser. Its look and motion: `test/browser/next/`. */
import { act, fireEvent, render, screen } from "@testing-library/react";
import { expect, onTestFinished, test, vi } from "vitest";
import { RecordList, type RecordRow } from "./record-list.tsx";
import { Tabs } from "./tabs.tsx";

const NOW = "2026-01-15T10:42:00.000Z";

const ROWS: readonly RecordRow[] = [
  {
    id: "1",
    icon: "improvement",
    title: "Run the tests",
    line: "3 signals in 3 tasks",
    state: { state: "warn", word: "Waiting on you", detail: "Not answered" },
    where: { icon: "branch", text: "Branch ofs/improve-1" },
    at: "2026-01-15T10:30:00.000Z",
  },
  {
    id: "2",
    icon: "pattern",
    title: "git push denied",
    line: "2 signals in 2 tasks",
    state: { state: "none", word: "Under the threshold" },
    at: null,
  },
  { id: "3", icon: "pattern", title: "No state", line: "", at: null },
];

/** The word of a row's button that is drawn. */
const shown = (row: HTMLElement | undefined) =>
  row?.querySelector('.ofs-record-opens [aria-hidden="false"]')?.textContent;

const list = (open: string | undefined, onOpen = vi.fn()) => (
  <RecordList
    label="Records"
    rows={ROWS}
    now={NOW}
    empty="Nothing to review"
    open={open}
    onOpen={onOpen}
    record="The record itself"
  />
);

test("each row says its name, what stands behind it, its state in words, where it is kept and since when", () => {
  render(list(undefined));
  const rows = screen.getAllByRole("button");
  expect(rows.map((row) => row.textContent)).toEqual([
    "Run the tests 3 signals in 3 tasks Waiting on you: Not answered OpenClose Branch ofs/improve-1 12m",
    // A row without a place has the room of one, so the rows stand in columns.
    "git push denied 2 signals in 2 tasks Under the threshold OpenClose  not recorded",
    "No state   OpenClose  not recorded",
  ]);
  // The pill of a row has its words alone, in the colour of its state.
  expect(rows[0]?.querySelector(".kit-pill")?.getAttribute("data-state")).toBe(
    "warn",
  );
  expect(screen.getByRole("list").querySelector(".kit-mark")).toBeNull();
  expect(screen.queryByText("The record itself")).toBeNull();
});

test("the open row has its record under it, and says which word of its button holds", () => {
  render(list("2"));
  const [first, second] = screen.getAllByRole("button");
  expect(first?.getAttribute("aria-expanded")).toBe("false");
  expect(second?.getAttribute("aria-expanded")).toBe("true");
  expect(screen.getByText("The record itself").closest("li")).toBe(
    second?.closest("li"),
  );
  expect(shown(first)).toBe("Open");
  expect(shown(second)).toBe("Close");
});

test("a press asks for the row to be opened, and one on the open row for none", () => {
  const onOpen = vi.fn();
  const page = render(list(undefined, onOpen));
  fireEvent.click(screen.getByRole("button", { name: /^Run the tests/ }));
  expect(onOpen).toHaveBeenLastCalledWith("1");
  page.rerender(list("1", onOpen));
  fireEvent.click(screen.getByRole("button", { name: /^Run the tests/ }));
  expect(onOpen).toHaveBeenLastCalledWith(undefined);
});

test("without a row it says why there is none", () => {
  render(
    <RecordList
      label="Records"
      rows={[]}
      now={NOW}
      empty="Nothing to review"
      open={undefined}
      onOpen={vi.fn()}
      record={null}
    />,
  );
  expect(screen.getByText("Nothing to review")).toBeTruthy();
  expect(screen.queryByRole("list")).toBeNull();
});

test("a tab that is off says why, to who hovers and to who listens", () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());
  render(
    <Tabs
      label="Groups"
      look="chips"
      value="a"
      onChange={vi.fn()}
      items={[
        { value: "a", label: "To review", content: "Rows" },
        {
          value: "b",
          label: "In flight",
          content: "",
          disabled: true,
          hint: "Not built yet",
        },
      ]}
    />,
  );
  const off = screen.getByRole("tab", { name: "In flight : Not built yet" });
  expect(off.getAttribute("aria-disabled")).toBe("true");
  expect(off.title).toBe("");
  fireEvent.mouseEnter(off);
  fireEvent.mouseMove(off);
  act(() => void vi.advanceTimersByTime(1000));
  expect(screen.getByRole("tooltip").textContent).toBe("Not built yet");
  expect(screen.getByRole("tab", { name: "To review" }).title).toBe(
    "To review",
  );
});
