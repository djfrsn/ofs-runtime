// @module-tag ordinary
/** The branch of a task that is written: chosen, landed in another, left to an agent, deleted, by the keyboard. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`new-task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  await act(() => import("./new-task.tsx"));
  await pass();
  return server;
}

const main = () => within(screen.getByRole("main"));
const picker = () => main().getByRole("button", { name: /^Branch: / });
const start = () => main().getByRole("button", { name: "Start task" });
const menu = () => within(screen.getByRole("dialog", { name: "Branch" }));
const search = () =>
  menu().getByRole<HTMLInputElement>("textbox", { name: "Search branches" });
/** The branches that are drawn, by what their rows say. */
const rows = () =>
  [...document.querySelectorAll(".ofs-branch-list button")].map(
    (row) => row.textContent,
  );

async function press(control: HTMLElement) {
  fireEvent.click(control);
  await pass();
}
/** A key where the focus is. */
async function key(name: string) {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: name });
  await pass();
}
const seek = (text: string) =>
  fireEvent.change(search(), { target: { value: text } });
const choose = (name: string | RegExp) =>
  press(menu().getByRole("button", { name }));
const request = () =>
  fireEvent.change(main().getByLabelText("Request"), {
    target: { value: "Add a gift message" },
  });
const SENT = { factory: "storefront-00000001", request: "Add a gift message" };
const sentBy = async (server: Awaited<ReturnType<typeof open>>) => {
  await press(start());
  return server.sent.map(([, body]) => body);
};

test("AC1: the button has the default at once; one that is searched for and picked is sent with the start", async () => {
  const server = await open("starts");
  expect(picker().textContent).toBe("Branch: main");
  request();
  await press(picker());
  expect(rows()[0]).toBe("maindefault");
  seek("2.1");
  expect(rows()).toEqual(["release/2.1", "release/2.1-hotfix"]);
  await press(menu().getByTitle("release/2.1"));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(picker().textContent).toBe("Branch: release/2.1");
  expect(await sentBy(server)).toEqual([{ ...SENT, branch: "release/2.1" }]);
});

test("a start with nothing chosen names no branch, nor does one that went back to the default", async () => {
  const server = await open("starts");
  request();
  await press(picker());
  await choose("nightly");
  await press(picker());
  await choose(/^main/);
  expect(await sentBy(server)).toEqual([SENT]);
});

test("AC2: another branch to land in is on the button and in the start, until the branch is changed", async () => {
  const server = await open("starts");
  request();
  await press(picker());
  await choose("release/2.1");
  await press(picker());
  await choose(/^Lands in/);
  // The row that was pressed is gone, and the focus is in the search that came.
  expect(document.activeElement).toBe(search());
  await choose(/^main/);
  expect(picker().textContent).toBe("Branch: release/2.1 → main");
  await press(picker());
  await choose("nightly");
  expect(picker().textContent).toBe("Branch: nightly");
  await press(picker());
  await choose(/^Lands in/);
  await choose("release/2.0");
  expect(await sentBy(server)).toEqual([
    { ...SENT, branch: "nightly", landsIn: "release/2.0" },
  ]);
});

test("the default can land in another, and the branch itself is no other", async () => {
  const server = await open("starts");
  request();
  await press(picker());
  await choose(/^Lands in/);
  await choose("nightly");
  expect(picker().textContent).toBe("Branch: main → nightly");
  await press(picker());
  await choose(/^Lands in/);
  await choose(/^main/);
  expect(picker().textContent).toBe("Branch: main");
  await press(picker());
  await choose(/^Lands in/);
  await choose("nightly");
  expect(await sentBy(server)).toEqual([{ ...SENT, landsIn: "nightly" }]);
});

test("AC3: the agent's choice is on the button and in the start, and has nothing to land in", async () => {
  const server = await open("starts");
  request();
  await press(picker());
  await choose("Agent's choice");
  expect(picker().textContent).toBe("Branch: Agent's choice");
  await press(picker());
  expect(menu().queryByRole("button", { name: /^Lands in/ })).toBeNull();
  await key("Escape");
  expect(await sentBy(server)).toEqual([{ ...SENT, branch: "auto" }]);
});

test("AC4: a branch that was deleted is said, and nothing starts until another is chosen", async () => {
  await open("starts");
  request();
  await press(picker());
  await choose("release/2.1");
  cleanup();
  // The draft kept the branch, which the remote no longer has.
  const server = await open("branch-deleted");
  expect(picker().textContent).toBe("Branch: release/2.1");
  expect(main().getByRole("alert").textContent).toBe(
    "release/2.1 no longer exists",
  );
  expect(start().getAttribute("aria-disabled")).toBe("true");
  expect(await sentBy(server)).toEqual([]);
  await press(picker());
  await choose("release/2.0");
  expect(main().queryByRole("alert")).toBeNull();
  expect(await sentBy(server)).toEqual([{ ...SENT, branch: "release/2.0" }]);
});

test("AC4: a deleted branch to land in is said too", async () => {
  await open("starts");
  request();
  await press(picker());
  await choose(/^Lands in/);
  await choose("release/2.1");
  cleanup();
  await open("branch-deleted");
  expect(main().getByRole("alert").textContent).toBe(
    "release/2.1 no longer exists",
  );
  expect(start().getAttribute("aria-disabled")).toBe("true");
});

test("AC5: while the branches load the button has the default, and the page can be used", async () => {
  const server = await open("branches-loading");
  expect(picker().textContent).toBe("Branch: main");
  request();
  await press(picker());
  expect(
    menu().getByRole("status", { name: "Loading branches" }),
  ).toBeDefined();
  expect(rows()).toEqual([]);
  await choose("Agent's choice");
  expect(picker().textContent).toBe("Branch: Agent's choice");
  await press(picker());
  await key("Escape");
  expect(await sentBy(server)).toEqual([{ ...SENT, branch: "auto" }]);
});

test("where only the branch to land in was deleted, another to land in is chosen in the same menu", async () => {
  await open("starts");
  request();
  await press(picker());
  await choose("nightly");
  await press(picker());
  await choose(/^Lands in/);
  await choose("release/2.1");
  cleanup();
  const server = await open("branch-deleted");
  expect(start().getAttribute("aria-disabled")).toBe("true");
  await press(picker());
  await choose(/^Lands in/);
  await choose("release/2.0");
  expect(main().queryByRole("alert")).toBeNull();
  expect(await sentBy(server)).toEqual([
    { ...SENT, branch: "nightly", landsIn: "release/2.0" },
  ]);
});

test("a kept branch holds the start until the repositories are known, and is not left out", async () => {
  await open("starts");
  request();
  await press(picker());
  await choose("release/2.1");
  cleanup();
  const server = await open("repositories-loading");
  expect(start().getAttribute("aria-disabled")).toBe("true");
  expect(await sentBy(server)).toEqual([]);
});

test("a start without a chosen branch does not wait for the repositories", async () => {
  const server = await open("repositories-loading");
  request();
  expect(await sentBy(server)).toEqual([SENT]);
});

test("branches that could not be read are said in the menu, and a remote that did not answer calls none deleted", async () => {
  await open("branches-unavailable");
  await press(picker());
  // It is asked once more before the menu says so.
  await pass(10_000);
  expect(menu().getByText("Branches not available")).toBeDefined();
  await key("Escape");
  // The page starts tasks all the same.
  request();
  expect(start().getAttribute("aria-disabled")).toBeNull();
  cleanup();
  await open("starts");
  await press(picker());
  await choose("release/2.1");
  cleanup();
  await open("branches-unasked");
  expect(picker().textContent).toBe("Branch: release/2.1");
  expect(main().queryByRole("alert")).toBeNull();
});

test("AC7: only the keyboard: the search has the focus, arrows move, Enter picks, Escape closes and the button has the focus", async () => {
  await open("starts");
  act(() => picker().focus());
  await press(picker());
  expect(document.activeElement).toBe(search());
  await key("Escape");
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(document.activeElement).toBe(picker());

  await press(picker());
  // Enter in an empty search picks nothing.
  await key("Enter");
  expect(screen.getByRole("dialog")).toBeDefined();
  seek("REL");
  await key("ArrowDown");
  await key("ArrowDown");
  expect(document.activeElement?.textContent).toBe("release/2.1");
  await key("ArrowUp");
  await key("ArrowUp");
  expect(document.activeElement).toBe(search());
  await key("ArrowUp");
  await key("ArrowUp");
  expect(document.activeElement?.textContent).toContain("Lands in");
  await key("ArrowDown");
  expect(document.activeElement?.textContent).toBe("Agent's choice");
  act(() => search().focus());
  await key("Enter");
  expect(picker().textContent).toBe("Branch: release/2.0");
  expect(document.activeElement).toBe(picker());
});

test("thousands of branches draw 40 rows, and a search that finds none says so", async () => {
  await open("starts");
  await press(picker());
  expect(search().placeholder).toBe("Search 2405 branches");
  expect(rows()).toHaveLength(40);
  expect(menu().getByText("2365 more, search to narrow")).toBeDefined();
  seek("relaese");
  expect(rows()).toEqual([]);
  expect(menu().getByText("No branch “relaese”")).toBeDefined();
});

test("several repositories have one branch for all", async () => {
  await open("several-repositories");
  expect(picker().textContent).toBe("Branch: main");
});
