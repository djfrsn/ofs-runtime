// @module-tag ordinary
/**
 * A released version of the Inbox over the made-up server: that it is one entry which leads to its
 * tasks, what the button says and sends for each remark, and what stands there while the server has
 * not answered, after it took the answer and after it refused it.
 */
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
import { versionName } from "./rows.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  window.localStorage.clear();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`inbox/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./inbox.tsx"));
  await pass();
  return server;
}

const card = () => screen.getByRole("region", { name: "1.4.0" });
const rows = () => within(card()).getAllByRole("listitem");
const wrongs = () =>
  within(card()).getAllByRole("button", { name: /^Something is wrong/ });
const finish = () =>
  within(card()).getByRole("button", { name: /^(Mark|Reopen|Recording)/ });
/** The words of the button: those of a press under way stand in it too, unseen, for its width. */
const says = () => finish().textContent.replace(/Recording$/, "");
const press = (button: HTMLElement | undefined) => {
  if (button === undefined) throw new Error("no such button");
  fireEvent.click(button);
};

test("a version that waits is one entry over the gates, counted with them, and leads to its place", async () => {
  await open("version-waits");
  const list = screen.getByRole("list", { name: "Versions that wait on you" });
  const [entry, ...more] = within(list).getAllByRole("link");
  expect(more).toEqual([]);
  expect(entry?.textContent).toContain("1.4.0");
  expect(entry?.textContent).toContain("4 tasks to try");
  expect(entry?.getAttribute("href")).toMatch(/\/inbox\/1\.4\.0$/);
  expect(screen.getByRole("tab", { name: /Open/ }).textContent).toContain("3");
});

test("where only a version waits, nothing says that nothing does", async () => {
  await open("version-only");
  expect(
    screen.getByRole("list", { name: "Versions that wait on you" }),
  ).toBeTruthy();
  expect(screen.queryByText("Nothing waiting on you")).toBeNull();
});

test("it lists each task with what to try, and without a remark one press says that all are done", async () => {
  const server = await open("version");
  expect(rows().map((row) => row.textContent)).toEqual([
    expect.stringContaining("Open an exported note from a link"),
    expect.stringContaining("Search #draft in the palette"),
    expect.stringContaining("Edit line 200, check the preview"),
    expect.stringContaining("Settings, Notifications"),
  ]);
  expect(says()).toBe("Mark 1.4.0 done");
  press(finish());
  await pass();
  expect(server.sent).toEqual([
    [
      "/api/act/version",
      {
        factory: expect.any(String),
        version: "1.4.0",
        done: [
          expect.any(String),
          expect.any(String),
          expect.any(String),
          expect.any(String),
        ],
        wrong: [],
      },
    ],
  ]);
  // Back at the Inbox, whose list has the version no more.
  expect(server.services.addresses.current()).toMatch(/\/inbox$/);
  expect(
    screen.queryByRole("list", { name: "Versions that wait on you" }),
  ).toBeNull();
});

test("the button says what a press does; a remark needs its words, and goes with its task", async () => {
  const server = await open("version");
  for (const button of wrongs()) press(button);
  await pass();
  expect(says()).toBe("Reopen 4");
  for (const button of wrongs().slice(1)) press(button);
  await pass();
  expect(says()).toBe("Mark 3 done, reopen 1");
  press(finish());
  await pass();
  // Nothing is sent without the words, and the reader is put where they are missing.
  expect(server.sent).toEqual([]);
  const note = within(card()).getByRole("textbox", {
    name: "What is wrong with: Export notes as a file",
  });
  expect(note.getAttribute("aria-invalid")).toBe("true");
  expect(document.activeElement).toBe(note);
  fireEvent.change(note, { target: { value: " The link is dead " } });
  press(finish());
  await pass();
  expect(server.sent).toHaveLength(1);
  expect(server.sent[0]?.[1]).toMatchObject({
    version: "1.4.0",
    done: { length: 3 },
    wrong: [{ note: "The link is dead" }],
  });
});

test("what was written before a reload is still there, and a reopened task without a runner is said", async () => {
  await open("version-no-runner");
  press(wrongs()[1]);
  await pass();
  fireEvent.change(within(card()).getByRole("textbox"), {
    target: { value: "It finds the word draft too" },
  });
  await pass();
  cleanup();
  const server = await open("version-no-runner");
  expect(says()).toBe("Mark 3 done, reopen 1");
  press(finish());
  await pass();
  expect(server.sent[0]?.[1]).toMatchObject({
    wrong: [{ note: "It finds the word draft too" }],
  });
  expect(screen.getByText("No runner is alive")).toBeTruthy();
});

test("a second press while the server has not answered sends nothing", async () => {
  const server = await open("version-sent");
  press(finish());
  await pass();
  press(finish());
  await pass();
  expect(server.sent).toHaveLength(1);
  expect(rows()).toHaveLength(4);
});

test("a refusal says why with its command, and the version stays", async () => {
  await open("version-refused");
  press(finish());
  await pass();
  const said = within(card()).getByRole("alert");
  expect(said.textContent).toContain("Nothing was recorded");
  expect(said.textContent).toContain("ofs done 1.4.0");
  expect(rows()).toHaveLength(4);
});

test("a session that may not act has the button off, with the command", async () => {
  const server = await open("version-read-only");
  press(wrongs()[1]);
  await pass();
  fireEvent.change(within(card()).getByRole("textbox"), {
    target: { value: "It finds the word draft too" },
  });
  press(finish());
  await pass();
  expect(server.sent).toEqual([]);
  expect(card().textContent).toContain("=It finds the word draft too'");
});

test("a refusal is not said at another version", async () => {
  const { services } = await open("version-refused");
  press(finish());
  await pass();
  expect(screen.getByRole("alert")).toBeTruthy();
  const address = services.addresses.current();
  await act(async () =>
    services.addresses.go(address.replace("1.4.0", "1.3.0")),
  );
  await pass();
  expect(screen.getByRole("heading", { name: "1.3.0" })).toBeTruthy();
  expect(screen.queryByRole("alert")).toBeNull();
});

/** What the first of these versions is called in its address. */
const named = (version: string, ...others: string[]) => {
  const [one, ...more] = [version, ...others].map((name, at) => ({
    factory: { id: "web", name: "web" },
    version: name,
    commit: `c${at}`,
    at: "2026-03-08T13:00:00.000Z",
    repository: "example/web",
    tasks: [],
  }));
  if (one === undefined) throw new Error("no version");
  return versionName(one, [one, ...more]);
};

test("a version whose name cannot stand in an address, or is another's too, is named by its commit", () => {
  expect(named("v1.4.0-rc.1", "v1.3.0")).toBe("v1.4.0-rc.1");
  for (const name of ["release/1.4", "1.4 (beta)", ".."])
    expect(named(name), name).toBe("c0");
  expect(named("1.4.0", "1.4.0")).toBe("c0");
});

test("a version that does not wait says what ends the wait, a reopening too, and leads to the one that does", async () => {
  await open("version-gone");
  expect(
    screen.getByText(/each of its tasks is marked done or reopened/),
  ).toBeTruthy();
  expect(screen.getByRole("heading", { name: "1.3.0" })).toBeTruthy();
  expect(
    screen.getByRole("link", { name: "Open 1.4.0" }).getAttribute("href"),
  ).toMatch(/\/inbox\/1\.4\.0$/);
});
