/** What New task says and does, in the frame over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { pageAddress, readAddress } from "../../shell/address.ts";
import { BUILT_PAGES } from "../registry.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { repositoryWords } from "./new-task.tsx";
import { repositoriesQuery } from "./reads.ts";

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
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./new-task.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const field = (name: string) => within(main()).getByLabelText(name);
const type = (name: string, text: string) =>
  fireEvent.change(field(name), { target: { value: text } });
const command = () => main().querySelector(".kit-command-text")?.textContent;
const button = (name: string) => within(main()).getByRole("button", { name });

test("the page has one title, its own, and the frame draws none over it", async () => {
  await open("empty");
  const titles = screen.getAllByRole("heading", { level: 1 });
  expect(titles.map((title) => title.textContent)).toEqual([
    "Start a new factory task",
  ]);
  expect(document.title).toContain("New task");
});

const FIELDS = ["Ticket", "Name", "Criteria file"];
const shown = () =>
  FIELDS.filter((name) => within(main()).queryByLabelText(name) !== null);

test("at rest the page has what the design has, and no more", async () => {
  await open("empty");
  expect(command()).toBeUndefined();
  expect(shown()).toEqual([]);
  expect(main().textContent).toBe(
    "Start a new factory taskRequestTRepository: storefrontFix a bugAdd a settingWrite docs",
  );
});

test("the fields and the command come with the request, and go with it when they are empty", async () => {
  await open("empty");
  type("Request", "  ");
  expect(shown()).toEqual([]);
  type("Request", "Fix the login");
  expect(shown()).toEqual(FIELDS);
  expect(command()).toContain("ofs run");
  type("Request", "");
  expect(shown()).toEqual([]);
  // One that holds a value keeps them, and the page says what is missing for the command.
  type("Request", "Fix the login");
  type("Name", "Login");
  type("Request", "");
  expect(shown()).toEqual(FIELDS);
  expect(command()).toBeUndefined();
  expect(main().textContent).toContain(
    "Write a request, and the command that starts the task stands here.",
  );
  type("Name", "");
  expect(shown()).toEqual([]);
});

test("the command is built from what is typed, as it is typed", async () => {
  await open("empty");
  type("Request", "Add a gift message");
  expect(command()).toBe(
    "ofs run 'Add a gift message' --factory storefront-00000001",
  );
  type("Ticket", "X-gift");
  type("Name", "Gift message");
  type("Criteria file", "docs/gift criteria.txt");
  expect(command()).toBe(
    "ofs run 'Add a gift message' --factory storefront-00000001 --ticket X-gift --name 'Gift message' --criteria 'docs/gift criteria.txt'",
  );
  type("Request", "");
  expect(command()).toBeUndefined();
  expect(shown()).toEqual(FIELDS);
});

test("a key that would be refused is marked, and there is no command until it is put right", async () => {
  await open("empty");
  type("Request", "Fix the login");
  type("Ticket", "t-k3m9qa");
  expect(field("Ticket").getAttribute("aria-invalid")).toBe("true");
  expect(main().textContent).toContain("shaped like a task id");
  expect(command()).toBeUndefined();
  expect(main().textContent).toContain("Put right what is marked above");
  type("Ticket", "OFS-13");
  expect(field("Ticket").getAttribute("aria-invalid")).toBe("false");
  expect(command()).toContain("--ticket OFS-13");
});

test("a file is attached by its path, shown in the box, and taken away again", async () => {
  await open("empty");
  type("Request", "Build the field");
  fireEvent.click(button("Attach a file"));
  await pass();
  const dialog = screen.getByRole("dialog", { name: "Attach a file" });
  const path = within(dialog).getByLabelText("Path of the file");
  const attach = within(dialog).getByRole("button", { name: "Attach" });

  fireEvent.change(path, { target: { value: "picture.png" } });
  fireEvent.click(attach);
  expect(dialog.textContent).toContain("A document is an .html, .htm, .md");
  expect(command()).not.toContain("--attach");

  fireEvent.change(path, { target: { value: " docs/design.html " } });
  expect(dialog.textContent).not.toContain("Error:");
  fireEvent.click(attach);
  fireEvent.change(path, { target: { value: "notes.md" } });
  fireEvent.click(attach);
  fireEvent.change(path, { target: { value: "notes.md" } });
  fireEvent.click(attach);
  expect(dialog.textContent).toContain("attached already");
  expect(command()).toBe(
    "ofs run 'Build the field' --factory storefront-00000001 --attach docs/design.html --attach notes.md",
  );

  fireEvent.click(
    screen.getByRole("button", { name: "Remove docs/design.html" }),
  );
  expect(command()).toBe(
    "ofs run 'Build the field' --factory storefront-00000001 --attach notes.md",
  );
});

test("what the control room cannot do yet is drawn off, and does nothing", async () => {
  await open("empty");
  type("Request", "Fix the login");
  const off = [
    "Start task",
    "Templates",
    "Repository: storefront",
    "Fix a bug",
    "Add a setting",
    "Write docs",
  ];
  for (const name of off) {
    const control = button(name);
    expect(control.getAttribute("aria-disabled"), name).toBe("true");
    expect(control.closest("a"), name).toBeNull();
  }
  const before = main().textContent;
  for (const name of off) fireEvent.click(button(name));
  expect(main().textContent).toBe(before);
  expect(screen.queryByRole("dialog")).toBeNull();
  // The button that will start the task is off however much is written.
  expect(button("Start task").getAttribute("aria-disabled")).toBe("true");
});

test.each([
  ["several-repositories", "Repository: storefront +2"],
  ["no-repository", "Repository: not known"],
  ["loading", "Repository: loading"],
])("%s: the chip says %s", async (state, name) => {
  await open(state);
  expect(button(name)).toBeDefined();
});

test("the chip has the short name, and the pointer is told the whole of each", async () => {
  await open("several-repositories");
  const title = button("Repository: storefront +2").getAttribute("title");
  expect(title).toContain("example-org/storefront, ");
  expect(title?.split(", ")).toHaveLength(3);
});

test("the words of the repository's chip", () => {
  expect(repositoryWords(undefined)).toBe("loading");
  expect(repositoryWords([])).toBeUndefined();
  expect(repositoryWords(["a/b"])).toBe("b");
  expect(repositoryWords(["plain"])).toBe("plain");
  expect(repositoryWords(["a/"])).toBe("a/");
  expect(repositoryWords(["a/b", "c/d", "e/f"])).toBe("b +2");
});

test("a server that names no repositories for the factory, or not the factory, is read as none", () => {
  const { select } = repositoriesQuery(async () => new Response(), "shop-1");
  const answer = (factories: object[]) => select?.({ factories });
  expect(answer([{ id: "shop-1" }])).toEqual([]);
  expect(answer([{ id: "other", repositories: ["a/b"] }])).toEqual([]);
  expect(answer([{ id: "shop-1", repositories: ["a/b"] }])).toEqual(["a/b"]);
});

test("while the server does not answer, the frame says so and the page is not drawn", async () => {
  await open("unavailable");
  await pass(60_000);
  expect(main().textContent).toContain(
    "The control room's server does not answer",
  );
});

test("the page has an address of its own under its factory", () => {
  expect(pageAddress("storefront-00000001", "new-task")).toBe(
    "/storefront-00000001/new-task",
  );
  expect(readAddress("/storefront-00000001/new-task")).toEqual({
    kind: "page",
    factory: "storefront-00000001",
    page: "new-task",
  });
  // Nothing is deeper than it: the frame shows such an address as not found.
  // The page takes no places of its own, which is what the frame goes by.
  expect(readAddress("/storefront-00000001/new-task/t-1")).toMatchObject({
    page: "new-task",
    rest: ["t-1"],
  });
  const entry = BUILT_PAGES.find(({ id }) => id === "new-task");
  expect(entry?.places).toBeUndefined();
});
