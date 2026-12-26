/** What the Tasks page says and does, in the frame over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { TasksResponse } from "../../../../src/ui/server/api-types.ts";
import { madeUpId } from "../../data/made-up.ts";
import { BOARD_STATES } from "../../plans/seed-board.ts";
import { DRAFT_STATES } from "../../plans/seed-drafts.ts";
import { PLAN_STATES } from "../../plans/seed.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { tasksPath } from "./reads.ts";
import { manyTasks, ONE_OF_EACH } from "./seed.ts";
import { BENCH } from "./tasks.bench.ts";

const FACTORY = madeUpId("storefront", 0);

beforeEach(() => {
  vi.useFakeTimers();
  // The test DOM lays nothing out: the page is given a height here, and each row its own.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(49);
  // It has no style sheet either. The list reads the height of a row it has not drawn from this
  // token: without it every row is no height at all, all of them are in view, and all are drawn.
  const { style } = document.documentElement;
  style.setProperty("--ofs-size-long-row", "48px");
  style.setProperty("--ofs-size-long-row-two", "58px");
});

/** The steps of a case that have not ended yet. */
const underWay = new Set<Promise<unknown>>();

/**
 * One step of a case, in React's `act`. React counts the steps under way in one place for the whole
 * file, so a step that ends after its case was given up (a case that ran out of time is still in
 * one) would end inside the next case, whose own steps then never draw. `afterEach` waits for it.
 */
function step<Result>(work: () => Promise<Result>): Promise<Result> {
  const done = Promise.resolve(act(work));
  const ended = () => void underWay.delete(done);
  underWay.add(done);
  done.then(ended, ended);
  return done;
}

afterEach(async () => {
  // A case that was given up goes on to its next step when one ends: until none is left.
  while (underWay.size > 0) await Promise.allSettled(underWay);
  cleanup();
  document.documentElement.removeAttribute("style");
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const pass = (ms = 1000) => step(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string, pages?: Parameters<typeof seededServer>[1]) {
  const server = seededServer(`tasks/${state}`, pages);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await step(() => import("./tasks.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
/** The link of a row, and not that of its pull request. */
const ROW = /^(?!Pull request )/;
const names = () =>
  within(screen.getByRole("list", { name: "Tasks" }))
    .getAllByRole("link", { name: ROW })
    .map(
      (row) => row.querySelector(".ofs-title-text")?.firstChild?.textContent,
    );
const tab = (name: string | RegExp) => screen.getByRole("tab", { name });
const filter = (name: RegExp) => screen.getByRole("button", { name });
const search = () =>
  screen.getByRole<HTMLInputElement>("searchbox", { name: "Search tasks" });

test.each([
  ["one-of-each", "checkout-limits"],
  ["no-task", "No tasks on this machine yet"],
  [
    "no-task-no-runner",
    "Runner not running · a task waits until it is started",
  ],
  ["failed", "Failed at Security check"],
  ["blocked", "Decision needed by the worker"],
  ["slowest", "Slowest"],
  ["guarantees", "Guarantee broke"],
  ["looks-finished", "Looks finished"],
  ["none-in-tab", "No task has failed."],
  ["no-match", "No task matches the search and the filters."],
  ["chosen", "Only the 2 tasks a link chose are listed."],
  ["runner-stopped", "Paused"],
  ["five-thousand", "task-5000"],
  ["long-names", "sent back 2,000×"],
  ["fields-absent", "Limit the items of one checkout"],
  ["complete", "By the factory2"],
  ["by-hand", "Finished by hand2"],
  ["board", "Waiting for a runner slot"],
  ["board-blocked", "Decision needed by the worker"],
  ["board-none", "Empty stages fold to a strip."],
  ["board-finished", "More in the list"],
  ["board-lost-stage", "Translate"],
  ["board-no-blueprint", "The blueprint cannot be read."],
  ["board-crowded", "Implement242"],
  ["board-long-names", "sent back 2,000×"],
  ["every-moment", "Weekly sales by mail"],
  ["loading", "Loading the tasks"],
  ["unavailable", "The control room's server does not answer"],
])("the state %s says %j, and React reports nothing", async (state, words) => {
  const reported = vi.spyOn(console, "error").mockReturnValue();
  await open(state);
  await pass(3000);
  expect(main().textContent).toContain(words);
  expect(reported.mock.calls).toEqual([]);
  reported.mockRestore();
});

test("no state of the workbench is missing from the test above", () => {
  const ofPlans = [PLAN_STATES, DRAFT_STATES, BOARD_STATES].flat();
  expect(BENCH.size).toBe(31 + ofPlans.length); // Three are in `states.test.tsx`.
});

test("the page is named Tasks, says whose tasks it lists, and has what a person can do beside its title", async () => {
  await open("one-of-each");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Tasks");
  expect(main().textContent).toContain(
    "Tasks executed on this machine by the local runner.Gate history",
  );
  // The history of the answered gates is a tab of the factory's Inbox.
  const history = screen.getByRole("link", { name: "Gate history" });
  expect(history.getAttribute("href")).toBe(`/${FACTORY}/inbox?tab=answered`);
  fireEvent.click(screen.getByRole("button", { name: "New task" }));
  await pass();
  expect(
    screen.getByRole("dialog", { name: "New task" }).textContent,
  ).toContain('ofs run "what to do" --factory storefront');
});

test("every task is listed newest first, each a link to its own address", async () => {
  await open("one-of-each");
  expect(names()).toEqual([
    "stock-alerts",
    "checkout-limits",
    "search-index",
    "gift-message",
    "price-rounding",
    "order-export",
    "address-book",
    "invoice-footer",
    "image-resize",
    "coupon-codes",
    "wishlist",
  ]);
  const row = screen.getByRole("link", { name: /checkout-limits/ });
  expect(row.getAttribute("href")).toBe(`/${FACTORY}/tasks/t-gate`);
  expect(row.textContent).toBe(
    "checkout-limits, Waiting on you X-checkout  Waiting on you: Gate open Scoping Person: sam ≥ $0.38 12m",
  );
  expect(within(row).getByText("≥ $0.38").title).toBe("");
  const resolved = screen.getByRole("link", { name: /coupon-codes/ });
  expect(resolved.textContent).toContain(
    "coupon-codes, Finished by hand  3× people stepped in Finished by hand ·4f1c2d9: Failed at Implement · Finished by release-desk",
  );
  expect(resolved.textContent).toMatch(/ Person: sam \$4\.12 3d$/);
  expect(resolved.getAttribute("aria-setsize")).toBeNull();
  expect(resolved.parentElement?.getAttribute("aria-setsize")).toBe("11");
});

test("the tabs are those of the design: each state with its count, and those not built are off", async () => {
  await open("one-of-each");
  const tabs = within(screen.getByRole("tablist", { name: "Tasks by state" }))
    .getAllByRole("tab")
    .map((one) => [
      one.textContent,
      one.getAttribute("aria-selected"),
      one.getAttribute("aria-disabled"),
    ]);
  expect(tabs).toEqual([
    ["All tasks", "true", null],
    ["Waiting on you1", "false", null],
    ["Running3", "false", null],
    ["Waiting1", "false", null],
    ["Queued1", "false", null],
    ["Held1", "false", null],
    ["Completed", "false", null],
    ["Failed1", "false", null],
    ["Blocked", "false", null],
    ["Cancelled", "false", null],
    ["Archived", "false", "true"],
    ["Background tasks", "false", "true"],
    ["Tests", "false", "true"],
  ]);
});

test("a tab shows the tasks of its state and is kept in the address; one that is off shows nothing", async () => {
  const { services } = await open("one-of-each");
  fireEvent.click(tab(/^Failed/));
  expect(names()).toEqual(["image-resize"]);
  expect(services.addresses.current()).toBe(`/${FACTORY}/tasks?status=failed`);
  expect(tab(/^Failed/).getAttribute("aria-selected")).toBe("true");
  fireEvent.click(tab("Archived"));
  expect(names()).toEqual(["image-resize"]);
  fireEvent.click(tab("All tasks"));
  expect(services.addresses.current()).toBe(`/${FACTORY}/tasks`);
  expect(names()).toHaveLength(11);
});

test("a task whose worker asked for a decision is under Blocked, and not among those that wait at another gate", async () => {
  await open("blocked");
  expect(tab(/^Blocked/).textContent).toBe("Blocked1");
  expect(tab(/^Blocked/).getAttribute("aria-selected")).toBe("true");
  expect(names()).toEqual(["nightly-index"]);
  expect(screen.getByRole("link", { name: /nightly-index/ }).textContent).toBe(
    "nightly-index, Blocked  Blocked: Decision needed by the worker Implement Automation: issues · #412 $0.71 26m",
  );
  expect(tab(/^Waiting on you/).textContent).toBe("Waiting on you1");
  fireEvent.click(tab(/^Waiting on you/));
  expect(names()).toEqual(["checkout-limits"]);
});

test("the board has the same blocked task: every card without the tab, that one alone with it", async () => {
  const { services } = await open("board-blocked");
  const cards = () =>
    [...main().querySelectorAll("a[href*='/tasks/']")].map((card) =>
      card.getAttribute("href"),
    );
  expect(cards()).toContain(`/${FACTORY}/tasks/t-blocked`);
  expect(cards().length).toBeGreaterThan(1);
  act(() =>
    services.addresses.go(`/${FACTORY}/tasks?status=blocked&view=board`),
  );
  await pass();
  expect(cards()).toEqual([`/${FACTORY}/tasks/t-blocked`]);
});

const parts = () => within(screen.getByRole("group", { name: "Finished by" }));

test("the tab Completed is parted by who finished the tasks, which the address keeps and another tab forgets", async () => {
  const { services } = await open("complete");
  expect(
    parts()
      .getAllByRole("button")
      .map((one) => one.textContent),
  ).toEqual(["All4", "By the factory2", "Finished by hand2"]);
  expect(names()).toHaveLength(4);
  fireEvent.click(parts().getByRole("button", { name: /^Finished by hand/ }));
  expect(names()).toEqual(["sales-tax", "coupon-codes"]);
  expect(services.addresses.current()).toBe(
    `/${FACTORY}/tasks?status=completed&by=hand`,
  );
  fireEvent.click(parts().getByRole("button", { name: /^By the factory/ }));
  expect(names()).toEqual(["invoice-footer", "empty-cart"]);
  fireEvent.click(tab(/^Failed/));
  expect(screen.queryByRole("group", { name: "Finished by" })).toBeNull();
  expect(services.addresses.current()).toBe(`/${FACTORY}/tasks?status=failed`);
  expect(names()).toContain("order-notes");
});

test("a part of the tab Completed with no task says whose there is none of", async () => {
  const { services } = await open("none-in-tab");
  act(() =>
    services.addresses.go(`/${FACTORY}/tasks?status=completed&by=hand`),
  );
  expect(main().textContent).toContain("No task was finished by hand.");
});

test("the arrow keys go from tab to tab and show each, and stop at one that is off without showing it", async () => {
  const { services } = await open("failed");
  tab(/^Failed/).focus();
  fireEvent.keyDown(tab(/^Failed/), { key: "ArrowRight" });
  expect(document.activeElement).toBe(tab("Blocked"));
  expect(main().textContent).toContain("No task is blocked.");
  fireEvent.keyDown(tab("Blocked"), { key: "ArrowRight" });
  expect(document.activeElement).toBe(tab("Cancelled"));
  expect(names()).toEqual(["wishlist"]);
  fireEvent.keyDown(tab("Cancelled"), { key: "ArrowRight" });
  expect(document.activeElement).toBe(tab("Archived"));
  expect(services.addresses.current()).toBe(
    `/${FACTORY}/tasks?status=cancelled`,
  );
  fireEvent.keyDown(tab("Archived"), { key: "ArrowLeft" });
  fireEvent.keyDown(tab("Cancelled"), { key: "Home" });
  expect(document.activeElement).toBe(tab("All tasks"));
  fireEvent.keyDown(tab("All tasks"), { key: "ArrowLeft" });
  expect(document.activeElement).toBe(tab("Tests"));
  fireEvent.keyDown(tab("Tests"), { key: "End" });
  fireEvent.keyDown(tab("Tests"), { key: "a" });
  expect(document.activeElement).toBe(tab("Tests"));
  expect(names()).toHaveLength(11);
});

test("the search narrows the list as it is typed, and leaves one way back", async () => {
  const { services } = await open("one-of-each");
  const go = vi.spyOn(services.addresses, "go");
  fireEvent.change(search(), { target: { value: "che" } });
  fireEvent.change(search(), { target: { value: "checkout" } });
  expect(names()).toEqual(["checkout-limits"]);
  expect(services.addresses.current()).toBe(`/${FACTORY}/tasks?q=checkout`);
  expect(go).not.toHaveBeenCalled();
  // The counts of the tabs say what the factory has, whatever is searched for.
  expect(tab(/^Running/).textContent).toBe("Running3");
  fireEvent.change(search(), { target: { value: "no-such-task" } });
  expect(main().textContent).toContain(
    "No task matches the search and the filters.",
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Clear the search and the filters" }),
  );
  expect(names()).toHaveLength(11);
  expect(search().value).toBe("");
});

async function choose(of: RegExp, choice: string) {
  fireEvent.click(filter(of));
  await pass();
  fireEvent.click(screen.getByRole("menuitemradio", { name: choice }));
  await pass();
}

test("the stage, the trigger and the order are chosen from menus and kept in the address", async () => {
  const { services } = await open("one-of-each");
  await choose(/^Stage/, "implement");
  expect(names()).toEqual(["search-index", "order-export", "coupon-codes"]);
  expect(filter(/^Stage/).textContent).toBe("Stageimplement");
  await choose(/^Trigger/, "issues");
  expect(names()).toEqual(["search-index", "order-export"]);
  await choose(/^Sort/, "Highest cost");
  expect(names()).toEqual(["order-export", "search-index"]);
  expect(services.addresses.current()).toBe(
    `/${FACTORY}/tasks?stage=implement&trigger=by%3Aissues&sort=cost`,
  );
  await choose(/^Trigger/, "Person");
  expect(names()).toEqual(["coupon-codes"]);
  await choose(/^Stage/, "All");
  await choose(/^Trigger/, "All");
  expect(names()).toHaveLength(11);
});

test("what the design has and the control room cannot do yet is drawn, and off", async () => {
  await open("one-of-each");
  expect(filter(/^Worker/).getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(filter(/^Worker/));
  await pass();
  expect(screen.queryByRole("menu")).toBeNull();
  expect(names()).toHaveLength(11);
});

test("a stage or a trigger of a link that the list does not have is still shown as chosen", async () => {
  const pages = {
    tasks: new Map([
      [
        "linked",
        {
          name: "Linked",
          at: "tasks?stage=gone&trigger=by%3Anightly",
          answers: ONE_OF_EACH,
        },
      ],
    ]),
  };
  await open("linked", pages);
  expect(filter(/^Stage/).textContent).toBe("Stagegone");
  expect(filter(/^Trigger/).textContent).toBe("Triggernightly");
});

test("the tasks a link chose are listed alone, with the way to all of them", async () => {
  const { services } = await open("chosen");
  expect(names()).toEqual(["image-resize", "coupon-codes"]);
  fireEvent.click(screen.getByRole("button", { name: "Show all tasks" }));
  expect(names()).toHaveLength(11);
  expect(services.addresses.current()).toBe(`/${FACTORY}/tasks`);
});

test("one chosen task is said as one", async () => {
  const pages = {
    tasks: new Map([
      ["one", { name: "One", at: "tasks?ids=t-gate", answers: ONE_OF_EACH }],
    ]),
  };
  await open("one", pages);
  expect(main().textContent).toContain("Only the task a link chose is listed.");
});

test("a factory with no task has the first-use picture, the command to start one, and nothing beside the title", async () => {
  await open("no-task");
  expect(screen.queryByRole("button", { name: "New task" })).toBeNull();
  expect(screen.queryByRole("link", { name: "Gate history" })).toBeNull();
  expect(screen.queryByRole("searchbox")).toBeNull();
  expect(tab("All tasks").getAttribute("aria-selected")).toBe("true");
  expect(main().textContent).toContain("Runner online · ready to pick up work");
  const tour = screen.getByRole("button", { name: "Take the blueprint tour" });
  expect(tour.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Start a task" }));
  await pass();
  expect(screen.getByRole("dialog").textContent).toContain(
    'ofs run "what to do" --factory storefront',
  );
});

test("only the rows near what is seen are in the document, of five thousand, and no other was ever drawn", async () => {
  const made = vi.spyOn(document, "createElement");
  await open("five-thousand");
  const list = screen.getByRole("list", { name: "Tasks" });
  const drawn = within(list).getAllByRole("listitem");
  expect(drawn.length).toBeGreaterThan(10);
  expect(drawn.length).toBeLessThan(60);
  // Not all of them first and most taken away again: that is the page standing still for a moment.
  const everDrawn = made.mock.calls.filter(([name]) => name === "li");
  expect(everDrawn.length).toBeLessThan(60);
  expect(drawn[0]?.getAttribute("aria-setsize")).toBe("5000");
  expect(tab(/^Failed/).textContent).toBe("Failed714");
  fireEvent.change(search(), { target: { value: "task-4999" } });
  expect(names()).toEqual(["task-4999"]);
});

/** A server whose answer the test changes, and which then tells of it. */
function changing(first: TasksResponse) {
  const answers = new Map<string, object>([[tasksPath(FACTORY), first]]);
  const pages = { tasks: new Map([["live", { name: "Live", answers }]]) };
  return {
    pages,
    answer: (next: TasksResponse) => void answers.set(tasksPath(FACTORY), next),
  };
}

const answerOf = (count: number): TasksResponse => ({
  now: "2026-01-15T10:42:00.000Z",
  // The newest of five, so that a task keeps its id when another comes.
  tasks: manyTasks(5).slice(5 - count),
  factories: [{ id: FACTORY, name: "storefront" }],
  stages: ["implement"],
  runtimeAlive: true,
  definitions: { rework: "How often a task was sent back." },
});

test("a task that comes while nobody is at the list is listed at once", async () => {
  const { pages, answer } = changing(answerOf(3));
  const server = await open("live", pages);
  expect(names()).toEqual(["task-3", "task-2", "task-1"]);
  answer(answerOf(4));
  server.openGates(1);
  await pass();
  expect(names()).toEqual(["task-4", "task-3", "task-2", "task-1"]);
});

test("while the pointer is at the list no row comes or goes; the bar says how many wait, and they come when it leaves", async () => {
  const { pages, answer } = changing(answerOf(3));
  const server = await open("live", pages);
  const held = screen.getByRole("list", { name: "Tasks" }).parentElement;
  if (held === null) throw new Error("the list has no parent");
  fireEvent.pointerEnter(held);
  answer(answerOf(5));
  server.openGates(1);
  await pass();
  expect(names()).toEqual(["task-3", "task-2", "task-1"]);
  expect(main().textContent).toContain(
    "2 changes are shown when you move away",
  );
  // What the reader asks for is never held back.
  fireEvent.change(search(), { target: { value: "task-5" } });
  expect(names()).toEqual(["task-5"]);
  fireEvent.change(search(), { target: { value: "" } });
  fireEvent.pointerLeave(held);
  expect(names()).toHaveLength(5);
  expect(main().textContent).not.toContain("shown when you move away");
});

test("one change that waits is said as one", async () => {
  const { pages, answer } = changing(answerOf(3));
  const server = await open("live", pages);
  const held = screen.getByRole("list", { name: "Tasks" }).parentElement;
  if (held === null) throw new Error("the list has no parent");
  fireEvent.pointerEnter(held);
  answer(answerOf(4));
  server.openGates(1);
  await pass();
  expect(main().textContent).toContain("1 change is shown when you move away");
});

test("an answer of another form is said as that, with what to do", async () => {
  const answers = new Map<string, object>([[tasksPath(FACTORY), { tasks: 1 }]]);
  const pages = { tasks: new Map([["bad", { name: "Bad", answers }]]) };
  const reported = vi.spyOn(console, "error").mockReturnValue();
  await open("bad", pages);
  await pass(60_000);
  expect(main().textContent).toContain(
    "The server's answer about the tasks cannot be read.",
  );
  reported.mockRestore();
});
