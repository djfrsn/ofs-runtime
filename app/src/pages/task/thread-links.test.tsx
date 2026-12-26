// @module-tag ordinary
/**
 * What of a stage's row in the timeline leads to its page, and what opens and closes the row.
 * How each looks on hover and focus: `test/browser/next/task-fixes.test.ts`.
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
import { openEarlier } from "./earlier.testing.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = () => act(() => vi.advanceTimersByTimeAsync(1000));

async function open(state: string, search = "") {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { addresses } = server.services;
  if (search !== "") addresses.go(`${addresses.current()}${search}`);
  render(<Shell services={server.services} />);
  await act(() => import("./task.tsx"));
  await act(() => import("./visit.tsx"));
  await pass();
  return addresses;
}

const list = () =>
  screen.getByRole("list", { name: "What happened, stage by stage" });
const row = (name: string) => {
  const found = [
    ...list().querySelectorAll<HTMLElement>(".ofs-stage-row"),
  ].find((one) => one.querySelector(".ofs-stage-name")?.textContent === name);
  if (found === undefined) throw new Error(`no row ${name}`);
  return found;
};
const press = async (part: HTMLElement) => {
  fireEvent.click(part);
  await pass();
};

test.each([
  ["running", "", "Implement", 3, /Agent working.*8m.*: running$/],
  ["complete", "?open=1", "Plan", 1, /^Completed: completed$/],
  ["failed", "", "Unit tests", 3, /^Failed: failed$/],
])(
  "%s%s: the arrow at the end of %s is the one thing in its row that leads to its page",
  async (state, search, name, n, words) => {
    const addresses = await open(state, search);
    const [link, ...more] = within(row(name)).getAllByRole("link");
    expect(more).toEqual([]);
    expect(row(name).querySelector(".ofs-stage-said")?.textContent).toMatch(
      words,
    );
    const page = new RegExp(`/tasks/t-\\w+\\?stage=${n}$`);
    expect(link?.getAttribute("href")).toMatch(page);
    if (link !== undefined) await press(link);
    expect(addresses.current()).toMatch(page);
    expect(document.querySelector(".ofs-visit-card")).not.toBeNull();
  },
);

test.each([
  ["running", "", "Implement: running"],
  ["complete", "?open=2", "Implement: completed"],
])(
  "%s%s: the rest of the row closes and opens the stage, and the page stays",
  async (state, search, name) => {
    const addresses = await open(state, search);
    const at = addresses.current();
    const fold = () => within(list()).queryByRole("button", { name });
    const blocks = () => list().querySelectorAll(".ofs-block").length;
    const before = blocks();
    expect(fold()?.getAttribute("aria-expanded")).toBe("true");
    const own = fold();
    if (own !== null) await press(own);
    expect(blocks()).toBe(before - 1);
    const shut = fold();
    // An earlier stage is gone from the list again; the one the task is in stays, closed.
    if (shut !== null) {
      expect(shut.getAttribute("aria-expanded")).toBe("false");
      await press(shut);
      expect(fold()?.getAttribute("aria-expanded")).toBe("true");
      expect(blocks()).toBe(before);
    }
    expect(addresses.current()).toBe(at);
  },
);

test("a stage that no worker is at has nothing that leads to a page", async () => {
  await open("held");
  const held = row("Unit tests");
  expect(within(held).queryByRole("link")).toBeNull();
  cleanup();
  await open("landing");
  openEarlier();
  await pass();
  // A command of the runtime's is a row of another look, which opens in place.
  const commands = [
    ...list().querySelectorAll('.ofs-body-row:has([data-tile="command"])'),
  ];
  expect(commands.length).toBeGreaterThan(0);
  for (const one of commands) expect(one.querySelector("a")).toBeNull();
});
