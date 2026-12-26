// @module-tag ordinary
/** Rows of the Metadata of a task: the name of its branch, its time while a turn runs, its cost before one ended. */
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

const BRANCH = "ofs/X-search-index-that-is-built-at-night-t-first1";
const written = vi.fn((_text: string) => Promise.resolve());

beforeEach(() => {
  vi.useFakeTimers();
  written.mockClear();
  vi.stubGlobal("navigator", { clipboard: { writeText: written } });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  await act(() => import("./task.tsx"));
  await pass();
}

function fact(label: string): HTMLElement {
  const value = screen.getByText(label, { selector: "dt" }).nextElementSibling;
  if (!(value instanceof HTMLElement)) throw new Error(`no ${label}`);
  return value;
}
/** The name in a row, and the line under it. */
const nameIn = (label: string) =>
  fact(label).querySelector("code")?.textContent;
const reasonIn = (label: string) =>
  fact(label).querySelector(".ofs-fact-reason")?.textContent;
const secondsOf = (words: string) => {
  const [, minutes = "", seconds = ""] = /(\d+)m (\d+)s/.exec(words) ?? [];
  return Number(minutes) * 60 + Number(seconds);
};

test("a long branch is cut before the task's id, is said whole on focus, and is copied whole", async () => {
  await open("first-turn");
  const code = fact("Task branch").querySelector("code");
  expect([...(code?.children ?? [])].map((part) => part.textContent)).toEqual([
    BRANCH.slice(0, -"t-first1".length),
    "t-first1",
  ]);
  act(() => code?.focus());
  await pass();
  expect(within(fact("Task branch")).getByRole("tooltip").textContent).toBe(
    BRANCH,
  );
  fireEvent.click(
    within(fact("Task branch")).getByRole("button", {
      name: /the task branch$/,
    }),
  );
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(written.mock.calls).toEqual([[BRANCH]]);
  expect(within(fact("Task branch")).getByRole("status").textContent).toBe(
    "Copied",
  );
});

const WHY = "The request continues the gift message, which is developed here";

test.each([
  ["branch-chosen", `Agent's choice · ${WHY}`],
  ["branch-made", `Agent's choice · new · ${WHY}`],
])(
  "AC3: %s: the branch it took, that an agent chose it and why, and whether it is new",
  async (state, words) => {
    await open(state);
    expect(nameIn("Branch")).toBe("feature/gift-message");
    expect(reasonIn("Branch")).toBe(words);
    expect(nameIn("Lands in")).toBe("feature/gift-message");
    // The task's own branch is another, in a row of its own.
    expect(nameIn("Task branch")).toMatch(/^ofs\//);
  },
);

test("AC2: the branch a person chose has no word of an agent, and the one it lands in its own row", async () => {
  await open("branch-apart");
  expect(nameIn("Branch")).toBe("release/2.1");
  expect(reasonIn("Branch")).toBeUndefined();
  expect(nameIn("Lands in")).toBe("main");
});

test("a branch no agent has chosen yet has no name, and one it could not choose says why", async () => {
  await open("branch-pending");
  expect(fact("Branch").textContent).toBe("Agent's choice · pending");
  expect(screen.queryByText("Lands in")).toBeNull();
  cleanup();
  await open("branch-not-chosen");
  expect(nameIn("Branch")).toBe("main");
  expect(reasonIn("Branch")).toBe(
    "No agent's choice · the model did not answer in time",
  );
});

test("a branch nothing recorded has no row, and the other one has its own", async () => {
  await open("branch-lands-only");
  expect(screen.queryByText("Branch", { selector: "dt" })).toBeNull();
  expect(nameIn("Lands in")).toBe("main");
  cleanup();
  await open("branch-unknown");
  expect(fact("Branch").textContent).toBe(
    "No agent's choice · the model did not answer in time",
  );
  expect(screen.queryByText("Lands in")).toBeNull();
});

test("a server that says no branches has no row for them", async () => {
  await open("first-turn");
  expect(screen.queryByText("Lands in")).toBeNull();
  expect(screen.queryByText("Branch", { selector: "dt" })).toBeNull();
});

test("a clipboard that refuses is said, and nothing says it copied", async () => {
  written.mockImplementationOnce(() => Promise.reject(new Error("no")));
  await open("first-turn");
  fireEvent.click(
    within(fact("Task branch")).getByRole("button", {
      name: /the task branch$/,
    }),
  );
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(within(fact("Task branch")).getByRole("status").textContent).toBe(
    "Not copied. Select the task branch and copy it by hand.",
  );
});

test("in the first turn the agent time goes up from its start, and the cost is no zero", async () => {
  await open("first-turn");
  const first = secondsOf(fact("Agent time").textContent ?? "");
  expect(first).toBeGreaterThanOrEqual(180);
  await pass(5000);
  expect(secondsOf(fact("Agent time").textContent ?? "")).toBe(first + 5);
  expect(fact("Cost so far").textContent).toBe("After the first turn");
  expect(screen.getByRole("main").textContent).not.toContain("$0.00");
});

test("the agent time is right also where the facts are opened long after the task was read", async () => {
  await open("first-turn");
  const first = secondsOf(fact("Agent time").textContent ?? "");
  fireEvent.click(screen.getByRole("tab", { name: /^Artifacts/ }));
  await pass(120_000);
  fireEvent.click(screen.getByRole("tab", { name: /^Metadata/ }));
  await pass(1000);
  expect(secondsOf(fact("Agent time").textContent ?? "")).toBe(first + 121);
});

test("a task without a turn under way has the time of those that ended, which stands still", async () => {
  await open("paused");
  expect(fact("Agent time").textContent).toBe("38m");
  await pass(90_000);
  expect(fact("Agent time").textContent).toBe("38m");
});

test("a task that made nothing yet says No artifacts", async () => {
  await open("first-turn");
  fireEvent.click(screen.getByRole("tab", { name: /^Artifacts/ }));
  await pass();
  expect(
    screen.getByRole("tabpanel", { name: /^Artifacts/ }).textContent,
  ).toContain("No artifacts");
});
