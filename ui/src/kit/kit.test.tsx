import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { TASK_STATUSES } from "../format.ts";
import { ErrorBox } from "./alert.tsx";
import { Badge, CountBadge, StatusBadge } from "./badge.tsx";
import { Button } from "./button.tsx";
import { CommandBox } from "./command.tsx";
import { EmptyState } from "./empty-state.tsx";
import { KeyValueList } from "./key-value.tsx";
import { SegmentedControl } from "./segmented.tsx";
import { StatGrid, StatTile } from "./stat-tile.tsx";
import { Table } from "./table.tsx";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a status badge never relies on colour: each status has its own symbol and a label", () => {
  const { container } = render(
    <>
      {TASK_STATUSES.map((status) => (
        <StatusBadge key={status} status={status} />
      ))}
    </>,
  );
  const badges = [...container.querySelectorAll('[data-slot="status-badge"]')];
  const symbols = badges.map((badge) =>
    badge.querySelector("[data-icon]")?.getAttribute("data-icon"),
  );
  const labels = badges.map((badge) => badge.textContent);
  expect(new Set(symbols).size).toBe(TASK_STATUSES.length);
  expect(labels).toEqual([
    "queued",
    "running",
    "at a gate",
    // Without a due time (none is passed here) the label of a waiting task says no more.
    "waiting to run again",
    "completed",
    "failed",
    "cancelled",
  ]);
  for (const badge of badges) {
    expect(badge.getAttribute("title")).not.toBe("");
  }
});

test("a running task with no runtime process says so in its label and its meaning", () => {
  render(<StatusBadge status="running" stale meaning />);
  expect(screen.getByText("running · no runtime process")).toBeTruthy();
  expect(screen.getByText(/nothing is working on this task/)).toBeTruthy();
});

test("a task waiting to run its command again says when the next run is due", () => {
  render(
    <StatusBadge
      status="waiting_retry"
      retryDueAt="2026-03-08T11:30:00.000Z"
      meaning
    />,
  );
  // The time is the page's local one, as every other stamp is, so only its shape is asserted.
  const label = screen.getByText(
    /^waiting to run again · next run \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/,
  );
  expect(label).toBeTruthy();
  expect(screen.getByText(/holds no run slot/)).toBeTruthy();
  // A due time on any other status is not a wait, so the label says nothing of it.
  render(<StatusBadge status="failed" retryDueAt="2026-03-08T11:30:00.000Z" />);
  expect(screen.getByText("failed")).toBeTruthy();
});

test("a count badge says what it counts to a screen reader and in its tooltip", () => {
  render(<CountBadge count={3} what="open gates" />);
  const badge = screen.getByTitle("3 open gates");
  expect(badge.textContent).toBe("3 open gates");
});

test("a badge shows its words, with an optional icon", () => {
  render(
    <Badge tone="accent" icon="person" title="who">
      person
    </Badge>,
  );
  const badge = screen.getByTitle("who");
  expect(badge.getAttribute("data-tone")).toBe("accent");
  expect(badge.querySelector("svg")).not.toBeNull();
});

test("the command box copies, and says when it could only select the text", async () => {
  vi.useFakeTimers();
  const writeText = vi.fn(() => Promise.resolve());
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  render(<CommandBox command="ofs retry t-1" />);
  const button = screen.getByRole("button", { name: "Copy: ofs retry t-1" });
  await act(async () => {
    fireEvent.click(button);
    await Promise.resolve();
  });
  expect(writeText).toHaveBeenCalledWith("ofs retry t-1");
  expect(button.textContent).toBe("Copied");
  act(() => {
    vi.advanceTimersByTime(2000);
  });
  expect(button.textContent).toBe("Copy");

  writeText.mockImplementation(() => Promise.reject(new Error("denied")));
  await act(async () => {
    fireEvent.click(button);
    await Promise.resolve();
    await Promise.resolve();
  });
  expect(button.textContent).toBe("Select and copy");
  expect(window.getSelection()?.toString()).toBe("ofs retry t-1");
});

function checked(): string | null {
  return screen.getByRole("radio", { checked: true }).textContent;
}

function RangeControl() {
  const [value, setValue] = useState<"a" | "b" | "c">("b");
  return (
    <SegmentedControl
      label="Range"
      value={value}
      onChange={setValue}
      segments={[
        { value: "a", label: "Today" },
        { value: "b", label: "7 days" },
        { value: "c", label: "All" },
      ]}
    />
  );
}

test("the segmented control is a radio group the arrow keys move through", () => {
  render(<RangeControl />);
  const group = screen.getByRole("radiogroup", { name: "Range" });
  expect(checked()).toBe("7 days");
  fireEvent.keyDown(group, { key: "ArrowRight" });
  expect(checked()).toBe("All");
  fireEvent.keyDown(group, { key: "ArrowRight" });
  expect(checked()).toBe("Today");
  fireEvent.keyDown(group, { key: "ArrowLeft" });
  expect(checked()).toBe("All");
  fireEvent.keyDown(group, { key: "Home" });
  expect(checked()).toBe("Today");
  fireEvent.keyDown(group, { key: "End" });
  expect(checked()).toBe("All");
  fireEvent.keyDown(group, { key: "x" });
  expect(checked()).toBe("All");
  fireEvent.click(screen.getByRole("radio", { name: "7 days" }));
  expect(checked()).toBe("7 days");
  expect(screen.getByRole("radio", { name: "7 days" }).tabIndex).toBe(0);
  expect(screen.getByRole("radio", { name: "All" }).tabIndex).toBe(-1);
});

test("a button is a real button that reports a press", () => {
  const onPress = vi.fn();
  render(
    <Button onPress={onPress} icon="copy" label="Copy the id" pressed>
      Copy
    </Button>,
  );
  const button = screen.getByRole("button", { name: "Copy the id" });
  expect(button.getAttribute("type")).toBe("button");
  expect(button.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(button);
  expect(onPress).toHaveBeenCalledOnce();
});

test("a table has a caption and headers, and says so when it has no rows", () => {
  const columns = [
    { key: "id", header: "Task", cell: (row: { id: string }) => row.id },
    { key: "n", header: "Cost", numeric: true, cell: () => "$1.00" },
  ];
  const { rerender } = render(
    <Table
      caption="Tasks"
      columns={columns}
      rows={[{ id: "t-1" }]}
      rowKey={(row) => row.id}
      empty="No task."
    />,
  );
  const table = screen.getByRole("table", { name: "Tasks" });
  expect(screen.getAllByRole("columnheader")).toHaveLength(2);
  expect(table.textContent).toContain("t-1");
  rerender(
    <Table
      caption="Tasks"
      columns={columns}
      rows={[]}
      rowKey={(row) => row.id}
      empty="No task."
    />,
  );
  expect(screen.getByText("No task.")).toBeTruthy();
});

test("key-value list, empty state, error box and stat tiles say what they hold", () => {
  render(
    <>
      <KeyValueList
        items={[
          { term: "Branch", value: "ofs/t-1", hint: "the task's branch" },
        ]}
      />
      <EmptyState
        level={1}
        title="Nothing here"
        text="Start one."
        commands={["ofs run x"]}
      />
      <ErrorBox message="404 Not Found" />
      <StatGrid label="Counts">
        <StatTile value="0" label="failed" zero />
        <StatTile value="2" label="at a gate" attention href="#/tasks" />
      </StatGrid>
    </>,
  );
  expect(screen.getByTitle("the task's branch").textContent).toBe("Branch");
  expect(
    screen.getByRole("heading", { level: 1, name: "Nothing here" }),
  ).toBeTruthy();
  expect(screen.getByRole("alert").textContent).toBe("404 Not Found");
  expect(screen.getByRole("list", { name: "Counts" }).children).toHaveLength(2);
  expect(
    screen.getByRole("link", { name: /at a gate/ }).getAttribute("href"),
  ).toBe("#/tasks");
});
