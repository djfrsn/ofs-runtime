// @module-tag ordinary
/** The line under a task's title: its state with the only time, who started it, its ticket. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { TaskStartView } from "../../../../src/ui/server/api-types.ts";
import { minutesAgo } from "../../data/made-up.ts";
import { seededServer } from "../../shell/seed.ts";
import { cardsFor } from "../tasks/columns.ts";
import { NO_FILTERS } from "../tasks/filters.ts";
import { listOf } from "../tasks/model.ts";
import { Shell } from "../../shell/shell.tsx";
import { readTaskAnswer, type TaskData } from "./reads.ts";
import { STATES, taskPath } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The page of a made-up task, with what a test says otherwise of it. */
async function open(state: keyof typeof STATES, other: Partial<TaskData> = {}) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { at, answers } = STATES[state];
  const path = taskPath(at.slice("tasks/".length));
  const { now, task } = readTaskAnswer(answers.get(path));
  const { ask } = server.services;
  const changed = JSON.stringify({
    now,
    task: { ...task, rework: 0, ...other },
  });
  render(
    <Shell
      services={{
        ...server.services,
        ask: async (asked) =>
          asked === path ? new Response(changed) : ask(asked),
      }}
    />,
  );
  await act(() => import("./task.tsx"));
  await pass();
  return server.services;
}

function line(): HTMLElement {
  const found = document.querySelector<HTMLElement>(".ofs-record-page-marks");
  if (found === null) throw new Error("no line under the title");
  return found;
}
const state = () => line().firstElementChild?.textContent;
const chip = () => {
  const found = line().querySelector<HTMLElement>(".ofs-starter");
  if (found === null) throw new Error("no chip");
  return found;
};

test("a running task says since when it runs, goes on by itself, and the line has no other time", async () => {
  await open("running", { runSince: minutesAgo(92) });
  const parts = [...line().children].map((part) => part.textContent);
  expect(parts.filter((words) => words !== "")).toEqual([
    "Running for 1h 32m",
    "Person: sam",
    "X-search-index",
    "PauseCancel task",
  ]);
  await pass(60_000);
  expect(state()).toBe("Running for 1h 33m");
});

test("the time is right also after a visit of a stage was looked at", async () => {
  const { addresses } = await open("running", { runSince: minutesAgo(92) });
  const page = addresses.current();
  await act(() => import("./visit.tsx"));
  act(() => addresses.go(`${page}?stage=1`));
  await pass(120_000);
  expect(document.querySelector(".ofs-record-page-marks")).toBeNull();
  act(() => addresses.go(page));
  await pass();
  expect(state()).toBe("Running for 1h 34m");
});

test("a task that waits on a person says since when that wait is on", async () => {
  await open("waiting");
  expect(state()).toBe("Waiting on you for 12m");
});

test.each([
  ["complete", "Completed 4m ago"],
  ["failed", "Failed 9m ago"],
  ["cancelled", "Cancelled 20m ago"],
  ["queued", "Queued for 3m"],
] as const)("%s: %s", async (name, words) => {
  await open(name);
  expect(state()).toBe(words);
});

test("AC3, AC5: a task that waits to run again says what it waits for, and never that it runs", async () => {
  await open("running", {
    status: "waiting_retry",
    doing: { kind: "pull-checks", since: minutesAgo(3) },
  });
  expect(state()).toBe("Waiting for GitHub checks · 3m");
  cleanup();
  // A run that only looks whether it may go on has the status of one that runs.
  await open("running", {
    status: "running",
    doing: {
      kind: "land-wait",
      since: minutesAgo(3),
      note: "in the merge queue",
    },
  });
  expect(state()).toBe("Waiting for landing slot · 3m");
  expect(line().firstElementChild?.getAttribute("title")).toBe(
    "In the merge queue",
  );
  cleanup();
  await open("running", {
    status: "waiting_retry",
    doing: { kind: "merge", since: minutesAgo(3) },
  });
  expect(state()).toBe("Waiting on you for 3m");
  cleanup();
  // It holds its slot and does nothing yet.
  await open("running", {
    status: "running",
    doing: { kind: "machine", since: minutesAgo(3), next: "browser" },
  });
  expect(state()).toBe("Waiting for local machine · 3m");
});

const SINCE = { since: minutesAgo(3) };
test.each([
  ["waiting", {}],
  ["waiting", { blocked: true }],
  ["queued", { runtimeAlive: true, doing: undefined }],
  ["running", { doing: { kind: "offline" } }],
  ["running", { status: "waiting_retry", doing: { kind: "merge", ...SINCE } }],
  [
    "running",
    { status: "waiting_retry", doing: { kind: "land-wait", ...SINCE } },
  ],
  ["running", { status: "running", doing: { kind: "pull-checks", ...SINCE } }],
  ["running", { status: "waiting_retry", doing: undefined }],
  ["running", { doing: { kind: "machine", next: "browser", ...SINCE } }],
] satisfies [keyof typeof STATES, Partial<TaskData>][])(
  "AC3: the head of the page of a task (%s, %j) has the words of its row and its card on the board",
  async (name, other) => {
    const { at, answers } = STATES[name];
    const path = taskPath(at.slice("tasks/".length));
    const { now, task } = readTaskAnswer(answers.get(path));
    const tasks = [{ ...task, rework: 0, ...other }];
    const list = listOf({
      now,
      tasks,
      factories: [],
      stages: [],
      runtimeAlive: true,
      definitions: { rework: "" },
    });
    const pill = list[0]?.row.pill;
    if (pill === undefined) throw new Error("the row says no state");
    const [card] = cardsFor(list, NO_FILTERS, false);
    expect(card?.pill).toEqual(pill);
    await open(name, other);
    expect(state()).toMatch(new RegExp(`^${pill.word}(?: for | · |$)`));
  },
);

const by = (kind: string, name: string, via: string) => ({ kind, name, via });
const STARTS: readonly (readonly [string, string, TaskStartView])[] = [
  [
    "Agent",
    "Started by agent · Terminal",
    { kind: "manual", by: by("agent", "agent", "cli") },
  ],
  [
    "Person: sam",
    "Started by sam · Control room",
    { kind: "manual", by: by("person", "sam", "control-room") },
  ],
  [
    "Automation: nightly",
    "Started by nightly · Schedule",
    { kind: "trigger", automation: "nightly", key: "x", cause: "schedule" },
  ],
  [
    "Automation: nightly",
    "Started by nightly · Run now",
    { kind: "trigger", automation: "nightly", key: "x", cause: "asked" },
  ],
  [
    "Automation: self-healing",
    "Started by self-healing · Loop",
    { kind: "trigger", automation: "self-healing", key: "x", loop: "mend" },
  ],
  [
    "Automation: issues",
    "Started by issues · Poll",
    { kind: "trigger", automation: "issues", key: "412" },
  ],
];

test.each(STARTS)(
  "the chip says %s, and hover and focus say: %s",
  async (words, how, startedBy) => {
    await open("complete", { startedBy });
    expect(chip().textContent).toBe(words);
    expect(line().textContent).not.toContain("Started");
    expect(within(line()).queryByRole("tooltip")).toBeNull();
    act(() => chip().focus());
    await pass();
    expect(within(line()).getByRole("tooltip").textContent).toBe(how);
    cleanup();
    await open("complete", { startedBy });
    fireEvent.mouseEnter(chip());
    fireEvent.mouseMove(chip());
    await pass();
    expect(within(line()).getByRole("tooltip").textContent).toBe(how);
  },
);
