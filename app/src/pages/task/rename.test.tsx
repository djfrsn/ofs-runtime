/**
 * The name of a task changed in its place, and the tab beside it kept in the address, over the
 * made-up server. The real server: `test/browser/next/act-task.test.ts`.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { readTaskPlace, sideOf, taskPlaceAddress } from "./place.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string, search = "") {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { addresses } = server.services;
  if (search !== "") addresses.go(addresses.current() + search);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass();
  return server;
}

const LABEL = "Rename the task";
const title = () => screen.getByRole("heading", { level: 1 }).textContent;
const pencil = () => screen.getByRole("button", { name: LABEL });
const field = () =>
  screen.getByRole<HTMLInputElement>("textbox", { name: "Title" });
const closed = () => screen.queryByRole("textbox", { name: "Title" }) === null;
const write = (value: string) =>
  fireEvent.change(field(), { target: { value } });
const count = () =>
  document.querySelector(".ofs-record-name-count")?.textContent;
const enter = async () => {
  const { form } = field();
  if (form === null) throw new Error("the field is in no form");
  fireEvent.submit(form);
  await pass();
};

test("Enter saves the name: the title and the top bar have it, and the focus is on the pencil again", async () => {
  const server = await open("rename");
  const before = title();
  fireEvent.click(pencil());
  expect(document.activeElement).toBe(field());
  write("Search index, rebuilt");
  await enter();
  expect(server.sent).toEqual([
    ["/api/act/task/rename", { task: "t-run1", name: "Search index, rebuilt" }],
  ]);
  expect(before).not.toBe("Search index, rebuilt");
  expect(title()).toBe("Search index, rebuilt");
  const crumbs = screen.getByRole("navigation", { name: "Where you are" });
  expect(crumbs.textContent).toContain("Search index, rebuilt");
  expect(closed()).toBe(true);
  expect(document.activeElement).toBe(pencil());
});

test("Escape leaves the name as it was, and so does Enter on a name that was not changed", async () => {
  const server = await open("rename");
  const before = title();
  fireEvent.click(pencil());
  const as = field().value;
  write("Something else");
  // While a character is being composed, Escape is of that.
  fireEvent.keyDown(field(), { key: "Escape", isComposing: true });
  expect(field().value).toBe("Something else");
  fireEvent.keyDown(field(), { key: "Escape" });
  expect(closed()).toBe(true);
  expect(title()).toBe(before);
  expect(document.activeElement).toBe(pencil());
  fireEvent.click(pencil());
  expect(field().value).toBe(as);
  await enter();
  expect(closed()).toBe(true);
  expect(server.sent).toEqual([]);
});

test("a name the server refuses stays in the field with the reason, which is gone when it is opened again", async () => {
  await open("rename-refused");
  const before = title();
  fireEvent.click(pencil());
  write("Far too long");
  await enter();
  expect(field().value).toBe("Far too long");
  expect(field().getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByRole("main").textContent).toContain(
    "a name is at most 100 characters",
  );
  expect(title()).toBe(before);
  fireEvent.keyDown(field(), { key: "Escape" });
  fireEvent.click(pencil());
  expect(field().getAttribute("aria-invalid")).toBe("false");
});

test("the characters are counted while they are typed, and a title over 70 is not sent", async () => {
  const server = await open("rename");
  fireEvent.click(pencil());
  write("Wait for the usage limit to reset");
  expect(count()).toBe("33/70 characters");
  // One character of two units counts as the runtime counts it.
  write("🎁".repeat(70));
  expect(count()).toBe("70/70 characters");
  expect(field().maxLength).toBe(140);
  expect(field().getAttribute("aria-invalid")).toBe("false");
  // The field stops at 70; what is longer all the same, as a title from before, is not saved.
  write("x".repeat(72));
  expect(count()).toBe("72/70 characters");
  expect(field().getAttribute("aria-invalid")).toBe("true");
  expect(screen.getByRole("main").textContent).toContain(
    "a title is at most 70 characters: take 2 out",
  );
  await enter();
  expect(server.sent).toEqual([]);
  write("x".repeat(70));
  await enter();
  expect(server.sent).toHaveLength(1);
  expect(closed()).toBe(true);
});

test("a session that may not start a task has the command behind the pencil, with the reason", async () => {
  const server = await open("waiting-read-only");
  fireEvent.click(pencil());
  await pass();
  expect(closed()).toBe(true);
  const card = screen.getByRole("dialog", { name: LABEL });
  expect(card.textContent).toContain("--read-only");
  expect(card.textContent).toContain("ofs rename t-wait1 '…'");
  expect(server.sent).toEqual([]);
});

const tab = (name: string) => screen.getByRole("tab", { name });
const shown = () =>
  ["Artifacts", "Metadata"].filter(
    (name) => tab(name).getAttribute("aria-selected") === "true",
  );

test("the tab beside the task is in the address, the way back returns to it, and the usual one adds nothing", async () => {
  const { services } = await open("running");
  const { addresses } = services;
  const bare = addresses.current();
  expect(bare).not.toContain("?");
  expect(shown()).toEqual(["Metadata"]);
  fireEvent.click(tab("Artifacts"));
  expect(addresses.current()).toBe(`${bare}?side=artifacts`);
  expect(shown()).toEqual(["Artifacts"]);
  fireEvent.click(tab("Metadata"));
  expect(addresses.current()).toBe(bare);
  expect(shown()).toEqual(["Metadata"]);
});

test("an address that names the tab opens it, and another view keeps it", async () => {
  const { services } = await open("criteria-met", "?side=artifacts");
  expect(shown()).toEqual(["Artifacts"]);
  // The link at the criteria says the tab too, as the tabs of the views do.
  for (const link of screen.queryAllByRole("link", { name: "Evidence" }))
    expect(link.getAttribute("href")).toMatch(/view=evidence&side=artifacts$/);
  fireEvent.click(tab("Evidence"));
  await pass();
  expect(services.addresses.current()).toMatch(
    /\?view=evidence&side=artifacts$/,
  );
  expect(shown()).toEqual(["Artifacts"]);
});

const at = (place: Parameters<typeof taskPlaceAddress>[2]) =>
  taskPlaceAddress("shop", "t-1", place).split("?")[1] ?? "";
const side = (search: string) =>
  sideOf(readTaskPlace(`/shop/tasks/t-1${search}`));

test("the address names a tab only where the view would open with the other", () => {
  expect(at({ side: "metadata" })).toBe("");
  expect(at({ view: "files", side: "artifacts" })).toBe("view=files");
  expect(at({ view: "files", side: "metadata" })).toBe(
    "view=files&side=metadata",
  );
  expect(at({ stage: 2, side: "artifacts" })).toBe("stage=2");
  expect(side("")).toBe("metadata");
  expect(side("?side=other")).toBe("metadata");
  expect(side("?view=documents&doc=a.md")).toBe("artifacts");
  expect(side("?view=files&side=metadata")).toBe("metadata");
});
