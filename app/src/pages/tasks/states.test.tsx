// @module-tag ordinary
/** How far each task of the list is in the states of its factory, over the made-up server. */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";

beforeEach(() => {
  vi.useFakeTimers();
  // The test DOM lays nothing out: the list is given a height, and each row its own.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(49);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function open(state: string) {
  const server = seededServer(`tasks/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  await act(() => import("./tasks.tsx"));
  await act(() => vi.advanceTimersByTimeAsync(1000));
}

test.each(["states", "board-states"])(
  "the state %s is drawn, and React reports nothing",
  async (state) => {
    const reported = vi.spyOn(console, "error").mockReturnValue();
    await open(state);
    expect(screen.getByRole("main").textContent).toContain("Tested");
    expect(reported.mock.calls).toEqual([]);
  },
);

test("a task has one mark for each state of its factory and the name of the last one it reached", async () => {
  await open("states");
  const rows = [...document.querySelectorAll(".ofs-long-link")].map((row) => {
    const each = row.querySelector(".ofs-state-marks-each");
    return each === null
      ? undefined
      : {
          says: each.getAttribute("aria-label"),
          marks: each.querySelectorAll(".kit-mark").length,
          reached: row.querySelector(".ofs-state-marks-name")?.textContent,
        };
  });
  expect(rows.slice(0, 7)).toEqual([
    {
      says: "Tested: in progress, Merged: not reached, Done: not reached",
      marks: 3,
      reached: "",
    },
    {
      says: "Tested: reached, Merged: waiting on you, Done: not reached",
      marks: 3,
      reached: "Tested",
    },
    {
      says: "Tested: reached, Merged: reached, Done: in progress",
      marks: 3,
      reached: "Merged",
    },
    {
      says: "Tested: reached, Merged: reached, Done: failed",
      marks: 3,
      reached: "Merged",
    },
    {
      says: "Tested: reached, Merged: reached, Done: reached",
      marks: 3,
      reached: "Done",
    },
    // A task of a factory without states has no place for them.
    undefined,
    {
      says: "Planned: reached, Built: reached, Tested: reached, Reviewed: in progress, Merged: not reached, Done: not reached",
      marks: 6,
      reached: "Tested",
    },
  ]);
  expect(screen.getAllByRole("group", { name: /^Tested: / })).toHaveLength(5);
});

test("a card of the board has the marks and the name that the row of its task has", async () => {
  await open("board-states");
  const cards = [...document.querySelectorAll(".ofs-board-card")].map(
    (card) => [
      card.querySelector(".ofs-state-marks-each")?.getAttribute("aria-label"),
      card.querySelector(".ofs-state-marks-name")?.textContent,
    ],
  );
  expect(cards).toContainEqual([
    "Tested: reached, Merged: waiting on you, Done: not reached",
    "Tested",
  ]);
});

test("a row with a long trigger beside a wait says both, and React reports nothing", async () => {
  const reported = vi.spyOn(console, "error").mockReturnValue();
  await open("long-facts");
  expect(screen.getByRole("main").textContent).toContain("self-healing");
  expect(reported.mock.calls).toEqual([]);
});

test("a list of tasks without states has no mark and no place for them", async () => {
  await open("one-of-each");
  expect(document.querySelectorAll(".ofs-long-link").length).toBeGreaterThan(0);
  expect(document.querySelector(".ofs-state-marks")).toBeNull();
});
