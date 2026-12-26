/**
 * The activity of a visit over the made-up server: what is listed of a long one and what an address
 * opens. What stays where it is while a person reads: `activity-live.test.tsx`. Its look:
 * `test/browser/next/`.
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

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Opens a made-up state; `first` holds answers that take the place of the state's own. */
async function open(state: string, first: readonly [string, object][] = []) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { services } = server;
  const mine = new Map<string, object>(first);
  render(
    <Shell
      services={{
        ...services,
        ask: (path) =>
          mine.has(path)
            ? Promise.resolve(new Response(JSON.stringify(mine.get(path))))
            : services.ask(path),
      }}
    />,
  );
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await act(() => import("./visit.tsx"));
  await pass();
  await pass();
}

const list = () =>
  screen.getByRole("list", { name: "The events, oldest first" });

/** What each row of the list is known by, in the order they are drawn. */
const rows = () =>
  [...list().querySelectorAll(":scope > li")].map(
    (row) => row.id || row.className,
  );

const row = (id: string) => {
  const found = document.getElementById(id);
  if (found === null) throw new Error(`no row ${id}`);
  return found;
};

const press = async (name: string | RegExp, within_ = list()) => {
  fireEvent.click(within(within_).getByRole("button", { name }));
  await pass();
  await pass();
};

const head = () =>
  document.querySelector(".ofs-activity-head")?.textContent ?? "";

const strips = () =>
  [...list().querySelectorAll("button.ofs-middle-strip")].map((strip) =>
    strip.getAttribute("aria-label"),
  );

/** The activity and the card of what the visit did, in the order they stand on the page. */
const order = () =>
  [
    ...screen
      .getByRole("main")
      .querySelectorAll(".ofs-visit-card, .ofs-activity"),
  ].map((part) => part.classList[0]);

test("the activity stands first while the visit is under way, and under what the visit did once it has ended", async () => {
  await open("visit-running");
  expect(order()).toEqual(["ofs-activity", "ofs-visit-card"]);
  cleanup();
  await open("visit-long");
  expect(order()).toEqual(["ofs-visit-card", "ofs-activity"]);
});

test("the head says that the list is live, and gives no count of the events", async () => {
  await open("visit-running");
  expect(head()).toContain("Live");
  expect(head()).not.toMatch(/\d/);
  cleanup();
  await open("visit-long");
  expect(head()).not.toContain("Live");
  expect(head()).not.toMatch(/\d/);
  await press("All events of this task", screen.getByRole("main"));
  expect(head()).not.toMatch(/\d/);
  cleanup();
  await open("visit");
  fireEvent.click(screen.getByRole("switch", { name: "Runtime steps" }));
  await pass();
  await pass();
  expect(rows()[0]).toBe("event-e-implement-1");
  expect(row("event-e-implement-1").textContent).toContain(
    "Visit 1 of 4 to Implement",
  );
});

const kinds = () =>
  screen.getByRole("group", { name: "The kinds of event that are listed" });

const chips = () =>
  within(kinds())
    .getAllByRole("button")
    .map((chip) => chip.textContent);

test("a kind there is nothing of has no chip unless it is the one chosen, and a chip narrows the task's events too", async () => {
  await open("visit-running");
  expect(chips()).toEqual([
    "All115",
    "Agent turns3",
    "Tool calls106",
    "Checks3",
    "Commits2",
    "Other1",
  ]);
  cleanup();
  await open("visit-filtered");
  expect(chips()).toContain("Gates0");
  expect(chips()).not.toContain("Errors0");
  expect(screen.getByRole("main").textContent).toContain(
    "No event of this kind.",
  );
  cleanup();
  await open("visit");
  await press("All events of this task", screen.getByRole("main"));
  expect(chips()).toContain("Agent turns4");
  await press(/^Checks/, kinds());
  expect(rows()).toEqual([
    "event-e-check1",
    "event-e-check2",
    "event-e-check3",
  ]);
  await press(/^Agent turns/, kinds());
  expect(rows()).toHaveLength(4);
  expect(list().textContent).toContain("Agent turn 4");
});

test("the middle of a long activity is one button that says what it holds, and either of its two strips hides it again", async () => {
  await open("visit-long");
  const block = within(list()).getByRole("button", { name: /^Load 123 more/ });
  expect(block.getAttribute("aria-expanded")).toBe("false");
  expect(
    [...block.querySelectorAll(".ofs-middle-holds > *")].map((held) => [
      held.textContent,
      held.getAttribute("data-tone"),
    ]),
  ).toEqual([
    ["Load 123 more", null],
    ["117 tool calls", null],
    ["1 turn", null],
    ["2 commits", null],
    ["2 failed checks", "fail"],
    ["3 denied", "fail"],
  ]);
  const hidden = rows();
  // How it began, the block, the turn that goes on after it, and what is newest.
  expect(hidden.slice(0, 4)).toEqual([
    "event-e-board-start",
    "turn-2",
    "ofs-middle",
    "turn-11",
  ]);
  expect(strips()).toEqual([]);
  fireEvent.click(block);
  await pass();
  await pass();
  expect(strips()).toEqual([
    "Hide the middle, from its top",
    "Hide the middle, from its bottom",
  ]);
  const [top, bottom] = list().querySelectorAll("button.ofs-middle-strip");
  expect(document.activeElement).toBe(top);
  // The rows of the middle stand between the strips, each turn's calls as one line.
  const shown = rows();
  expect(shown.slice(2, 6)).toEqual([
    "ofs-middle",
    "ofs-calls",
    "event-e-board-commit1",
    "event-e-board-check1",
  ]);
  expect(new Set(shown.filter((id) => !id.startsWith("ofs-"))).size).toBe(
    shown.filter((id) => !id.startsWith("ofs-")).length,
  );
  if (bottom === undefined) throw new Error("no strip under the middle");
  fireEvent.click(bottom);
  await pass();
  expect(rows()).toEqual(hidden);
  expect(document.activeElement).toBe(
    within(list()).getByRole("button", { name: /^Load 123 more/ }),
  );
  // It was read once: it opens again at once, and its top hides it too.
  await press(/^Load 123 more/);
  expect(rows()).toEqual(shown);
  await press("Hide the middle, from its top");
  expect(rows()).toEqual(hidden);
});

test("a visit of few events has no middle: every row of it is listed", async () => {
  await open("visit-review");
  expect(list().querySelector(".ofs-middle")).toBeNull();
  expect(rows()).toEqual([
    "event-e-review-1",
    "event-e-review-2",
    "turn-3",
    "call-3-1",
    "call-3-2",
    "call-3-3",
    "event-e-review-8",
    "event-e-review-9",
  ]);
});

test("the calls of a turn are one line under it, which opens on the last eight and then on all of them", async () => {
  await open("visit-long");
  await press(/^Load 123 more/);
  const lines = () =>
    [...list().querySelectorAll(".ofs-calls-line")].map(
      (line) => line.textContent,
    );
  expect(lines()).toEqual([
    "38 tool calls in turn 1",
    "21 tool calls in turn 2",
    "58 tool calls in turn 3",
  ]);
  const calls = () => rows().filter((id) => id.startsWith("call-2-"));
  await press("38 tool calls in turn 1");
  expect(calls()).toEqual(
    [31, 32, 33, 34, 35, 36, 37, 38].map((n) => `call-2-${n}`),
  );
  await press("Show 30 before these");
  expect(calls()).toHaveLength(38);
  expect(calls()[0]).toBe("call-2-1");
  expect(list().textContent).not.toContain("before these");
  await press("38 tool calls in turn 1");
  expect(calls()).toEqual([]);
  cleanup();
  // While a turn is under way its newest calls are rows; the line holds the ones before them.
  await open("visit-running");
  await press(/^Load 106 more/);
  expect(lines().at(-1)).toBe("41 tool calls earlier in turn 3");
});

test("a call says what was done and when, a refusal is the only decision that is named, and a long command is one line until it is pressed", async () => {
  await open("visit-long");
  await press(/^Load 123 more/);
  await press("21 tool calls in turn 2");
  await press("Show 13 before these");
  const main = screen.getByRole("main");
  expect(main.textContent).not.toContain("Allowed");
  const denied = rows().filter(
    (id) => id.startsWith("call-") && row(id).textContent.includes("Denied"),
  );
  expect(denied).toEqual(["call-6-5", "call-6-9", "call-6-14"]);
  expect(row("call-6-5").textContent).toContain(
    "Denied Run npm install @example/push-notifications · no new packages without a person",
  );
  expect(row("call-6-4").textContent).toContain(
    "Run npx vitest test/settings/notifications.test.tsx",
  );
  expect(row("call-6-4").textContent).toContain("7s");
  expect(row("call-6-1").textContent).toContain(
    "Read src/settings/Notifications.tsx (1 - 120)",
  );
  cleanup();
  await open("visit-running");
  // A command of several lines: its row is a button, and a press shows all of it.
  const face = row("call-11-44").querySelector("button.ofs-activity-face");
  const words = () =>
    row("call-11-44")
      .querySelector(".ofs-activity-words")
      ?.getAttribute("data-line");
  expect(face?.getAttribute("title")).toBe("Show the whole command");
  expect(face?.getAttribute("aria-expanded")).toBe("false");
  expect(words()).toBe("one");
  if (face == null)
    throw new Error("the row of the long command does not open");
  fireEvent.click(face);
  await pass();
  expect(words()).toBe("open");
  expect(row("call-11-44").textContent).toContain(
    "ls -l test-output/settings.html",
  );
  // A command that fits is no button.
  expect(
    row("call-11-46").querySelector("button.ofs-activity-face"),
  ).toBeNull();
  expect(list().querySelector(".ofs-activity-now")?.textContent).toMatch(
    /^10:07:38Running now npm test/,
  );
});

/** A call of the first turn; the seventh was refused, and its event is of 09:49:30. */
const call = (n: number, at: string) => ({
  turn: 5,
  n,
  kind: "execute",
  title: "npm test",
  decision: n === 7 ? "denied" : "allowed",
  at,
  // The event of the refusal is of 09:49:30.
  event: n === 7 ? "e-denied1" : `e-implement-${5 + n}`,
});

test("the time of a call is its own, not that of the event it is recorded in", async () => {
  const path = "/api/task/t-depth1/visit/4/calls/5?from=0&to=7";
  await open("event", [
    [
      path,
      {
        of: 7,
        calls: [1, 2, 3, 4, 5, 6, 7].map((n) =>
          call(n, `2026-01-15T09:5${n}:07.000Z`),
        ),
      },
    ],
  ]);
  expect(row("call-5-7").getAttribute("aria-current")).toBe("true");
  expect(row("call-5-7").querySelector("time")?.textContent).toBe("09:57:07");
  expect(row("call-5-1").querySelector("time")?.textContent).toBe("09:51:07");
});

test("an address that names an event behind the middle opens the middle, and one that names a call opens the calls it is among", async () => {
  await open("event-middle");
  expect(strips()).toHaveLength(2);
  expect(row("event-e-board-commit1").getAttribute("aria-current")).toBe(
    "true",
  );
  expect(list().querySelectorAll("[aria-current=true]")).toHaveLength(1);
  cleanup();
  await open("event-call");
  expect(strips()).toHaveLength(2);
  expect(row("call-2-20").getAttribute("aria-current")).toBe("true");
  // All the calls of its turn are listed, not the last eight: it is one of the earlier ones.
  expect(rows().filter((id) => id.startsWith("call-2-"))).toHaveLength(38);
  expect(list().querySelectorAll("[aria-current=true]")).toHaveLength(1);
  // A person can shut the line again.
  await press("38 tool calls in turn 1");
  expect(rows().filter((id) => id.startsWith("call-2-"))).toEqual([]);
});

test("what can be done with a turn is icons with their names, and each does what its word did", async () => {
  const written = vi.fn((_text: string) => Promise.resolve());
  vi.stubGlobal("navigator", { clipboard: { writeText: written } });
  await open("visit");
  const actions = list().querySelector<HTMLElement>(
    '.ofs-activity-actions:has([aria-label^="Prompt of"])',
  );
  if (actions === null) throw new Error("no row of a turn");
  const buttons = within(actions).getAllByRole("button");
  expect(
    buttons.map((button) => [
      button.getAttribute("aria-label")?.replace(/ of .*/, ""),
      button.textContent,
    ]),
  ).toEqual([
    ["Prompt", ""],
    ["Reply", ""],
    ["Copy link", ""],
    ["View JSON", ""],
  ]);
  const [prompt, , link, json] = buttons;
  act(() => prompt?.focus());
  await pass();
  expect(within(actions).getByRole("tooltip").textContent).toBe("Prompt");
  for (const button of [prompt, json]) {
    expect(button?.getAttribute("aria-pressed")).toBe("false");
    if (button !== undefined) fireEvent.click(button);
    await pass();
    expect(button?.getAttribute("aria-pressed")).toBe("true");
  }
  if (link !== undefined) fireEvent.click(link);
  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(written.mock.calls[0]?.[0]).toMatch(/\/tasks\/t-\w+\/events\/e-/);
  expect(link?.getAttribute("aria-label")).toMatch(/^Copied of /);
  expect(within(actions).getByRole("status").textContent).toBe("Copied");
  vi.unstubAllGlobals();
});
