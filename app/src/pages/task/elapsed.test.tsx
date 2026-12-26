// @module-tag ordinary
/**
 * Elapsed time on the page of a task, over the made-up server: the section in the card of the stages,
 * the waterfall it puts in place of the timeline, and the way back. How it looks, and what needs the
 * room of a window: `test/browser/next/elapsed.test.ts`.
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

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Opens a state; `then` is what becomes of the server's times from now on, told by its stream. */
async function open(state: string) {
  const server = seededServer(`task/elapsed-${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  let now: ((times: string) => string) | undefined;
  const { ask } = server.services;
  const services = {
    ...server.services,
    ask: async (path: string) => {
      const answer = await ask(path);
      return now !== undefined && path.endsWith("/elapsed")
        ? new Response(now(await answer.text()))
        : answer;
    },
  };
  render(<Shell services={services} />);
  await act(() => import("./task.tsx"));
  await pass();
  return async (then: (times: string) => string) => {
    now = then;
    server.breakStream();
    server.returnStream();
    await pass();
  };
}

const press = async (part: HTMLElement) => {
  fireEvent.click(part);
  await pass(0);
};

const card = () => within(screen.getByRole("region", { name: "Stages" }));
const steps = () =>
  [...document.querySelectorAll(".ofs-path-step")].map((step) => [
    step.firstElementChild?.nextElementSibling?.textContent,
    step.querySelector(".ofs-path-time")?.textContent,
  ]);
const head = () => card().getByRole("button", { name: /^Elapsed time/ });
const areas = () =>
  within(card().getByRole("group", { name: "Elapsed time by kind" }));
const area = (name: RegExp) => areas().getByRole("button", { name });
const line = (row: Element | null) =>
  [...(row?.children ?? [])]
    .map((part) => part.textContent)
    .filter((text) => text !== "")
    .join(" ");
const lines = (group: string) =>
  [
    ...card()
      .getByRole("group", { name: group })
      .querySelectorAll(".ofs-time-line"),
  ].map(line);

/** The one part of the page a selector names. */
function the(selector: string): HTMLElement {
  const found = document.querySelector<HTMLElement>(selector);
  if (found === null) throw new Error(`nothing is ${selector}`);
  return found;
}

const strip = () => document.querySelector(".ofs-fall-strip");
const stripText = () => strip()?.getAttribute("aria-label");
const timeline = () =>
  screen.queryByRole("list", { name: "What happened, stage by stage" });
/** The rows of the waterfall: the name with what stands by it, and the time. */
const rows = () =>
  [...document.querySelectorAll(".ofs-fall > li > .ofs-fall-row")].map(
    (row) => [
      row.querySelector(".ofs-fall-name > code")?.textContent ??
        row.querySelector(".ofs-fall-name")?.textContent,
      row.querySelector(".ofs-fall-time")?.textContent,
    ],
  );
const row = (name: RegExp) =>
  within(the(".ofs-fall")).getByRole("button", { name });
/** The kinds that are drawn in the rows. */
const drawn = () =>
  new Set(
    [...document.querySelectorAll(".ofs-fall-track > [data-time]")].map(
      (piece) => piece.getAttribute("data-time"),
    ),
  );

/** How much of the axis the pieces of a stage take. */
const widthOf = (name: string) =>
  [...document.querySelectorAll<HTMLElement>(".ofs-fall > li")]
    .filter((one) => one.querySelector("code")?.textContent === name)
    .flatMap((one) => [
      ...one.querySelectorAll<HTMLElement>(
        ".ofs-fall-row > .ofs-fall-track > [data-time]",
      ),
    ])
    .reduce((sum, piece) => sum + Number.parseFloat(piece.style.width), 0);

/** `2h 10m 3s` in seconds. */
const seconds = (text: string | null | undefined) =>
  [...(text ?? "").matchAll(/(\d+)([hms])/g)].reduce(
    (sum, [, count, unit]) =>
      sum + Number(count) * (unit === "h" ? 3600 : unit === "m" ? 60 : 1),
    0,
  );
const total = (texts: readonly (string | null | undefined)[]) =>
  texts.reduce((sum, text) => sum + seconds(text), 0);

test("closed: the first and the current stage with their times, how many are between, and one bar with the total", async () => {
  await open("completed");
  expect(steps()).toEqual([
    ["Implement", "1h 24m 12s"],
    ["Land", "15m 41s"],
  ]);
  expect(
    card().getByRole("button", { name: /^Implement/ }).textContent,
  ).toContain("×2");
  expect(document.querySelector(".ofs-path-rest")?.textContent).toBe(
    "8 more stages",
  );
  expect(head().getAttribute("aria-expanded")).toBe("false");
  expect(line(head())).toBe("Elapsed time 2h 10m 10s");
  expect(
    areas()
      .getAllByRole("button")
      .map((one) => one.getAttribute("aria-label")),
  ).toEqual([
    "Checks, 38m 17s",
    "Commands, 21m 13s",
    "Thinking, 15m 25s",
    "Machine wait, 19m 43s",
    "GitHub wait, 27m 10s",
    "Approval, 7m 43s",
    "Setup, 39s",
  ]);
  // Nothing else.
  expect(card().queryByText("Work")).toBeNull();
  expect(card().queryByText("Started")).toBeNull();
});

test("opened: when it started and finished, each kind under its group, the setup and the longest stage, which add up", async () => {
  await open("completed");
  await press(head());
  expect(head().getAttribute("aria-expanded")).toBe("true");
  expect(card().getByText("Started").parentElement?.textContent).toBe(
    "Started 8:19 AM",
  );
  expect(card().getByText("Finished").parentElement?.textContent).toBe(
    "Finished 10:30 AM",
  );
  const work = lines("Work");
  const waiting = lines("Waiting");
  const setup = lines("Setup");
  expect(work.map((text) => text.replace(/ \d.*/, ""))).toEqual([
    "Work",
    "Checks",
    "Commands",
    "Thinking",
  ]);
  expect(waiting.map((text) => text.replace(/ \d.*/, ""))).toEqual([
    "Waiting",
    "GitHub wait",
    "Machine wait",
    "Approval",
  ]);
  for (const [whole, ...parts] of [work, waiting])
    expect(total(parts)).toBe(seconds(whole));
  expect(total([work[0], waiting[0], ...setup])).toBe(seconds("2h 10m 10s"));
  expect(card().getByText("Longest stage")).toBeTruthy();
  const longest = document.querySelector("[data-longest] button");
  expect(line(longest)).toBe("Implement 1h 24m 12s");
});

test("one that goes on says when it started, with the date when that was not today, and no end", async () => {
  await open("running");
  await press(head());
  expect(card().getByText("Started").parentElement?.textContent).toBe(
    "Started 9:09 AM",
  );
  expect(card().queryByText("Finished")).toBeNull();
  cleanup();
  await open("failed");
  await press(head());
  expect(card().getByText("Started").parentElement?.textContent).toBe(
    "Started Jan 11, 10:50 PM",
  );
  expect(card().getByText("Finished").parentElement?.textContent).toBe(
    "Finished Jan 12, 10:42 AM",
  );
});

test("a press on an area, also from Evidence: the timeline with only that kind in colour, and one row for the stages without it", async () => {
  await open("completed");
  await press(head());
  await press(screen.getByRole("tab", { name: /^Evidence/ }));
  expect(
    screen
      .getByRole("tab", { name: /^Evidence/ })
      .getAttribute("aria-selected"),
  ).toBe("true");
  await press(area(/^Checks/));
  expect(
    screen.getByRole("tab", { name: "Timeline" }).getAttribute("aria-selected"),
  ).toBe("true");
  expect(head().getAttribute("aria-expanded")).toBe("false");
  expect(stripText()).toBe("Checks, 38m 17s");
  expect(document.activeElement).toBe(strip());
  expect(timeline()).toBeNull();
  expect(rows()).toEqual([
    ["Implement", "28m 41s"],
    ["Implement", "8m 10s"],
    ["Deliver", "1m 26s"],
    ["12 other stages", undefined],
  ]);
  expect(total(rows().map(([, time]) => time))).toBe(seconds("38m 17s"));
  expect(drawn()).toEqual(new Set(["rest", "checks"]));
  // The other areas fade.
  expect(area(/^Checks/).getAttribute("aria-pressed")).toBe("true");
  expect(area(/^Checks/).hasAttribute("data-faded")).toBe(false);
  expect(area(/^Commands/).hasAttribute("data-faded")).toBe(true);
});

test("a row of the opened list does what the area does", async () => {
  await open("completed");
  await press(head());
  await press(card().getByRole("button", { name: "GitHub wait 27m 10s" }));
  expect(stripText()).toMatch(/^GitHub wait/);
  expect(head().getAttribute("aria-expanded")).toBe("false");
});

test.each([
  ["the area again", () => area(/^Checks/)],
  ["its ×", () => screen.getByRole("button", { name: "Show all areas" })],
  ["the row of the other stages", () => row(/other stages$/)],
])(
  "cleared by %s: all kinds of all stages, and those that were open stay open",
  async (_, clears) => {
    await open("completed");
    await press(area(/^Checks/));
    await press(row(/Implement.*3 attempts/));
    expect(document.querySelectorAll(".ofs-fall-attempts > li")).toHaveLength(
      3,
    );
    await press(clears());
    expect(stripText()).toBe("Elapsed time, 2h 10m 10s");
    expect(document.querySelectorAll(".ofs-fall-attempts > li")).toHaveLength(
      3,
    );
    expect(drawn().has("rest")).toBe(false);
    expect(drawn().size).toBeGreaterThan(4);
    expect(document.querySelector("[data-faded]")).toBeNull();
    // Every stage, those under 2 s as one row, and together the task's time.
    expect(rows().at(-1)?.[0]).toBe("3 stages under 2s");
    expect(total(rows().map(([, time]) => time))).toBe(seconds("2h 10m 10s"));
    await press(screen.getByRole("button", { name: "Close" }));
    expect(strip()).toBeNull();
    expect(timeline()).not.toBeNull();
  },
);

test("a stage that was open in the timeline is open in the waterfall, and still in the timeline after it", async () => {
  await open("completed");
  await press(card().getByRole("button", { name: /^Implement/ }));
  await press(area(/^Checks/));
  expect(row(/Implement.*3 attempts/).getAttribute("aria-expanded")).toBe(
    "true",
  );
  await press(area(/^Checks/));
  await press(screen.getByRole("button", { name: "Close" }));
  expect(
    card()
      .getByRole("button", { name: /^Implement/ })
      .getAttribute("aria-expanded"),
  ).toBe("true");
});

test("a press on a stage opens every visit in the timeline, with its bar and its attempts, whose times add up", async () => {
  await open("completed");
  await press(area(/^Checks/));
  await press(card().getByRole("button", { name: /^Implement/ }));
  expect(strip()).toBeNull();
  const times = screen.getAllByRole("listitem", {
    name: "Time of Implement",
  });
  expect(times).toHaveLength(2);
  expect(
    total(
      [...(times[0]?.querySelectorAll("b") ?? [])].map(
        (one) => one.textContent,
      ),
    ),
  ).toBe(seconds("1h 9m 43s"));
  // The line over the stage says how long it took, and its row does not say it again.
  expect(timeline()?.textContent).toContain("Worked for 1h 9m 43s");
  expect(timeline()?.textContent).not.toContain("Completed in 1h 9m 43s");
  const took = [...document.querySelectorAll(".ofs-stage-attempt-took")].map(
    (one) => one.textContent,
  );
  expect(took).toEqual(["22m 19s", "20m 49s", "26m 35s"]);
  expect(total(took)).toBe(seconds("1h 9m 43s"));
  const second = screen.getByRole("button", { name: /^Attempt 2/ });
  await press(second);
  expect(
    total(
      [
        ...(second.parentElement?.querySelectorAll(".ofs-time-kinds b") ?? []),
      ].map((one) => one.textContent),
    ),
  ).toBe(seconds("20m 49s"));
});

test("the longest stage opens in the timeline, and the section closes", async () => {
  await open("completed");
  await press(head());
  await press(the("[data-longest] button"));
  expect(head().getAttribute("aria-expanded")).toBe("false");
  expect(
    card()
      .getByRole("button", { name: /^Implement/ })
      .getAttribute("aria-expanded"),
  ).toBe("true");
});

test("while a task runs the last part and the totals grow, and what is chosen and open stays", async () => {
  await open("running");
  await press(area(/^Checks/));
  await press(row(/Implement.*3 attempts/));
  const before = {
    strip: seconds(stripText()),
    rows: rows(),
    head: seconds(line(head())),
    steps: steps(),
  };
  await pass(30_000);
  expect(seconds(stripText())).toBe(before.strip + 30);
  expect(seconds(line(head()))).toBe(before.head + 30);
  const [first, last, ...others] = rows();
  expect(first).toEqual(before.rows[0]);
  expect(seconds(last?.[1])).toBe(seconds(before.rows[1]?.[1]) + 30);
  expect(others).toEqual(before.rows.slice(2));
  expect(seconds(steps().at(-1)?.[1])).toBe(
    seconds(before.steps.at(-1)?.[1]) + 30,
  );
  expect(row(/Implement.*3 attempts/).getAttribute("aria-expanded")).toBe(
    "true",
  );
  expect(area(/^Checks/).getAttribute("aria-pressed")).toBe("true");
});

test("an approval that goes on is counted on its row", async () => {
  await open("waiting");
  const said = () =>
    timeline()?.textContent?.match(/Waiting on you · ([\dhms ]+s)/)?.[1];
  const before = seconds(said());
  expect(before).toBeGreaterThanOrEqual(460);
  await pass(10_000);
  // The first look was up to a second after the last count.
  expect(seconds(said()) - before).toBeGreaterThanOrEqual(10);
});

test("an approval of hours is drawn with a cut, and what is beside it has the room", async () => {
  await open("long-approval");
  await press(area(/^Approval/));
  await press(area(/^Approval/));
  const cut = [...document.querySelectorAll(".ofs-fall > li")].filter((one) =>
    one.querySelector(".ofs-fall-cut"),
  );
  expect(cut.map((one) => one.querySelector("code")?.textContent)).toEqual([
    "Ship",
  ]);
  // 17 minutes of 9 hours would be 3 shares.
  expect(widthOf("Implement")).toBeGreaterThan(40);
  expect(widthOf("Review")).toBeGreaterThan(15);
});

test("the time of an older task that cannot be split is said as that", async () => {
  await open("older");
  await press(head());
  expect(lines("Work").map((text) => text.replace(/ \d.*/, ""))).toEqual([
    "Work",
    "Agent, not split",
    "Checks",
  ]);
  expect(
    areas().getByRole("button", { name: "Agent, not split, 23m 49s" }),
  ).toBeTruthy();
  await press(area(/^Agent/));
  expect(total(rows().map(([, time]) => time))).toBe(seconds("23m 49s"));
});

test("the chosen kind is gone at a later read, its time split into others: all kinds are shown", async () => {
  const then = await open("older");
  await press(area(/^Agent/));
  expect(stripText()).toBe("Agent, not split, 23m 49s");
  const before = seconds(line(head()));
  await then((times) => times.replaceAll('"agent"', '"thinking"'));
  expect(areas().queryByRole("button", { name: /^Agent/ })).toBeNull();
  expect(seconds(stripText())).toBe(before);
  expect(total(rows().map(([, time]) => time))).toBe(before);
  expect(rows().map(([name]) => name)).toContain("Ship");
  expect(document.querySelector("[data-faded]")).toBeNull();
  // The choice is over: time of that kind that comes later does not bring it back.
  await then((times) => times);
  expect(area(/^Agent/).getAttribute("aria-pressed")).toBe("false");
  expect(seconds(stripText())).toBe(before);
});

test("a stage that was tried again after a retry has one row for each number, which add up to it", async () => {
  const then = await open("completed");
  // A retry counts its attempts from 1 again, in the same visit.
  await then((times) => times.replace('"attempt":3', '"attempt":1'));
  await press(area(/^Checks/));
  await press(row(/Implement.*2 attempts/));
  const tries = [...document.querySelectorAll(".ofs-fall-attempts > li")];
  expect(
    tries.map((one) => one.querySelector(".ofs-fall-time")?.textContent),
  ).toEqual(["17m 57s", "10m 44s"]);
  expect(rows()[0]?.[1]).toBe("28m 41s");
});

test("a server that does not say the times: no Elapsed time, and the stages without theirs", async () => {
  const server = seededServer("task/complete");
  if (server === undefined) throw new Error("no such state");
  render(<Shell services={server.services} />);
  await act(() => import("./task.tsx"));
  await pass();
  expect(card().queryByRole("button", { name: /^Elapsed time/ })).toBeNull();
  expect(document.querySelector(".ofs-path-time")).toBeNull();
});
