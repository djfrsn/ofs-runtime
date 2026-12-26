// @module-tag ordinary
/**
 * The rows of the workers under a stage of the timeline, and the lines around them, each of which
 * says one thing and keeps the rest for its card. Over the made-up server; how they are drawn and
 * reached in a real browser: `test/browser/next/task-worker-rows.test.ts`.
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
import { cardOf } from "../../kit/card.testing.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { openEarlier } from "./earlier.testing.ts";
import { readTaskAnswer } from "./reads.ts";
import type { Entry } from "./rows.ts";
import { STATES, taskPath } from "./seed.ts";
import { Workers } from "./stage-open.tsx";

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
  await act(() => import("./visit.tsx"));
  await pass();
  return server.services.addresses;
}

const list = () =>
  screen.getByRole("list", { name: "What happened, stage by stage" });
const stageRow = () => {
  const row = list().querySelector(".ofs-stage-row");
  if (row === null) throw new Error("no stage");
  return row;
};

test("under a running stage stands one line with its worker's state and name, and no count", async () => {
  await open("running");
  const workers = within(list()).getByRole("list", {
    name: "Workers of Implement",
  });
  const [line, ...more] = within(workers).getAllByRole("listitem");
  expect(more).toEqual([]);
  expect(line?.textContent).toBe("Implement workerrunning");
  expect(line?.querySelector("[data-state=run]")).not.toBeNull();
  expect(list().textContent).not.toMatch(
    /Launched|\d+ (visit|turn|commit|denied)|denied/i,
  );
});

test("the line is one link that says Open stage and the worker, and leads to the stage", async () => {
  const addresses = await open("running");
  const link = within(list()).getByRole("link", {
    name: "Open stage, Implement worker",
  });
  // The whole of the line is the link: nothing that is seen stands beside it.
  expect(
    [...(link.parentElement?.children ?? [])].filter(
      (part) => part !== link && !part.hasAttribute("hidden"),
    ),
  ).toEqual([]);
  expect(within(list()).queryByText(/^Open stage$/)).toBeNull();
  fireEvent.click(link);
  await pass();
  expect(addresses.current()).toMatch(/\/tasks\/t-run1\?stage=3$/);
  expect(document.querySelector(".ofs-visit-card")).not.toBeNull();
});

test("three workers are one fold that says so and opens to a line for each", () => {
  const { task } = readTaskAnswer(
    STATES.running.answers.get(taskPath(STATES.running.at.slice(6))),
  );
  const [visit] = task.stageVisits;
  if (visit === undefined) throw new Error("no visit");
  const entry: Extract<Entry, { kind: "workers" }> = {
    kind: "workers",
    id: "workers/1",
    n: 1,
    visit,
    attempts: [],
    workers: [
      { name: "reviewer", end: "done" },
      { name: "security-reviewer", end: "fail" },
      { name: "docs-reviewer", end: "run" },
    ],
  };
  render(<Workers entry={entry} task={task} open={false} />);
  expect(screen.queryByRole("link")).toBeNull();
  const fold = screen.getByRole("button", { name: "3 workers" });
  expect(fold.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(fold);
  expect(
    screen.getAllByRole("link").map((link) => link.getAttribute("aria-label")),
  ).toEqual([
    "Open stage, Reviewer",
    "Open stage, Security reviewer",
    "Open stage, Docs reviewer",
  ]);
});

test("a second visit says so beside the name of the stage, and a first one says nothing", async () => {
  await open("running");
  expect(stageRow().querySelector(".ofs-stage-name")?.textContent).toBe(
    "Implement",
  );
  expect(stageRow().querySelector(".ofs-stage-again")?.textContent).toBe(
    "Visit 2",
  );
  cleanup();
  await open("resumed");
  expect(stageRow().textContent).toContain("Implement");
  expect(stageRow().textContent).not.toContain("Visit");
});

test("a stage that waits on a person asks what it asked before", async () => {
  await open("waiting");
  const gate = screen.getByRole("region", { name: /^Human gate: ship/ });
  within(gate).getByRole("heading", { name: "Ship this change?" });
  expect(gate.textContent).toContain("Waiting 12m");
});

test("a command that waits says one thing on its line, and its interval, runs and next run under their labels", async () => {
  await open("landing");
  const waits = document.querySelector(".ofs-wait-state .ofs-says-more");
  if (waits === null) throw new Error("no line that waits");
  expect(waits.textContent).not.toMatch(/every|·|Interval|Next run/);
  const card = cardOf(waits);
  expect(Object.keys(card)).toEqual(
    expect.arrayContaining(["Interval", "Runs", "Next run"]),
  );
  expect(card["Interval"]).toBe("2m");
  expect(card["Next run"]).toMatch(/^in 1m/);
  for (const value of Object.values(card)) expect(value).not.toContain(" · ");
});

test("a closed line of guarantees has its counts, where and when they were checked in the card of its button", async () => {
  await open("guarantees-kept");
  openEarlier();
  const button = screen.getByRole("button", { name: "Each guarantee" });
  expect(cardOf(button)).toMatchObject({
    Kept: "6",
    "Checked after": "Implement",
  });
});
