// @module-tag ordinary
/**
 * How far a task is in the states of its factory, on its page over the made-up server: the pill and
 * its list, the path under the states, and the rounds of a task that was opened again. With a real
 * page: `test/browser/next/task-states.test.ts`.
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
import { minutesAgo } from "../../data/made-up.ts";
import { madeUpStates } from "../../data/made-up-states.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import type { TaskDetailView } from "./seed-types.ts";

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Element.prototype, "scrollIntoView").mockReturnValue(undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const pass = () => act(() => vi.advanceTimersByTimeAsync(1000));

/** What a test says otherwise of a task; a field that is undefined is not in the answer. */
type Other = {
  [Field in keyof TaskDetailView]?: TaskDetailView[Field] | undefined;
};

/** The page of a made-up task, with what a test says otherwise of it. */
async function open(state: string, other?: Other) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { ask } = server.services;
  render(
    <Shell
      services={{
        ...server.services,
        ask: async (path, ...more) => {
          const reply = await ask(path, ...more);
          if (other === undefined || !/^\/api\/task\/[^/]+$/.test(path))
            return reply;
          const { now, task } = await reply.json();
          return new Response(
            JSON.stringify({ now, task: { ...task, ...other } }),
          );
        },
      }}
    />,
  );
  await act(() => import("./task.tsx"));
  await pass();
}

const line = () => document.querySelector(".ofs-record-page-marks");
const pill = () => line()?.firstElementChild;
const card = () => screen.getByRole("region", { name: "Stages" });
const inCard = (name: RegExp) => within(card()).getByRole("button", { name });
/** The rows that fold stages, each with whether it is open. */
const groups = () =>
  [...card().querySelectorAll(".ofs-path-group-head")].map(
    (head) =>
      `${head.textContent}${head.getAttribute("aria-expanded") === "true" ? " (open)" : ""}`,
  );
const openGroups = () => groups().filter((one) => one.endsWith("(open)"));
const steps = () =>
  [...card().querySelectorAll(".ofs-path-step")].map(
    (step) => step.textContent,
  );
/** The row of the review in the timeline, while it is there. */
const review = () =>
  [...document.querySelectorAll(".ofs-stages .ofs-stage-row")].find(
    (row) => row.querySelector(".ofs-stage-name")?.textContent === "Review",
  );
const press = async (button: Element) => {
  fireEvent.click(button);
  await pass();
};

test.each([
  ["states-queued", "Queued"],
  ["states-early", "Running"],
  ["states-running", "Running"],
  ["states-waiting", "Tested · Waiting on you"],
  ["states-failed-after", "Merged · Failed"],
  ["states-all", "Done"],
])("the pill of %s says %s", async (state, words) => {
  await open(state);
  expect(pill()?.textContent).toBe(words);
});

test("the facts say the state in the same words, without the list", async () => {
  await open("states-waiting");
  const status = document.querySelector("dd > :first-child");
  expect(status?.tagName).toBe("SPAN");
  expect(status?.textContent).toBe("Tested · Waiting on you");
});

test.each<[string, Partial<TaskDetailView>, string]>([
  [
    "a task held after its first state",
    { holds: [{ kind: "x", message: "y", since: minutesAgo(1) }] },
    "Tested · Held",
  ],
  [
    "one a person landed",
    { finishedByHand: { at: minutesAgo(2) } },
    "Tested · Finished by hand",
  ],
  ["one that failed", { status: "failed", openGates: [] }, "Tested · Failed"],
  [
    "one that ended before its marks came",
    {
      status: "completed",
      openGates: [],
      states: madeUpStates("ooo oo o-"),
    },
    "Merged · Completed",
  ],
  [
    "one whose route needed nothing of the last state",
    {
      status: "completed",
      openGates: [],
      states: madeUpStates("ooo oo nn"),
    },
    "Merged",
  ],
  [
    "one that reached every state and still waits",
    { states: madeUpStates("ooo oo oo") },
    "Done · Waiting on you",
  ],
])("%s says what happens after the state", async (_, other, words) => {
  await open("states-waiting", other);
  expect(pill()?.textContent).toBe(words);
});

test("the pill lists every state with its mark and count; Escape closes the list and the focus is on the pill", async () => {
  await open("states-waiting");
  const button = screen.getByRole("button", {
    name: "Tested · Waiting on you",
  });
  button.focus();
  await press(button);
  const list = screen.getByRole("dialog", { name: "States" });
  const lines = within(list).getAllByRole("listitem");
  expect(lines.map((one) => one.textContent)).toEqual([
    "Tested: reached, 3 of 3",
    "Merged: waiting on you, 0 of 2",
    "Done: not reached, 0 of 2",
  ]);
  expect(lines.every((one) => one.querySelector(".kit-mark-place"))).toBe(true);
  fireEvent.keyDown(document.activeElement ?? list, { key: "Escape" });
  await pass();
  expect(screen.queryByRole("dialog", { name: "States" })).toBeNull();
  expect(document.activeElement).toBe(button);
});

test("the path has a row for each state, only the one in progress open, and those before the first in one row", async () => {
  await open("states-waiting");
  expect(groups()).toEqual([
    "4 stages before Tested",
    "Tested: reached",
    "Merged: waiting on you, 0 of 2 (open)",
    "Done: not reached, 0 of 2",
  ]);
  expect(steps()).toEqual([
    expect.stringMatching(/^Approve merge: waits on a person here/),
    "Merge: ahead",
  ]);
  await press(inCard(/^Tested/));
  await press(inCard(/^Merged/));
  expect(steps().map((one) => one?.split(":")[0])).toEqual([
    "Unit tests",
    "Browser tests",
    "Review",
  ]);
  // The mark of a check that has not come is no stage: it opens nothing.
  await press(inCard(/^Done/));
  expect(steps()).toContain("Checks on main: ahead");
  expect(
    within(card()).queryByRole("button", { name: /^Checks on main/ }),
  ).toBeNull();
});

test("a stage under a state opens in the timeline; closed there, the focus is on the row that folds it", async () => {
  await open("states-waiting");
  await press(inCard(/^Tested/));
  expect(review()).toBeUndefined();
  await press(inCard(/^Review/));
  expect(review()).toBeDefined();
  expect(inCard(/^Review/).getAttribute("aria-expanded")).toBe("true");
  await press(inCard(/^Tested/));
  const fold = review()?.querySelector(".ofs-stage-fold");
  if (!fold) throw new Error("no row of the review");
  await press(fold);
  expect(review()).toBeUndefined();
  expect(document.activeElement).toBe(inCard(/^Tested/));
});

test("a stage that the row of the earlier ones brought back is shown as open under its state", async () => {
  await open("states-waiting");
  await press(inCard(/^Tested/));
  expect(inCard(/^Review/).getAttribute("aria-expanded")).toBe("false");
  const timeline = screen.getByRole("list", {
    name: "What happened, stage by stage",
  });
  await press(
    within(timeline).getByRole("button", { name: /earlier stages?$/ }),
  );
  expect(review()).toBeDefined();
  expect(inCard(/^Review/).getAttribute("aria-expanded")).toBe("true");
  await press(inCard(/^Review/));
  expect(review()).toBeUndefined();
});

test.each([
  ["states-early", "4 stages before Tested (open)"],
  ["states-failed-after", "Done: failed, 0 of 2 (open)"],
  ["states-one", "Tested: in progress, 1 of 3 (open)"],
  ["states-six", "Merged: waiting on you, 0 of 2 (open)"],
])("of %s only the row it is in is open", async (state, row) => {
  await open(state);
  expect(openGroups()).toEqual([row]);
});

test.each(["states-queued", "states-all"])(
  "%s is in no state, and none is open",
  async (state) => {
    await open(state);
    expect(groups().length).toBeGreaterThan(0);
    expect(openGroups()).toEqual([]);
  },
);

test("a check that failed after the task ended says why, under its state", async () => {
  await open("states-failed-after");
  expect(steps()).toEqual([
    "Checks on main: failed here2 of 214 failed",
    "In a release: ahead",
  ]);
});

test("a task in its second round says so, folds the first into one row, and says which check failed", async () => {
  await open("states-reopened");
  expect(line()?.textContent).toMatch(/^Running for 6m ?Round 2/);
  const first = screen.getByRole("button", { name: "Round 1" });
  expect(first.getAttribute("aria-expanded")).toBe("false");
  expect(first.closest(".ofs-line-fold")?.textContent).toBe(
    "Round 1Tested, merged",
  );
  await press(first);
  const came = [
    ...document.querySelectorAll(".ofs-line-fold-body .ofs-state-line"),
  ].map((one) => one.textContent);
  expect(came).toEqual([
    "Tested: reached, 3 of 3",
    "Merged: reached, 2 of 2",
    "Done: failed, 0 of 2",
    "Checks on main: failed, 2 of 214 failed",
  ]);
  const why = document.querySelector(".ofs-why-row");
  expect(why?.textContent).toMatch(/^Reopened Checks on main failed.*9m ago$/);
  expect(why?.querySelector("a")?.getAttribute("href")).toBe(
    "https://example.org/example-org/storefront/runs/7",
  );
});

test("of a third round the two before are in one row, and the person's comment says why", async () => {
  await open("states-third-round");
  expect(screen.getByRole("button", { name: "Rounds 1–2" })).toBeTruthy();
  expect(document.querySelector(".ofs-why-row")?.textContent).toBe(
    "Reopened Links into an exported note no longer open. 9m ago",
  );
});

test.each<[string, Other]>([
  ["a factory without states", { states: undefined }],
  ["a task from before its factory named any", { states: { states: [] } }],
])("%s: the page is as it was, with no empty place", async (_, states) => {
  const round = { round: 1, startedAt: minutesAgo(90) };
  await open("states-waiting", {
    ...states,
    rounds: [round, { ...round, round: 2, reason: "Again" }],
  });
  expect(pill()?.tagName).toBe("SPAN");
  expect(pill()?.textContent).toBe("Waiting on you for 4m");
  expect(line()?.textContent).not.toContain("Round");
  expect(groups()).toEqual([]);
  // The first stage, the current one and the one ahead, with a line that says how many are between.
  expect(steps()).toHaveLength(3);
  expect(inCard(/^6 more/)).toBeTruthy();
  expect(document.querySelector(".ofs-why-row, .ofs-state-line")).toBeNull();
});
