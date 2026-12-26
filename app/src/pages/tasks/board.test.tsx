/** What the board of the Tasks page says and does, over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { TaskRowView } from "../../../../src/ui/server/api-types.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { tasksPath } from "./reads.ts";
import { answerOf, EACH, FACTORY, RUNNER_STOPPED } from "./seed.ts";
import { STANDING } from "./seed-board.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

type Server = NonNullable<ReturnType<typeof seededServer>>;

async function draw(server: Server) {
  render(<Shell services={server.services} />);
  await act(() => import("./tasks.tsx"));
  await pass();
}

async function open(
  at: string,
  kept: [string, string][] = [],
  answers: ReadonlyMap<string, object> = STANDING,
) {
  const state = { name: "Made up", at, answers, kept: new Map(kept) };
  const server = seededServer("tasks/x", {
    tasks: new Map([["x", state]]),
  });
  if (server === undefined) throw new Error("no such state");
  await draw(server);
  return server;
}

const pressed = (name: string) =>
  screen.getByRole("button", { name }).getAttribute("aria-pressed");
const press = async (name: string) => {
  fireEvent.click(screen.getByRole("button", { name }));
  await pass();
};
const board = () => screen.queryByRole("region", { name: "Tasks by stage" });
const column = (name: string) =>
  within(board() ?? document.body)
    .getAllByRole("link", { name: /^(?!Pull request )/ })
    .filter((card) => card.closest(`[role=group][aria-label="${name}"]`))
    .map(
      (card) => card.querySelector(".ofs-title-text")?.firstChild?.textContent,
    );
const finished = () =>
  screen.getByRole("switch", { name: "Show finished tasks" });
/** What a browser that blocks storage does. */
const openStorage = () => {
  throw new Error("blocked");
};
const BOARD: [string, string] = ["ofs-app-tasks-view", "board"];

test("the board is chosen in the bar, and holds when the page is opened again", async () => {
  const server = await open("tasks");
  expect(board()).toBeNull();
  expect(screen.queryByRole("switch")).toBeNull();
  await press("Board");
  expect(pressed("Board")).toBe("true");
  expect(column("Implement")).toEqual(["search-index", "order-export"]);
  expect(server.services.addresses.current()).toBe(`/${FACTORY.id}/tasks`);
  cleanup();
  await draw(server);
  expect(board()).not.toBeNull();
  await press("List");
  expect(board()).toBeNull();
  expect(screen.getByRole("list", { name: "Tasks" })).toBeDefined();
});

test("the view of an address holds through a tab and a filter, and changes nothing that is remembered", async () => {
  const { services } = await open("tasks?view=list", [BOARD]);
  expect(board()).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: /^Running/ }));
  await pass();
  expect(services.addresses.current()).toBe(
    `/${FACTORY.id}/tasks?status=running&view=list`,
  );
  expect(board()).toBeNull();
  expect(services.openStorage().getItem("ofs-app-tasks-view")).toBe("board");
  // Chosen here, it is remembered, and the address asks for none.
  await press("Board");
  expect(board()).not.toBeNull();
  expect(services.addresses.current()).toBe(
    `/${FACTORY.id}/tasks?status=running`,
  );
});

test("where the browser remembers nothing the address holds the choice", async () => {
  const server = seededServer("tasks/board");
  if (server === undefined) throw new Error("no such state");
  const { addresses } = server.services;
  await draw({ ...server, services: { ...server.services, openStorage } });
  await press("List");
  expect(addresses.current()).toBe(`/${FACTORY.id}/tasks?view=list`);
  await press("Board");
  expect(addresses.current()).toBe(`/${FACTORY.id}/tasks?view=board`);
  expect(board()).not.toBeNull();
});

test("a card leads to its task and says what its row says; an empty stage is a strip with its name", async () => {
  await open("tasks", [BOARD]);
  const card = screen.getByRole("link", { name: /^checkout-limits/ });
  expect(card.getAttribute("href")).toBe(`/${FACTORY.id}/tasks/t-gate`);
  expect(card.textContent).toMatch(
    /^checkout-limits X-checkout Waiting on you: .* Person: sam {2}12m$/,
  );
  expect(card.dataset["mark"]).toBe("waiting");
  expect(
    screen.getByRole("link", { name: /^order-export/ }).textContent,
  ).toContain("sent back 1×");
  expect(
    screen.getByRole("group", { name: "Review, no tasks" }).textContent,
  ).toBe("0Review");
  expect(board()?.tabIndex).toBe(0);
});

test("the finished tasks are switched on, which is remembered, and a finished tab has them anyway", async () => {
  const { services } = await open("tasks", [BOARD]);
  expect(screen.queryByText("Finished")).toBeNull();
  fireEvent.click(finished());
  await pass();
  expect(column("Finished")).toHaveLength(4);
  expect(services.openStorage().getItem("ofs-app-tasks-finished")).toBe("true");
  fireEvent.click(finished());
  await pass();
  expect(screen.queryByText("Finished")).toBeNull();
  fireEvent.click(screen.getByRole("tab", { name: /^Failed/ }));
  await pass();
  expect(column("Finished")).toEqual(["image-resize"]);
  expect(column("Implement")).toEqual([]);
});

test("the search narrows the cards, and says when only a finished task can match", async () => {
  await open("tasks", [BOARD]);
  const search = screen.getByRole("searchbox", { name: "Search tasks" });
  fireEvent.change(search, { target: { value: "order" } });
  await pass();
  expect(column("Implement")).toEqual(["order-export"]);
  fireEvent.change(search, { target: { value: "wishlist" } });
  await pass();
  expect(screen.getByRole("main").textContent).toContain(
    "No unfinished task matches the search and the filters.",
  );
  fireEvent.click(finished());
  await pass();
  expect(column("Finished")).toEqual(["wishlist"]);
});

test("while the pointer is at the board a card says what is new where it stood, and moves when it leaves", async () => {
  const run = EACH.find(({ id }) => id === "t-run");
  if (run === undefined) throw new Error("the seed has it");
  const answers = new Map(STANDING);
  const answer = (one: TaskRowView) =>
    answers.set(tasksPath(FACTORY.id), answerOf([one]));
  answer(run);
  const server = await open("tasks", [BOARD], answers);
  const held = board()?.parentElement;
  if (!held) throw new Error("the board is drawn");
  fireEvent.pointerEnter(held);
  answer({ ...run, stage: "review", rework: 3 });
  server.openGates(1);
  await pass();
  expect(column("Implement")).toEqual(["search-index"]);
  expect(board()?.textContent).toContain("sent back 3×");
  expect(screen.getByRole("main").textContent).toContain(
    "1 change is shown when you move away",
  );
  fireEvent.pointerLeave(held);
  await pass();
  expect(column("Implement")).toEqual([]);
  expect(column("Review")).toEqual(["search-index"]);
});

test("a task whose runner is stopped is paused on its card too, and none says that it runs", async () => {
  await open("tasks", [BOARD], RUNNER_STOPPED);
  const card = screen.getByRole("link", { name: /^search-index/ });
  expect(card.dataset["mark"]).toBe("paused");
  expect(card.textContent).toContain("Paused");
  expect(board()?.textContent).not.toMatch(/Running|No runner/);
});
