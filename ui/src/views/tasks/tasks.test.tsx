import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type {
  TaskRowView,
  TasksResponse,
} from "../../../../src/ui/server/api-types.ts";
import { ServicesProvider } from "../../data/services.tsx";
import { parseRoute } from "../../shell/routes.ts";
import { type FakeAnswer, fakeServices, json } from "../../testing/fakes.ts";
import { BOARD_CARDS } from "./task-board.tsx";
import { PAGE } from "./task-table.tsx";
import { TasksView } from "./tasks-view.tsx";

const NOW = "2026-03-08T12:00:00.000Z";
const REWORK =
  "Rework is stage visits above one, summed over the stages: a stage a task entered three times adds 2. A retry, a rejected output and a failed check are counted on their own and are not rework.";

function task(over: Partial<TaskRowView> = {}): TaskRowView {
  return {
    factory: { id: "f-1", name: "storefront" },
    id: "t-1",
    title: "Add a gift message field",
    status: "completed",
    stage: "report",
    createdAt: "2026-03-08T10:00:00.000Z",
    statusSince: "2026-03-08T11:00:00.000Z",
    cost: {
      usd: 0.12,
      reported: 2,
      estimatedUsd: null,
      estimated: 0,
      notReported: 1,
      inputTokens: null,
      outputTokens: null,
    },
    rework: 0,
    ...over,
  };
}

const ROWS: readonly TaskRowView[] = [
  task({ finishedAt: "2026-03-08T11:00:00.000Z" }),
  task({
    id: "t-2",
    title: "Speed up <b>search</b>",
    status: "running",
    stage: "implement",
    createdAt: "2026-03-08T11:30:00.000Z",
    cost: {
      usd: null,
      reported: 0,
      estimatedUsd: null,
      estimated: 0,
      notReported: 2,
      inputTokens: null,
      outputTokens: null,
    },
    rework: 2,
  }),
  task({
    id: "t-3",
    factory: { id: "f-2", name: "docs-site" },
    title: "Fix the broken links",
    status: "waiting_gate",
    stage: "plan",
    createdAt: "2026-03-07T10:00:00.000Z",
  }),
  task({
    id: "t-4",
    title: "",
    status: "queued",
    createdAt: "2026-03-08T11:59:00.000Z",
  }),
  task({
    id: "t-5",
    title: "Rename the button",
    status: "failed",
    stage: "implement",
    createdAt: "2026-03-06T10:00:00.000Z",
    finishedAt: "2026-03-08T11:50:00.000Z",
  }),
];
// The queued task has not started.
const QUEUED: TaskRowView = (() => {
  const { stage: _stage, ...rest } = ROWS[3]!;
  return rest;
})();

function response(over: Partial<TasksResponse> = {}): TasksResponse {
  return {
    now: NOW,
    tasks: [ROWS[0]!, ROWS[1]!, ROWS[2]!, QUEUED, ROWS[4]!],
    factories: [
      { id: "f-1", name: "storefront" },
      { id: "f-2", name: "docs-site" },
    ],
    stages: ["plan", "implement", "report"],
    runtimeAlive: false,
    definitions: { rework: REWORK },
    ...over,
  };
}

function show(hash: string, answer: FakeAnswer = json(response())) {
  window.location.hash = hash;
  const answers = new Map([["/api/tasks", answer]]);
  const fake = fakeServices(answers);
  const view = render(
    <ServicesProvider services={fake.services}>
      <TasksView route={parseRoute(hash)} />
    </ServicesProvider>,
  );
  const rerender = (next: string) => {
    window.location.hash = next;
    view.rerender(
      <ServicesProvider services={fake.services}>
        <TasksView route={parseRoute(next)} />
      </ServicesProvider>,
    );
  };
  return { ...fake, answers, rerender };
}

function bodyRows(): HTMLElement[] {
  const table = screen.getByRole("table", { name: "Tasks" });
  const groups = within(table).getAllByRole("rowgroup");
  return within(groups[1]!).getAllByRole("row");
}

function rowIds(): string[] {
  return bodyRows().map(
    (row) => within(row).getAllByRole("link")[0]!.textContent ?? "",
  );
}

/** The ticket key shown on each row or card that has one (`ofs run --ticket`). */
function ticketCells(): string[] {
  return [...document.querySelectorAll('[data-slot="task-ticket"]')].map((e) =>
    (e.textContent ?? "").trim(),
  );
}

function valueOf(element: HTMLElement): string | null {
  if (element instanceof HTMLInputElement) return element.value;
  if (element instanceof HTMLSelectElement) return element.value;
  return null;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("the list shows every task, newest first, and says how many it shows of how many", async () => {
  show("#/tasks");
  expect(screen.getByText("Loading the tasks…")).toBeTruthy();
  await screen.findByText("5 of 5 tasks");
  expect(rowIds()).toEqual(["t-4", "t-2", "t-1", "t-3", "t-5"]);
  expect(screen.getByText("5 tasks")).toBeTruthy();
  expect(screen.getByRole("search")).toBeTruthy();
  expect(screen.getByText("(empty request)")).toBeTruthy();
});

test("a ticket key is shown beside the id, in the list and on the board, and the filter matches it", async () => {
  const keyed = task({ id: "t-6", ticket: "0.2.5-2", stage: "plan" });
  const answer = json(response({ tasks: [...response().tasks, keyed] }));
  const { rerender } = show("#/tasks", answer);
  await screen.findByText("6 of 6 tasks");
  // Exactly one row shows a key: the five tasks without one show none.
  expect(ticketCells()).toEqual(["0.2.5-2"]);

  // The free-text filter matches the key, so a person finds the slice by the name they chose.
  const input = screen.getByRole("searchbox", { name: "Filter tasks by text" });
  fireEvent.change(input, { target: { value: "0.2.5-2" } });
  await waitFor(() => expect(rowIds()).toEqual(["t-6"]));

  // A card of the board names it beside the id too.
  rerender("#/tasks?view=board");
  await screen.findByRole("list", { name: "Tasks by stage" });
  expect(ticketCells()).toEqual(["0.2.5-2"]);
});

test("a status is never colour alone: a symbol, a word and what it means; a stale run says so", async () => {
  show("#/tasks");
  await screen.findByText("5 of 5 tasks");
  for (const row of bodyRows()) {
    const badge = row.querySelector('[data-slot="status-badge"]');
    expect(badge?.querySelector("[data-icon^='status-']")).not.toBeNull();
    expect(badge?.textContent).not.toBe("");
  }
  expect(screen.getByText("running · no runtime process")).toBeTruthy();
  expect(screen.getByText("waits for a person to answer a gate")).toBeTruthy();
});

test("a running task with a live runtime process is plainly running", async () => {
  show("#/tasks", json(response({ runtimeAlive: true })));
  await screen.findByText("5 of 5 tasks");
  expect(screen.queryByText("running · no runtime process")).toBeNull();
  const table = screen.getByRole("table", { name: "Tasks" });
  expect(within(table).getByText("running")).toBeTruthy();
});

test("a cost nobody reported is not reported, never zero; rework says what it counts", async () => {
  show("#/tasks");
  await screen.findByText("5 of 5 tasks");
  const running = bodyRows()[1]!;
  expect(within(running).getByText("not reported")).toBeTruthy();
  expect(running.textContent).not.toContain("$0.00");
  const completed = bodyRows()[2]!;
  expect(within(completed).getByText("$0.12")).toBeTruthy();
  expect(within(completed).getByText("1 turn reported no cost")).toBeTruthy();
  expect(within(completed).getByTitle(REWORK).textContent).toBe("0");
  expect(within(running).getByTitle(REWORK).textContent).toBe("2");
  expect(screen.getByRole("columnheader", { name: "Rework" }).title).toBe(
    REWORK,
  );
  expect(screen.getByText("Rework:").parentElement?.textContent).toBe(
    `Rework: ${REWORK}`,
  );
});

test("text from the log that holds markup is shown as text", async () => {
  show("#/tasks");
  await screen.findByText("Speed up <b>search</b>");
  expect(document.querySelector("b")).toBeNull();
});

test("the filters are read from the address", async () => {
  show("#/tasks?factory=f-1&status=failed");
  await screen.findByText("1 of 5 tasks");
  expect(rowIds()).toEqual(["t-5"]);
  expect(valueOf(screen.getByLabelText("Factory"))).toBe("f-1");
});

test("a filter that is changed is written to the address, and paging starts again", async () => {
  show("#/tasks");
  await screen.findByText("5 of 5 tasks");
  fireEvent.change(screen.getByLabelText("Stage"), {
    target: { value: "implement" },
  });
  expect(window.location.hash).toBe("#/tasks?stage=implement");
  expect(rowIds()).toEqual(["t-2", "t-5"]);
  fireEvent.change(screen.getByLabelText("Status"), {
    target: { value: "failed" },
  });
  expect(window.location.hash).toBe("#/tasks?status=failed&stage=implement");
  fireEvent.change(screen.getByLabelText("Factory"), {
    target: { value: "f-2" },
  });
  expect(screen.getByText("0 of 5 tasks")).toBeTruthy();
  expect(screen.getByText("No task matches these filters")).toBeTruthy();
  expect(screen.getByText("Change or clear the filters above.")).toBeTruthy();
});

test("typing filters the list without losing focus or the caret, and the address follows", async () => {
  const { answers, source } = show("#/tasks");
  await screen.findByText("5 of 5 tasks");
  const input = screen.getByRole("searchbox", { name: "Filter tasks by text" });
  input.focus();
  fireEvent.change(input, { target: { value: "docs" } });
  await waitFor(() => expect(rowIds()).toEqual(["t-3"]));
  expect(window.location.hash).toBe("#/tasks?q=docs");
  expect(document.activeElement).toBe(input);
  // A new event reloads the list; the field keeps what was typed and the focus.
  answers.set(
    "/api/tasks",
    json(response({ now: "2026-03-08T12:30:00.000Z" })),
  );
  source.connection().onFactories();
  await waitFor(() => expect(screen.getByText("1 of 5 tasks")).toBeTruthy());
  expect(document.activeElement).toBe(input);
  expect(valueOf(input)).toBe("docs");
});

test("“/” focuses the text filter, but not while typing in a field", async () => {
  show("#/tasks");
  await screen.findByText("5 of 5 tasks");
  const input = screen.getByRole("searchbox");
  fireEvent.keyDown(document.body, { key: "/", ctrlKey: true });
  expect(document.activeElement).not.toBe(input);
  fireEvent.keyDown(document.body, { key: "/" });
  expect(document.activeElement).toBe(input);
  const select = screen.getByLabelText("Stage");
  select.focus();
  fireEvent.keyDown(select, { key: "/" });
  expect(document.activeElement).toBe(select);
  fireEvent.keyDown(document.body, { key: "x" });
  expect(document.activeElement).toBe(select);
});

test("an address set from outside (a link, the back button) sets the filters again", async () => {
  const { rerender } = show("#/tasks?status=failed&q=rename");
  await screen.findByText("1 of 5 tasks");
  rerender("#/tasks");
  await screen.findByText("5 of 5 tasks");
  expect(valueOf(screen.getByRole("searchbox"))).toBe("");
  rerender("#/tasks?status=failed");
  await screen.findByText("1 of 5 tasks");
  rerender("#/tasks?status=queued");
  await waitFor(() => expect(rowIds()).toEqual(["t-4"]));
  expect(window.location.hash).toBe("#/tasks?status=queued");
  // An address of another view leaves the filters as they are.
  rerender("#/inbox");
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(rowIds()).toEqual(["t-4"]);
});

test("text still waiting to be applied does not overwrite an address set from outside", async () => {
  show("#/tasks");
  await screen.findByText("5 of 5 tasks");
  const input = screen.getByRole("searchbox");
  vi.useFakeTimers();
  fireEvent.change(input, { target: { value: "rename" } });
  // The typing timer runs out after the address changed and before the page is drawn again.
  act(() => {
    window.location.hash = "#/tasks?status=queued";
    window.dispatchEvent(new Event("hashchange"));
    vi.advanceTimersByTime(80);
  });
  expect(window.location.hash).toBe("#/tasks?status=queued");
  expect(valueOf(input)).toBe("");
  expect(rowIds()).toEqual(["t-4"]);
});

test("ids from another view narrow the list to exactly those tasks, and a button drops them", async () => {
  show("#/tasks?ids=t-1,t-3");
  await screen.findByText("2 of 5 tasks");
  expect(
    screen.getByText(/These are the 2 tasks behind one number or one pattern/),
  ).toBeTruthy();
  fireEvent.click(
    screen.getByRole("button", { name: "Show every task again" }),
  );
  expect(screen.getByText("5 of 5 tasks")).toBeTruthy();
  expect(window.location.hash).toBe("#/tasks");
});

test("Finished sorts newest finished first, the unfinished after, and is kept in the address", async () => {
  show("#/tasks");
  await screen.findByText("5 of 5 tasks");
  const sort = screen.getByRole("button", { name: "Finished" });
  expect(sort.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(sort);
  expect(window.location.hash).toBe("#/tasks?sort=finished");
  expect(screen.getByText("5 of 5 tasks, newest finished first")).toBeTruthy();
  expect(rowIds()).toEqual(["t-5", "t-1", "t-4", "t-2", "t-3"]);
  const header = screen.getByRole("columnheader", { name: "Finished" });
  expect(header.getAttribute("aria-sort")).toBe("descending");
  fireEvent.click(screen.getByRole("button", { name: "Finished" }));
  expect(window.location.hash).toBe("#/tasks");
});

test("a home with no task says how to begin, which a filter that matches nothing does not", async () => {
  show("#/tasks?status=failed", json(response({ tasks: [] })));
  await screen.findByText("No task yet");
  expect(screen.getByText('ofs run "<what you want done>"')).toBeTruthy();
  expect(screen.queryByText("No task matches these filters")).toBeNull();
});

test("the board has a column per stage in order, the unstarted last, and links past 40 cards", async () => {
  const many = Array.from({ length: BOARD_CARDS + 3 }, (_, n) =>
    task({
      id: `t-p${n}`,
      stage: "plan",
      createdAt: `2026-03-01T00:00:${String(n).padStart(2, "0")}.000Z`,
    }),
  );
  show(
    "#/tasks?view=board",
    json(response({ tasks: [...response().tasks, ...many] })),
  );
  const board = await screen.findByRole("list", { name: "Tasks by stage" });
  const columns = within(board)
    .getAllByRole("listitem")
    .filter((item) => item.getAttribute("data-slot") === "board-column");
  expect(columns.map((c) => c.getAttribute("aria-label"))).toEqual([
    "plan: 44 tasks",
    "implement: 2 tasks",
    "report: 1 task",
    "not started: 1 task",
  ]);
  const more = within(columns[0]!).getByRole("link", {
    name: "4 more in the list",
  });
  expect(more.getAttribute("href")).toBe("#/tasks?stage=plan");
  expect(
    within(columns[1]!).getByText("running · no runtime process"),
  ).toBeTruthy();
  expect(within(columns[1]!).getByText(/rework 2/)).toBeTruthy();
  fireEvent.click(screen.getByRole("radio", { name: "List" }));
  expect(window.location.hash).toBe("#/tasks");
  expect(screen.getByRole("table", { name: "Tasks" })).toBeTruthy();
});

test("ids, stages and factory names from the data keep their case in every theme", async () => {
  show("#/tasks?view=board");
  const board = await screen.findByRole("list", { name: "Tasks by stage" });
  const verbatim = (text: string) =>
    within(board)
      .getAllByText(text)
      .every((element) => element.getAttribute("data-verbatim") === "true");
  expect(verbatim("plan")).toBe(true);
  expect(verbatim("t-3")).toBe(true);
  expect(verbatim("docs-site")).toBe(true);
  expect(
    within(board).getByText("not started").hasAttribute("data-verbatim"),
  ).toBe(false);
  fireEvent.click(screen.getByRole("radio", { name: "List" }));
  const table = screen.getByRole("table", { name: "Tasks" });
  for (const text of ["t-3", "plan", "docs-site"]) {
    expect(within(table).getByText(text).getAttribute("data-verbatim")).toBe(
      "true",
    );
  }
});

test("a long list draws a page of rows and the next page as its end comes into view", async () => {
  const callbacks: Array<
    (entries: Array<{ isIntersecting: boolean }>) => void
  > = [];
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      constructor(
        callback: (entries: Array<{ isIntersecting: boolean }>) => void,
      ) {
        callbacks.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
  const many = Array.from({ length: PAGE + 10 }, (_, n) =>
    task({ id: `t-${String(n).padStart(4, "0")}` }),
  );
  show("#/tasks", json(response({ tasks: many })));
  await screen.findByText(`${PAGE + 10} of ${PAGE + 10} tasks`);
  expect(bodyRows()).toHaveLength(PAGE);
  expect(
    screen.getByText(
      `Showing ${PAGE} of ${PAGE + 10}; more load as you scroll.`,
    ),
  ).toBeTruthy();
  act(() => callbacks.at(-1)?.([{ isIntersecting: false }]));
  expect(bodyRows()).toHaveLength(PAGE);
  act(() => callbacks.at(-1)?.([{ isIntersecting: true }]));
  expect(bodyRows()).toHaveLength(PAGE + 10);
  expect(screen.getByText(`${PAGE + 10} tasks`)).toBeTruthy();
});

test("a first load that fails says why", async () => {
  show("#/tasks", json({ error: "the store is locked" }, 500));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("The tasks could not be loaded");
  expect(alert.textContent).toContain("the store is locked");
});

test("a factory the address names that the list does not know stays chosen", async () => {
  show("#/tasks?factory=f-gone");
  await screen.findByText("0 of 5 tasks");
  expect(valueOf(screen.getByLabelText("Factory"))).toBe("f-gone");
  expect(screen.getByRole("option", { name: "f-gone" })).toBeTruthy();
});
