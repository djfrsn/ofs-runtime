/**
 * The commits of a task in a drop-down over its page: which of them lead to the forge, what a local
 * one opens to, and that the task stays where it is. Its look: `test/browser/next/`.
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

async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  await act(() => import("./task.tsx"));
  await pass();
  return server.services.addresses;
}

const button = () =>
  screen.getByRole("button", { name: /^Commits/, hidden: true });
const list = () => screen.queryByRole("dialog", { name: "Commits" });
const shown = () => {
  const found = list();
  if (found === null) throw new Error("the commits are closed");
  return found;
};

/** The rows of the changed files, also while the commits lie over them. */
const fileRows = () =>
  screen.getAllByRole("button", { name: /^Show the lines of/, hidden: true });

const E81 = "e81f3b60c7d2a94518e6f7a0b3c2d1e4f5968778";

test("AC4: Commits opens over the files that are open, and closed it leaves them", async () => {
  const addresses = await open("changes-files");
  expect(list()).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Files changed" }));
  expect(fileRows()).toHaveLength(5);
  const at = addresses.current();
  fireEvent.click(button());
  await pass();
  expect(shown().textContent).toContain("3 commits");
  expect(fileRows()).toHaveLength(5);
  expect(addresses.current()).toBe(at);
  fireEvent.keyDown(shown(), { key: "Escape" });
  await pass();
  expect(list()).toBeNull();
  expect(fileRows()).toHaveLength(5);
  expect(addresses.current()).toBe(at);
});

test("AC4: the newest is first, and a pushed commit is a link to its forge", async () => {
  await open("changes-commits");
  const rows = within(shown()).getAllByRole("listitem");
  expect(rows.map((one) => one.textContent)).toEqual([
    "Keep the old index until the new one answers, and say which one is reade81f3b6 · Implement · 6m agoLocal",
    "Swap the index when it is whole7c2e9a1 · Implement · 12m ago(opens in a new tab)",
    "Build the search index at night4a1c07b · Implement · 33m ago(opens in a new tab)",
  ]);
  const links = within(shown()).getAllByRole("link");
  expect(links.map((one) => one.getAttribute("href"))).toEqual([
    "https://github.com/example-org/storefront/commit/7c2e9a1f00aa12b3c4d5e6f708192a3b4c5d6e7f",
    "https://github.com/example-org/storefront/commit/4a1c07be2a4f5d6e7f8091a2b3c4d5e6f7081920",
  ]);
  expect(links[0]?.getAttribute("target")).toBe("_blank");
});

test("AC4: a local commit opens its details in place: its id to copy, its visit, its lines and its files", async () => {
  const copied: string[] = [];
  vi.stubGlobal("navigator", {
    clipboard: { writeText: async (text: string) => void copied.push(text) },
  });
  await open("changes-commits");
  const row = within(shown()).getByRole("button", { name: /^Keep the old/ });
  expect(row.getAttribute("aria-expanded")).toBe("false");
  // It has no address: it was not pushed, or to a forge whose addresses the server does not know.
  expect(within(row).getByText("Local").parentElement?.title).toBe(
    "Not pushed yet, or its address on the forge is not known",
  );
  fireEvent.click(row);
  expect(row.getAttribute("aria-expanded")).toBe("true");
  const facts = within(shown())
    .getAllByRole("definition")
    .map((one) => one.textContent);
  expect(facts[0]).toContain("e81f3b6");
  expect(facts.slice(1)).toEqual([
    "Implement, visit 2",
    "2 files +31 lines put in −17 lines taken away",
  ]);
  fireEvent.click(within(shown()).getByRole("button", { name: /^Copy/ }));
  await pass();
  expect(copied).toEqual([E81]);
  vi.unstubAllGlobals();
  const files = within(shown()).getByRole("button", { name: "See its files" });
  fireEvent.click(files);
  expect(shown().textContent).toContain(
    "src/search/night.tssrc/search/index.ts",
  );
  expect(screen.getByRole("tab", { name: "Timeline" })).toBeTruthy();
});

test("AC4: a commit of no known size says no lines, and one without a title says that", async () => {
  await open("changes-commits-log");
  expect(within(shown()).queryByRole("link")).toBeNull();
  const wide = within(shown()).getByRole("button", { name: /9be27d1/ });
  expect(wide.textContent).toMatch(/^Commit without a title/);
  fireEvent.click(wide);
  expect(
    within(shown())
      .getAllByRole("definition")
      .map((one) => one.textContent)
      .at(-1),
  ).toBe("63 files ");
  fireEvent.click(
    within(shown()).getByRole("button", { name: "See its files" }),
  );
  expect(shown().textContent).toContain("and 13 more");
});

test("AC4: a link to the commits opens them over the timeline, and once closed it is the timeline's", async () => {
  const addresses = await open("changes-commits");
  expect(addresses.current()).toContain("view=commits");
  expect(shown()).toBeTruthy();
  expect(
    screen
      .getByRole("tab", { name: "Timeline", hidden: true })
      .getAttribute("aria-selected"),
  ).toBe("true");
  expect(screen.queryByRole("button", { name: "Back to task" })).toBeNull();
  fireEvent.keyDown(shown(), { key: "Escape" });
  await pass();
  expect(list()).toBeNull();
  expect(addresses.current()).not.toContain("view=commits");
  // The column still shows what the button is in.
  expect(button().getAttribute("aria-expanded")).toBe("false");
});

test("AC5: Escape closes the list and the focus is back on its button", async () => {
  await open("changes-files");
  button().focus();
  fireEvent.click(button());
  await pass();
  expect(shown().contains(document.activeElement)).toBe(true);
  fireEvent.keyDown(document.activeElement ?? shown(), { key: "Escape" });
  await pass();
  expect(document.activeElement).toBe(button());
});

test("a link to the commits of a task that has none says so", async () => {
  await open("changes-none");
  expect(shown().textContent).toBe("This task has no commit.");
  expect(button().textContent).toBe("Commits0");
  expect(
    screen.queryByRole("link", { name: /^Files changed/, hidden: true }),
  ).toBeNull();
});
