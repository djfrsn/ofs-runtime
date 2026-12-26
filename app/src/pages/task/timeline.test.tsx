/**
 * The timeline of a task's page over the made-up server: which stages it shows, which row is open,
 * and how the earlier ones are reached. The window it is in: `kit/follow-window.test.tsx`; with a
 * real page: `test/browser/next/task-window.test.ts`.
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
import { z } from "zod";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";

const scrolled = vi.fn();
const Answer = z.looseObject({ task: z.looseObject({}) });
interface Trigger {
  readonly kind: "trigger";
  readonly automation: string;
  readonly key: string;
  readonly loop?: string;
}

beforeEach(() => {
  vi.useFakeTimers();
  scrolled.mockReset();
  vi.stubGlobal("innerWidth", 1440);
  vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (
    this: Element,
  ) {
    scrolled(this.id);
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const pass = () => act(() => vi.advanceTimersByTimeAsync(1000));

/** The page of a state; `startedBy` in place of what started its task. */
async function open(state: string, search = "", startedBy?: Trigger) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { addresses } = server.services;
  addresses.go(addresses.current() + search);
  const ask = async (path: string) => {
    const answer = await server.services.ask(path);
    if (startedBy === undefined || !/^\/api\/task\/[^/]+$/.test(path))
      return answer;
    const { task, ...rest } = Answer.parse(await answer.json());
    return Response.json({ ...rest, task: { ...task, startedBy } });
  };
  render(<Shell services={{ ...server.services, ask }} />);
  await act(() => import("./task.tsx"));
  await pass();
  return server;
}

const timeline = () => screen.getByRole("region", { name: "Timeline" });
/** The stages in the timeline by their words, those that are open with a mark. */
const stages = () =>
  [...timeline().querySelectorAll(".ofs-stage-row")].map(
    (row) =>
      `${row.querySelector(".ofs-stage-name")?.textContent} ${
        row.querySelector(".ofs-stage-again")?.textContent.concat(" ") ?? ""
      }${
        row.querySelector(".ofs-stage-words")?.textContent
      }${row.querySelector('.ofs-stage-fold[aria-expanded="true"]') !== null ? ", open" : ""}`,
  );
/** Of every row that opens, whether it is open. */
const folds = () =>
  [...timeline().querySelectorAll(".ofs-line-fold")].map(
    (fold) => fold.getAttribute("data-open") === "true",
  );
const press = async (button: HTMLElement) => {
  fireEvent.click(button);
  await pass();
};
const step = (name: RegExp) =>
  within(screen.getByRole("region", { name: "Stages" })).getByRole("button", {
    name,
  });

test("after three rounds the page opens on the fourth alone, with its newest row open", async () => {
  await open("window-rounds");
  expect(stages()).toEqual(["Implement Visit 4 Running   12m"]);
  expect(folds().length).toBeGreaterThan(10);
  expect(folds().at(-1)).toBe(true);
  expect(folds().filter(Boolean)).toHaveLength(1);
});

test("an earlier stage opens from the path with its rows open, and closes from there", async () => {
  await open("window-rounds");
  await press(step(/more stages/));
  const review = step(/^Review/);
  await press(review);
  expect(stages()).toEqual([
    "Review Completed, open",
    "Review Visit 2 Completed, open",
    "Review Visit 3 Completed, open",
    "Implement Visit 4 Running   12m",
  ]);
  expect(timeline().querySelectorAll(".ofs-block")).toHaveLength(3);
  expect(scrolled.mock.calls).toEqual([["visit-3"]]);
  await press(review);
  expect(stages()).toEqual(["Implement Visit 4 Running   12m"]);
});

test("the stage the task is in is not taken away by closing it", async () => {
  await open("window-rounds");
  await press(step(/more stages/));
  const implement = step(/^Implement/);
  await press(implement);
  expect(stages()).toHaveLength(4);
  await press(implement);
  expect(stages()).toEqual(["Implement Visit 4 Running   12m"]);
});

test("a link to an earlier stage opens it and begins there, also when the page is open", async () => {
  const { services } = await open("window-rounds", "?open=3");
  expect(stages()).toEqual([
    "Review Completed, open",
    "Implement Visit 4 Running   12m",
  ]);
  expect(scrolled.mock.calls).toEqual([["visit-3"]]);
  const { addresses } = services;
  act(() => addresses.go(addresses.current().replace("open=3", "open=1")));
  await pass();
  expect(stages()[0]).toBe("Plan Completed, open");
  expect(scrolled.mock.calls.at(-1)).toEqual(["visit-1"]);
});

test("a link to a step that is no row of its own opens the one that names it", async () => {
  await open("path-sent-back", "?open=3");
  expect(scrolled.mock.calls).toEqual([["visit-2"]]);
});

test("a link to a stage the task never had opens on the current one", async () => {
  await open("window-rounds", "?open=40");
  expect(stages()).toHaveLength(1);
  expect(scrolled).not.toHaveBeenCalled();
});

const earlier = () =>
  within(timeline()).queryByRole("button", { name: /earlier stages?$/ });
/** What the row of the earlier stages says, and whether it is open. */
const rowSays = () => {
  const row = earlier();
  return row === null
    ? undefined
    : `${row.textContent}${row.getAttribute("aria-expanded") === "true" ? ", open" : ""}`;
};
async function pressEarlier() {
  const row = earlier();
  if (row === null) throw new Error("no row of the earlier stages");
  await press(row);
}
/** The row of a stage in the timeline; `at` of a repeated one. */
const stage = (name: RegExp, at = 0) => {
  const row = within(timeline()).getAllByRole("button", { name })[at];
  if (row === undefined) throw new Error("no such stage");
  return row;
};
const CURRENT = "Implement Visit 4 Running   12m";

test.each([1440, 390])(
  "%i wide, a row at the start brings the earlier stages back in order and closed, and takes them away",
  async (width) => {
    vi.stubGlobal("innerWidth", width);
    await open("window-rounds");
    expect(rowSays()).toBe("7 earlier stages");
    expect(within(timeline()).getAllByRole("button")[0]).toBe(earlier());
    expect(stages()).toEqual([CURRENT]);
    await pressEarlier();
    expect(rowSays()).toBe("7 earlier stages, open");
    const closed = [
      "Plan Completed",
      "Implement Completed",
      "Review Completed",
      "Implement Visit 2 Completed",
      "Review Visit 2 Completed",
      "Implement Visit 3 Completed",
      "Review Visit 3 Completed",
      CURRENT,
    ];
    const words = () => stages().map((row) => row.replace(/ in .*$/, ""));
    expect(words()).toEqual(closed);
    // Each opens by itself, and closes in its place.
    await press(stage(/^Review: /, 1));
    expect(stages().filter((row) => row.endsWith(", open"))).toHaveLength(1);
    expect(stages()[4]).toMatch(/^Review Visit 2 .*, open$/);
    await press(stage(/^Review: /, 1));
    expect(words()).toEqual(closed);
    await press(stage(/^Plan: /));
    await pressEarlier();
    expect(stages()).toEqual([CURRENT]);
    expect(rowSays()).toBe("7 earlier stages");
    // What was open when they were taken away is closed again.
    await pressEarlier();
    expect(words()).toEqual(closed);
  },
);

test("one stage before is said as one, and a task without has no such row", async () => {
  await open("path-scoping");
  expect(rowSays()).toBe("1 earlier stage");
  cleanup();
  await open("limited");
  expect(stages()).toHaveLength(1);
  expect(rowSays()).toBeUndefined();
});

test("the number is of the stages that are not shown, whether the path or the row brought them", async () => {
  await open("window-rounds");
  await press(step(/more stages/));
  const review = step(/^Review/);
  await press(review);
  expect(rowSays()).toBe("4 earlier stages");
  await pressEarlier();
  expect(rowSays()).toBe("7 earlier stages, open");
  expect(stages()).toHaveLength(8);
  // The path says of each that it is there, and takes it away.
  expect(step(/^Plan/).getAttribute("aria-expanded")).toBe("true");
  await press(review);
  expect(rowSays()).toBe("3 earlier stages");
  expect(stages()).toHaveLength(5);
  // One that the path brings back is one of all again: closed, it stays.
  await press(review);
  expect(rowSays()).toBe("7 earlier stages, open");
  await press(stage(/^Review: /));
  expect(stages()).toHaveLength(8);
  await press(review);
  await pressEarlier();
  expect(stages()).toHaveLength(8);
  await pressEarlier();
  expect(rowSays()).toBe("7 earlier stages");
  expect(review.getAttribute("aria-expanded")).toBe("false");
});

test("a link to an earlier stage opens it, and the row takes it away with the others", async () => {
  await open("window-rounds", "?open=3");
  expect(rowSays()).toBe("6 earlier stages");
  await pressEarlier();
  expect(stages().filter((row) => row.endsWith(", open"))).toHaveLength(1);
  await pressEarlier();
  expect(stages()).toEqual([CURRENT]);
});

test("once the path brought back every earlier stage there is no such row", async () => {
  await open("path-scoping");
  await press(step(/^Plan/));
  expect(stages()).toHaveLength(2);
  expect(rowSays()).toBeUndefined();
});

test("the request is one line under the name, outside the timeline, and opens in full", async () => {
  await open("window-rounds");
  const line = screen.getByRole("button", { name: /^Request / });
  expect(timeline().contains(line)).toBe(false);
  expect(screen.queryByText("Rules for this work:")).toBeNull();
  await press(line);
  const whole = screen.getByRole("region", { name: "The whole request" });
  expect(within(whole).getAllByRole("listitem")).toHaveLength(4);
});

test.each([
  [{ key: "issue 214" }, "Request from the automation", "nightlyissue 214"],
  [
    { key: "p-0a1b2c3d-0a1b2c3d4e5f", loop: "problems" },
    "Request from the loop",
    "nightlyfound in the log",
  ],
])(
  "the line of a request no person wrote says what asked, and the whole what for: %o",
  async (start, label, from) => {
    await open("window-rounds", "", {
      kind: "trigger",
      automation: "nightly",
      ...start,
    });
    await press(screen.getByRole("button", { name: new RegExp(`^${label} `) }));
    const whole = screen.getByRole("region", { name: "The whole request" });
    expect(whole.querySelector("p")?.textContent).toBe(from);
  },
);

test("who scrolled up keeps the row they read as it was while three come, and the button leads on", async () => {
  await open("window-rounds");
  const area = timeline();
  vi.spyOn(area, "scrollHeight", "get").mockReturnValue(2000);
  vi.spyOn(area, "clientHeight", "get").mockReturnValue(400);
  // No row has a place here: each of them is as far under the start of the window.
  vi.spyOn(area, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, -5000, 9, 400),
  );
  area.scrollTop = 300;
  fireEvent.scroll(area);
  const before = folds();
  fireEvent.change(screen.getByRole("textbox", { name: /^Message to/ }), {
    target: { value: "Go on" },
  });
  await press(screen.getByRole("button", { name: "Send the message" }));
  expect(area.scrollTop).toBe(300);
  expect(folds()).toEqual([...before, false, false, false]);
  const button = screen.getByRole("button", { name: /^3 new/ });
  vi.spyOn(area, "scrollTo").mockImplementation(() => {
    area.scrollTop = 1600;
    fireEvent.scroll(area);
  });
  await press(button);
  expect(screen.queryByRole("button", { name: /the newest$/ })).toBeNull();
  // Back at the end the newest of them is open, and what was open is closed.
  expect(folds().at(-1)).toBe(true);
  expect(folds().filter(Boolean)).toHaveLength(1);
});
