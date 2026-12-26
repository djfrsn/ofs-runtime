// @module-tag ordinary
/** The queue on the tab Plans and what changes it, over the made-up server. */
import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { FACTORY, open, pass, stateOf } from "./plans.testing.tsx";
import { Queue, type QueueData, queuePath } from "./queue-reads.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** The queue on a server where it can change meanwhile. */
async function board(id = "queue-board") {
  const state = stateOf(id);
  const answers = new Map(state.answers);
  const opened = await open("tasks", { ...state, answers });
  const path = queuePath(FACTORY);
  return {
    ...opened,
    /** Each act without what all of them have. */
    acts: () =>
      opened.sent.map(([where, body]) => {
        const { factory, from, act, ...rest } = Object(body);
        expect([factory, from, act]).toEqual([FACTORY, 41, undefined]);
        return [where.replace("/api/act/queue/", ""), rest];
      }),
    change: (to: (queue: QueueData) => Partial<QueueData>) => {
      const queue = Queue.parse(answers.get(path));
      answers.set(path, { ...queue, ...to(queue) });
    },
  };
}
const queue = () => within(screen.getByRole("region", { name: "Queue" }));
const button = (name: string | RegExp) => queue().getByRole("button", { name });
const press = async (name: string | RegExp) => {
  fireEvent.click(button(name));
  await pass();
};
const choices = () =>
  screen.getAllByRole("menuitem").map(({ textContent }) => textContent);
const choose = async (name: string | RegExp) => {
  fireEvent.click(screen.getByRole("menuitem", { name }));
  await pass();
};
const said = () =>
  screen.getAllByRole("dialog").map(({ textContent }) => textContent);
const lanes = () =>
  queue()
    .getAllByRole("button", { name: / menu$/ })
    .map((one) => one.getAttribute("aria-label")?.replace(" menu", ""));
const row = (key: string) => {
  const found = screen
    .getByRole("region", { name: "Queue" })
    .querySelector<HTMLElement>(`[data-key="${key}"]`);
  if (found === null) throw new Error(`no row ${key}`);
  return found;
};
const inWindow = () => within(screen.getByRole("dialog"));
const asked = () => within(screen.getByRole("dialog", { name: /^Delete/ }));
const type = async (name: string, key: "Enter" | "Escape") => {
  const field = queue().getByRole("textbox", { name: "Lane name" });
  fireEvent.change(field, { target: { value: name } });
  fireEvent.keyDown(field, { key });
  await pass();
};

test("AC1, AC5: the menu of a task has the places the runtime names with how many come along, and says and undoes the move", async () => {
  const { acts } = await board();
  await press("Move Keep a search for later");
  expect(choices()).toEqual([
    "Move to top+2",
    "Move up+2",
    "Move to end",
    "Move to Small fixes+2",
    "Move to Help+2",
    "Move to Backlog",
    "Pause",
  ]);
  await choose(/Move to Small fixes/);
  expect(acts()).toEqual([
    [
      "move",
      { keys: ["Q-keep-search"], to: { lane: "Small fixes", front: true } },
    ],
  ]);
  expect(said()[0]).toContain("Moved ");
  fireEvent.click(screen.getByRole("button", { name: "Undo" }));
  await pass();
  expect(acts()[1]?.[0]).toBe("undo");
});

test("AC1: Alt and an arrow move a task or a whole feature a step", async () => {
  const { acts } = await board();
  fireEvent.keyDown(button("Move Say which size fits"), {
    key: "ArrowDown",
    altKey: true,
  });
  await pass();
  fireEvent.keyDown(button("Move Search"), { key: "ArrowUp", altKey: true });
  await pass();
  expect(acts()).toEqual([
    ["move", { keys: ["Q-size"], to: "down" }],
    ["move", { keys: ["Q-find", "Q-sort", "Q-keep-search"], to: "up" }],
  ]);
});

test("AC5: out of the Backlog a task or a feature has the lanes to go to, at their end", async () => {
  const { acts } = await board();
  await press("Move Show when a shop is open to a lane");
  expect(choices()).toEqual([
    "Move to Main+1",
    "Move to Small fixes+1",
    "Move to Help+1",
  ]);
  await choose(/Move to Help/);
  expect(acts()).toEqual([
    ["move", { keys: ["Q-hours"], to: { lane: "Help", front: false } }],
  ]);
});

test("AC7: what has begun has no handle and no menu, and opens its task", async () => {
  await board();
  const now = queue().getByRole("list", { name: "Main, now" });
  expect(within(now).queryAllByRole("button")).toEqual([]);
  expect(now.querySelectorAll("[data-lift], [data-grip]").length).toBe(0);
  const [first] = within(now).getAllByRole("link");
  expect(first?.textContent).toBe("Pay with a saved card");
  expect(first?.getAttribute("href")).toContain("t-pay");
  // Of many the first are shown, and the rest at a press.
  expect(within(now).getAllByRole("listitem")).toHaveLength(4);
  await press("2 more running");
  expect(within(now).getAllByRole("listitem")).toHaveLength(6);
});

test("AC3: a lane is added, renamed and moved, and the page shows each at once", async () => {
  const { acts, change } = await board();
  const [main, fixes, help] = Queue.parse(
    stateOf("queue-board").answers?.get(queuePath(FACTORY)),
  ).lanes;
  if (!main || !fixes || !help) throw new Error("no lanes");
  const shops = { name: "Shops", paused: false, tasks: [], next: null };

  await press("New lane");
  await type("Nothing of it", "Escape");
  expect(acts()).toEqual([]);
  await press("New lane");
  change(() => ({ lanes: [main, fixes, help, shops] }));
  await type("  Shops ", "Enter");
  expect(lanes()).toEqual(["Main", "Small fixes", "Help", "Shops"]);
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Shops menu");

  await press("Help menu");
  expect(choices()).toEqual([
    "Pause lane",
    "Rename",
    "Move left",
    "Move right",
    "Delete lane",
  ]);
  await choose("Rename");
  const pages = { ...help, name: "Pages" };
  change(() => ({ lanes: [main, fixes, pages, shops] }));
  await type("Pages", "Enter");
  expect(lanes()).toEqual(["Main", "Small fixes", "Pages", "Shops"]);

  await press("Pages menu");
  change(() => ({ lanes: [main, pages, fixes, shops] }));
  await choose("Move left");
  expect(lanes()).toEqual(["Main", "Pages", "Small fixes", "Shops"]);
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Pages menu");
  expect(acts()).toEqual([
    ["add-lane", { name: "Shops" }],
    ["rename-lane", { lane: "Help", name: "Pages" }],
    ["order-lanes", { lanes: ["Main", "Pages", "Small fixes", "Shops"] }],
  ]);
});

test("AC3: before a lane is deleted the page says where its tasks go; Cancel leaves it", async () => {
  const { acts } = await board();
  await press("Small fixes menu");
  await choose("Delete lane");
  expect(
    asked()
      .getAllByRole("listitem")
      .map(({ textContent }) => textContent),
  ).toEqual([
    "4 waiting tasksBacklog",
    "1 task that needs themBacklog",
    "1 runningMain",
  ]);
  fireEvent.click(asked().getByRole("button", { name: "Cancel" }));
  await pass();
  expect(acts()).toEqual([]);
  await press("Small fixes menu");
  await choose("Delete lane");
  fireEvent.click(asked().getByRole("button", { name: "Delete lane" }));
  await pass();
  expect(acts()).toEqual([["delete-lane", { lane: "Small fixes" }]]);
  expect(said().join(" ")).toContain("Deleted Small fixes");
});

test("AC3: a lane with nothing in it is deleted without a question", async () => {
  const { acts } = await board("queue-many-lanes");
  await press("Mail menu");
  await choose("Delete lane");
  expect(acts()).toEqual([["delete-lane", { lane: "Mail" }]]);
});

test("AC4: without lanes the queue is one list that can be ordered, and a new lane can be added", async () => {
  const { acts } = await board("queue-pool");
  expect(queue().queryAllByRole("button", { name: / menu$/ })).toEqual([]);
  expect(
    within(row("Q-again")).getByRole("button", { name: /^Move/ }),
  ).toBeDefined();
  fireEvent.keyDown(button("Move Say which size fits"), {
    key: "ArrowUp",
    altKey: true,
  });
  await pass();
  await press("New lane");
  await type("Work", "Enter");
  expect(acts()).toEqual([
    ["move", { keys: ["Q-size"], to: "up" }],
    ["add-lane", { name: "Work" }],
  ]);
});

test("AC6: the queue, a lane and a task each show their pause with a way to resume it alone", async () => {
  const { acts, change } = await board("queue-paused");
  expect(button("Resume queue")).toBeDefined();
  expect(button("Resume Main")).toBeDefined();
  expect(button("Resume Count what is in the basket")).toBeDefined();
  expect(row("Q-again").dataset["held"]).toBe("true");
  expect(row("Q-empty").dataset["held"]).toBe("true");

  change(() => ({ paused: false }));
  await press("Resume queue");
  expect(button("Pause queue")).toBeDefined();
  expect(button("Resume Main")).toBeDefined();
  expect(button("Resume Count what is in the basket")).toBeDefined();
  expect(row("Q-again").dataset["held"]).toBe("true");
  expect(row("Q-empty").dataset["held"]).toBeUndefined();

  await press("Resume Main");
  await press("Resume Count what is in the basket");
  await press("Pause queue");
  expect(acts()).toEqual([
    ["resume", {}],
    ["resume", { what: { lane: "Main" } }],
    ["resume", { what: { task: "Q-count" } }],
    ["pause", {}],
  ]);
});

test("a queue that stopped by itself says so and names the tasks; a failed one that is paused shows it and is resumed", async () => {
  const { acts } = await board("queue-stopped");
  const why = queue().getByText(/^Stopped by itself/);
  expect(why.textContent).toBe(
    "Stopped by itself: Pay with a saved card and Show the tax of each line failed or could not go on",
  );
  expect(
    within(why)
      .getAllByRole("link")
      .map((one) => one.getAttribute("href")),
  ).toEqual([
    expect.stringContaining("t-pay"),
    expect.stringContaining("t-tax"),
  ]);
  expect(row("Q-pay").dataset["mark"]).toBe("person");
  await press("2 more running");
  expect(row("Q-tax").dataset["mark"]).toBe("paused");
  expect(row("Q-tax").textContent).toContain("Failed");
  await press("Resume Show the tax of each line");
  expect(acts()).toEqual([["resume", { what: { task: "Q-tax" } }]]);
});

test("AC6: a lane and a task are paused from their menus", async () => {
  const { acts } = await board();
  await press("Main menu");
  await choose("Pause lane");
  await press("Move Keep a search for later");
  await choose("Pause");
  expect(acts()).toEqual([
    ["pause", { what: { lane: "Main" } }],
    ["pause", { what: { task: "Q-keep-search" } }],
  ]);
});

test("what a task needs and what waits for it is said at the task the keyboard or the mouse is at", async () => {
  await board();
  fireEvent.pointerOver(row("Q-sort"), { pointerType: "mouse" });
  expect(row("Q-find").textContent).toContain("Needed first");
  expect(row("Q-keep-search").textContent).toContain("Waits for this");
  expect(row("Q-empty").dataset["lit"]).toBeUndefined();
  // The name of what it waits for leads there, and stays lit until something else is pressed.
  const after = within(row("Q-undo")).getByRole("button", {
    name: /Mend the words of the footer/,
  });
  fireEvent.click(after);
  await pass();
  expect(row("Q-typo").dataset["lit"]).toBe("same");
  const pinned = () => row("Q-typo").closest("[data-pinned]");
  expect(pinned()).not.toBeNull();
  fireEvent.keyDown(document.body, { key: "Escape" });
  await pass();
  expect(pinned()).toBeNull();
});

test("who may not change the queue reads it, and has nothing to move", async () => {
  await board("queue-read-only");
  expect(queue().queryAllByRole("button", { name: /^Move|menu$/ })).toEqual([]);
  expect(button("Pause queue").getAttribute("aria-disabled")).toBe("true");
  expect(button("New lane").getAttribute("aria-disabled")).toBe("true");
});

test("no text of a task is written here", async () => {
  await board();
  expect(queue().queryAllByRole("textbox")).toEqual([]);
});

test("the browser begins no drag of its own while a row is pressed, as it would on selected text", async () => {
  await board();
  const pressed = row("Q-sort");
  fireEvent.pointerDown(pressed, { pointerType: "mouse", button: 0 });
  // `false`: it was prevented.
  expect(fireEvent.dragStart(pressed)).toBe(false);
  fireEvent.pointerUp(window);
  expect(fireEvent.dragStart(pressed)).toBe(true);
});

test("AC1, AC2: a row and the window say what to check again and why", async () => {
  await board("queue-check-again");
  const words = row("Q-again").textContent;
  expect(words).toContain("Check again");
  expect(words).toContain("Q-card, which it comes after, landed in 3f9c1ab20");
  expect(words).toContain("src/orders/again.ts changed in 3f9c1ab20");
  expect(words).toContain("1 more");
  expect(row("Q-find").textContent).not.toContain("Check again");
  await press("Order the same again");
  const reasons = within(screen.getByRole("dialog"))
    .getAllByRole("listitem")
    .map(({ textContent }) => textContent);
  expect(reasons).toContain(
    "src/basket/lines.ts changed in 81d02c7ee (Show the tax of each line)",
  );
});

test("AC4: what does not start as its ticket has landed is not called ready", async () => {
  await board("queue-check-again");
  const marked = (key: string, says: string) =>
    within(row(key)).queryAllByTitle(says).length;
  const held = "Not started: its ticket is already on the branch it lands on";
  expect(marked("Q-empty", held)).toBe(1);
  expect(marked("Q-empty", "Ready")).toBe(0);
  expect(marked("Q-icons", "Ready")).toBe(1);
});

test("a marked task that the Backlog or a pause keeps from starting is not said to be held by its mark", async () => {
  const { change } = await board("queue-check-again");
  change(({ tasks }) => ({
    paused: true,
    tasks: tasks.map((task) => ({ ...task, canStart: false })),
  }));
  await pass(60_000);
  for (const key of ["Q-store", "Q-icons"]) {
    expect(row(key).textContent).toContain("Check again");
    expect(within(row(key)).queryByTitle(/^Not started/)).toBeNull();
  }
});

test("AC5: Looked at says so to the queue, and the mark goes with its answer", async () => {
  const { acts, change } = await board("queue-check-again");
  await press("Draw the icons sharper");
  change(({ tasks }) => ({
    tasks: tasks.map((task) => ({ ...task, checkAgain: [] })),
  }));
  fireEvent.click(inWindow().getByRole("button", { name: "Looked at" }));
  await pass();
  expect(acts()).toEqual([["looked-at", { key: "Q-icons" }]]);
  expect(inWindow().queryByText("Check again")).toBeNull();
});
