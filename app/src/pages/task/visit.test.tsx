/** What a visit of a task says in depth, over the made-up server; its look: `test/browser/next/`. */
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
import { kindsAsked } from "./activity.tsx";
import { event, said } from "./event-said.ts";
import {
  clockText,
  KNOWN_TYPES,
  rowOf,
  sizeText,
  unknownText,
} from "./event-words.ts";
import { readAddress, taskAddress } from "../../shell/address.ts";
import { readTaskPlace, taskPlaceAddress } from "./place.ts";
import { DEPTH } from "./seed-visit-depth.ts";
import { nearLimit } from "./visit-side.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Opens a made-up state; `depth` is what the server answers for a visit in depth in place of its own. */
async function open(state: string, stage?: number, depth?: typeof DEPTH) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { ask } = server.services;
  const answer = (path: string) =>
    depth !== undefined && /\/visit\/\d+$/.test(path)
      ? Promise.resolve(new Response(JSON.stringify(depth)))
      : ask(path);
  render(<Shell services={{ ...server.services, ask: answer }} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await act(() => import("./visit.tsx"));
  await pass();
  if (stage !== undefined) {
    const { addresses } = server.services;
    act(() => addresses.go(`${addresses.current()}?stage=${stage}`));
  }
  await pass();
  return server;
}

/** What each row of the activity is known by, in the order they are drawn. */
const rows = () =>
  [
    ...screen
      .getByRole("list", { name: "The events, oldest first" })
      .querySelectorAll(":scope > li"),
  ].map((row) => row.id || row.className);

const head = () =>
  document.querySelector(".ofs-activity-head")?.textContent ?? "";

/** What the visit came to, as the card under its name says it. */
const summary = () =>
  screen.getByRole("region", { name: "Summary" }).textContent;

/** Opens the runtime's log of the visit: its row is closed at first, as every row is. */
async function openActivity() {
  fireEvent.click(screen.getByRole("button", { name: "Activity" }));
  await pass();
  await pass();
}

test("every kind of event the page knows has words, whatever it carries", () => {
  expect(KNOWN_TYPES.length).toBeGreaterThan(40);
  for (const type of KNOWN_TYPES) {
    expect(said(type), type).not.toBe("");
    // A payload that is not what its kind should carry is no reason to leave the row out.
    expect(
      said(type, { name: 4, usage: "no", paths: 7, options: {}, attempt: [] }),
      type,
    ).not.toBe("");
  }
});

test("a text an event carries by reference is offered, with its size, and never drawn from the list", () => {
  const row = rowOf(
    event("check.ran", {
      name: "npm test",
      passed: true,
      output: {
        sha256: "ab",
        size: 4096,
        blob: true,
        preview: "",
        $text: true,
      },
    }),
  );
  expect(row?.texts).toEqual([
    expect.objectContaining({ path: "payload.output", size: 4096 }),
  ]);
  expect(sizeText(4096)).toBe("4 KB");
  expect(sizeText(120)).toBe("120 B");
});

test("an event of a kind the page does not know has no words and is shown as sent", () => {
  const unknown = event("x-review-bot.sampled", { sample: 0.2 });
  expect(rowOf(unknown)).toBeUndefined();
  expect(JSON.parse(unknownText(unknown))).toEqual({
    type: "x-review-bot.sampled",
    stage: "implement",
    worker: "lifecycle-worker",
    payload: { sample: 0.2 },
  });
  // A name every object has is no kind of event.
  expect(rowOf(event("constructor"))).toBeUndefined();
  expect(rowOf(event("toString"))).toBeUndefined();
});

test("the kinds asked of the server: none for all of them, and the runtime's own steps only when they are wanted", () => {
  expect(kindsAsked("all", false)).toEqual([]);
  expect(kindsAsked("checks", false)).toEqual(["checks"]);
  expect(kindsAsked("checks", true)).toEqual(["checks"]);
  expect(kindsAsked("all", true)).toContain("runtime");
  expect(kindsAsked("all", true)).toHaveLength(8);
  expect(kindsAsked("no-such-kind", false)).toEqual([]);
});

test("the place of a visit is read from the address and written to it", () => {
  expect(readTaskPlace("/shop/tasks/t-1?stage=4").stage).toBe(4);
  expect(readTaskPlace("/shop/tasks/t-1?stage=0").stage).toBeUndefined();
  expect(readTaskPlace("/shop/tasks/t-1?stage=4x").stage).toBeUndefined();
  expect(readTaskPlace("/shop/tasks/t-1?stage=-1").stage).toBeUndefined();
  expect(readTaskPlace("/shop/tasks/t-1").stage).toBeUndefined();
  expect(readTaskPlace("/shop/tasks/t-1?stage=4").conversations).toEqual([]);
  expect(
    readTaskPlace("/shop/tasks/t-1?stage=4&conversation=open").conversations,
  ).toEqual([1]);
  expect(taskPlaceAddress("shop", "t-1", { stage: 4 })).toMatch(
    /\/tasks\/t-1\?stage=4$/,
  );
  expect(
    taskPlaceAddress("shop", "t-1", { stage: 4, conversations: [1] }),
  ).toMatch(/\/tasks\/t-1\?stage=4&conversation=open$/);
});

test("a time that is none stays as it was written", () => {
  expect(clockText("not a time")).toBe("not a time");
});

test.each([
  [1, 1, true],
  [1, 4, false],
  [2, 4, false],
  [3, 4, true],
  [4, 4, true],
  [2, 3, true],
  [1, 2, true],
  [2, 2, true],
  [9, undefined, false],
])("visit %i of at most %s says its number: %s", (visit, most, says) => {
  expect(nearLimit(visit, most)).toBe(says);
});

test("a stage is named as a person reads it, with its identifier behind the name", async () => {
  await open("command-ran", 2);
  const names = within(screen.getByRole("main")).getAllByText("Unit tests");
  expect(
    names.map((one) => one.closest("[title]")?.getAttribute("title")),
  ).toContain("unit-tests");
  expect(screen.queryByText("unit-tests")).toBeNull();
  const step = screen
    .getByRole("navigation", { name: "Where you are" })
    .querySelector("[aria-current]");
  expect(step?.textContent).toBe("Unit tests");
  expect(step?.getAttribute("title")).toBe("unit-tests");
});

/** What the facts beside a visit are of. */
const labels = () => screen.getAllByRole("term").map((one) => one.textContent);

test("a step that no agent worked in names no model and no cost, and one that an agent worked in does", async () => {
  await open("command-ran", 2);
  expect(labels()).toContain("Started");
  expect(labels()).not.toContain("Attempt");
  expect(summary()).toBe("npm test succeeded · exit 0 · 38s");
  cleanup();
  await open("command-ran", 1);
  expect(summary()).toContain("$0.96");
});

test.each([
  ["edge", false],
  ["gate", false],
  ["stage", true],
])(
  "a turn of the kind %s in a command's visit says what it cost: %s",
  async (kind, costs) => {
    const depth = { ...DEPTH, n: 2, stage: "unit-tests" };
    await open("command-ran", 2, { ...depth, turns: [{ kind, attempt: 1 }] });
    // The turn is there: what is read is the answer given here.
    expect(screen.getByRole("main").textContent).toContain("Turns1");
    expect(/cost/i.test(summary())).toBe(costs);
  },
);

test("the activity of a visit: how it began and ended, and an event nobody knows", async () => {
  await open("visit");
  await openActivity();
  expect(head()).toBe("Runtime steps");
  // How it began, what lies between as one button, and what is newest.
  expect(rows()).toEqual([
    "event-e-implement-2",
    "turn-5",
    "ofs-middle",
    "event-e-commit2",
    "event-e-implement-28",
    "event-e-unknown1",
    "turn-30",
    "event-e-implement-32",
    "event-e-implement-33",
  ]);
  expect(document.getElementById("turn-5")?.textContent).toMatch(
    /Agent turn 1 · Implement: toggle, flag and settings copy.*7 tool calls · 3m 27s$/,
  );
  expect(document.getElementById("turn-30")?.textContent).toContain(
    "Agent turn 3 · picks an edge",
  );
  // The event of a kind nobody knows is a row like the others, with its type and what it carries.
  const unknown = document.getElementById("event-e-unknown1");
  expect(unknown?.textContent).toContain("x-review-bot.sampled");
  expect(unknown?.textContent).toContain("unknown event kind, shown as sent");
  expect(unknown?.querySelector("pre")?.textContent).toContain(
    '"picked": true',
  );
});

test("the address of a refused request opens its visit and the calls it is among, with its row marked", async () => {
  await open("event");
  const row = document.getElementById("call-5-7");
  expect(row?.getAttribute("aria-current")).toBe("true");
  expect(row?.textContent).toContain(
    "Denied Run npm install @example/push-notifications",
  );
  expect(
    document.querySelectorAll("[aria-current=true].ofs-activity-row"),
  ).toHaveLength(1);
});

test("an event that is not there says so, with a way back", async () => {
  await open("event-missing");
  const main = screen.getByRole("main");
  expect(main.textContent).toMatch(/no such event|not there|no event/i);
  expect(within(main).getAllByRole("link").length).toBeGreaterThan(0);
});

test("a server without the visit's own read still draws the visit, and says what is missing", async () => {
  await open("visit-old-server");
  const main = screen.getByRole("main");
  expect(main.textContent).toContain("Implement");
  expect(main.textContent).toMatch(/not (available|kept)/i);
});

test("the events stay when the list is switched to all of the task's and back", async () => {
  await open("visit");
  await openActivity();
  const inVisit = rows();
  fireEvent.click(
    screen.getByRole("button", { name: "All events of this task" }),
  );
  await pass();
  await pass();
  // The events of every visit: the newest are those of the review.
  expect(rows().at(-1)).toBe("event-e-review-9");
  expect(screen.getByRole("main").textContent).not.toMatch(/Not available/);
  const own = screen.getByRole("button", { name: "This visit of Implement" });
  expect(own.getAttribute("title")).toBe("implement");
  fireEvent.click(own);
  await pass();
  await pass();
  expect(rows()).toEqual(inVisit);
  expect(screen.getByRole("main").textContent).not.toMatch(/Not available/);
});

test("the address of an event of the runtime's own switches its kind on, so its row is there", async () => {
  await open("event-runtime");
  const row = document.getElementById("event-e-step1");
  expect(row?.getAttribute("aria-current")).toBe("true");
  expect(
    screen.getByRole<HTMLInputElement>("switch", { name: "Runtime steps" })
      .checked,
  ).toBe(true);
  expect(rows()[0]).toBe("event-e-implement-1");
});

test("the address of an event of no visit lists all the task's events, with its row marked", async () => {
  await open("event-no-visit");
  expect(
    document.getElementById("call-5-7")?.getAttribute("aria-current"),
  ).toBe("true");
  expect(screen.queryByRole("button", { name: /This visit of/ })).toBeNull();
});

test("the link of an event is an address that names the same event", () => {
  const address = taskAddress("shop", "t-1", "e-denied1");
  expect(readAddress(address)).toMatchObject({
    kind: "page",
    task: "t-1",
    event: "e-denied1",
  });
});

test.each([
  ["completed", 1, /^Completed in 1h 9m 43s$/],
  ["running", 6, /^Running for \d+m \d+s$/],
])(
  "a visit says how it stands and how long it took so far, as its row in the timeline does: %s",
  async (state, visit, words) => {
    await open(`elapsed-${state}`, visit);
    expect(document.querySelector(".ofs-visit-state")?.textContent).toMatch(
      words,
    );
  },
);
