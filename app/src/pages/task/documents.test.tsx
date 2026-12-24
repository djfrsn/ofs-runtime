/**
 * One document of a task, open in the place of its timeline: an HTML document in a frame that lets
 * its scripts run and nothing else, at the width that is chosen, as it is drawn or as it is
 * written; its versions, a tab of its own and its file; and a text document, which has none of the
 * choices of a frame.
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

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = () => act(() => vi.advanceTimersByTimeAsync(1000));

/** The state with two documents, a text one open; `name` is chosen from the list beside it. */
async function open(name?: string) {
  const server = seededServer("task/documents");
  if (server === undefined) throw new Error("no state documents");
  render(<Shell services={server.services} />);
  await act(() => import("./task.tsx"));
  await pass();
  if (name === undefined) return;
  const list = screen.getByRole("tabpanel", { name: "Artifacts" });
  fireEvent.click(within(list).getByRole("link", { name: new RegExp(name) }));
  await pass();
}

const shown = () => screen.getByRole("region", { name: "Document" });
const frame = () => shown().querySelector("iframe");
const pressed = (group: string) =>
  within(within(shown()).getByRole("group", { name: group }))
    .getAllByRole("button")
    .map((one) => `${one.textContent}:${one.getAttribute("aria-pressed")}`);
const press = async (name: string | RegExp) => {
  fireEvent.click(within(shown()).getByRole("button", { name }));
  await pass();
};
const PATH = "/api/task/t-doc1/document/design.html";

test("an HTML document stands in a frame that lets its scripts run and gives it nothing else", async () => {
  await open("Design: the nightly index");
  const framed = frame();
  // `allow-scripts` alone: no origin of the page, no form, no new window, no way to the top.
  expect(framed?.getAttribute("sandbox")).toBe("allow-scripts");
  expect(framed?.getAttribute("src")).toBe(`${PATH}?version=2`);
  expect(framed?.getAttribute("referrerpolicy")).toBe("no-referrer");
  expect(shown().textContent).toContain("Sandboxed · can't reach this page");
  expect(shown().textContent).toContain("HTML page · version 2 · 6.1 KB");
  expect(shown().textContent).toContain("v2 made by plan · 56m ago");
});

test("it is shown as wide as its place, as a tablet or as a phone", async () => {
  await open("Design: the nightly index");
  const width = () =>
    shown().querySelector(".ofs-documents-canvas")?.getAttribute("data-width");
  expect(pressed("Width")).toEqual([
    "Phone:false",
    "Tablet:false",
    "Desktop:true",
  ]);
  expect(width()).toBe("desktop");
  const first = frame();
  await press("Phone");
  expect([width(), pressed("Width")[0]]).toEqual(["phone", "Phone:true"]);
  await press("Tablet");
  expect([width(), pressed("Width")[1]]).toEqual(["tablet", "Tablet:true"]);
  // The same frame at another width: the document is not asked for again.
  expect(frame()).toBe(first);
});

test("as it is written: its source is text, and the frame is gone until it is drawn again", async () => {
  await open("Design: the nightly index");
  expect(pressed("Shown as")).toEqual(["Design:true", "Source:false"]);
  await press("Source");
  expect(frame()).toBeNull();
  const source = shown().querySelector("pre");
  expect(source?.textContent).toContain(
    '<h1 id="title">The nightly index</h1>',
  );
  expect(source?.textContent).toContain("<script>document.getElementById");
  // Text, and no element of the document: nothing of it is in the page.
  expect(shown().querySelector("h1, script")).toBeNull();
  expect(pressed("Shown as")).toEqual(["Design:false", "Source:true"]);
  await press("Design");
  expect(frame()?.getAttribute("src")).toBe(`${PATH}?version=2`);
});

test("it opens by itself in a tab of its own, and is saved as its file", async () => {
  await open("Design: the nightly index");
  const way = (name: RegExp) => within(shown()).getByRole("link", { name });
  const tab = way(/^Open in new tab\s*: design\.html/);
  expect(tab.getAttribute("href")).toBe(`${PATH}?version=2`);
  expect(tab.getAttribute("target")).toBe("_blank");
  expect(tab.getAttribute("rel")).toBe("noopener noreferrer");
  const file = way(/^Download\s*: design\.html/);
  expect(file.getAttribute("href")).toBe(`${PATH}?version=2&download=1`);
  expect(file.getAttribute("download")).toBe("design.html");
});

test("an earlier version is chosen from its versions; comparing two is not built", async () => {
  await open("Design: the nightly index");
  await press(/^v2 · latest\s*: versions of design\.html/);
  expect(
    screen.getAllByRole("menuitemradio").map((one) => one.textContent),
  ).toEqual(["Version 2latest", "Version 1"]);
  fireEvent.click(screen.getByRole("menuitemradio", { name: "Version 1" }));
  await pass();
  expect(frame()?.getAttribute("src")).toBe(`${PATH}?version=1`);
  expect(shown().textContent).toContain("HTML page · version 1 of 2");
  expect(shown().textContent).toContain(
    "v1, an earlier version. The newest is v2.",
  );
  const compare = within(shown()).getByRole("button", {
    name: /^Compare with v2\s*: design\.html/,
  });
  expect(compare.getAttribute("aria-disabled")).toBe("true");
  // Its file and its source are of that version too.
  expect(
    within(shown())
      .getByRole("link", { name: /^Download/ })
      .getAttribute("href"),
  ).toBe(`${PATH}?version=1&download=1`);
  await press("Source");
  expect(shown().querySelector("pre")?.textContent).toContain(
    "Design: the weekly index",
  );
});

test("a text document is text: it has no frame, no widths and nothing to choose between", async () => {
  await open();
  expect(frame()).toBeNull();
  expect(within(shown()).queryByRole("group", { name: "Width" })).toBeNull();
  expect(within(shown()).queryByRole("group", { name: "Shown as" })).toBeNull();
  expect(shown().textContent).not.toContain("Sandboxed");
  expect(shown().querySelector("pre")?.textContent).toContain(
    "# Notes for the nightly index",
  );
  // One version: nothing to compare it with.
  expect(
    within(shown()).queryByRole("button", { name: /^Compare/ }),
  ).toBeNull();
  expect(
    within(shown())
      .getByRole("link", { name: /^Download\s*: notes\.md/ })
      .getAttribute("href"),
  ).toBe("/api/task/t-doc1/document/notes.md?version=1&download=1");
});
