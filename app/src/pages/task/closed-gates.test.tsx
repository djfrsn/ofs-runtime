/** The gates of a task that did not open, as its page reads and draws them. */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import {
  closedGateRows,
  closedKeys,
  readClosedGates,
} from "./closed-gates.tsx";
import { pathOf } from "./path.ts";
import { readTaskAnswer } from "./reads.ts";
import { entriesOf, gateRows, visitRows } from "./rows.ts";
import { taskPath } from "./seed.ts";
import { MAP } from "./seed-map.ts";
import { CLOSED_GATES, CLOSED_STATES } from "./seed-closed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  await act(() => import("./task.tsx"));
  await act(() => vi.advanceTimersByTimeAsync(1000));
}

const NOW = "2026-12-01T12:00:00.000Z";

test("an answer is read gate by gate: one this version cannot read is left out, and so is an answer that is none", () => {
  expect(readClosedGates(CLOSED_GATES)).toHaveLength(2);
  expect(
    readClosedGates({
      gates: [
        { gate: "a", how: "openIf", at: NOW, exitCode: null },
        { gate: "b", how: "autonomy", at: NOW },
        "no gate",
      ],
    }),
  ).toEqual([{ gate: "a", how: "openIf", at: NOW, exitCode: null }]);
  expect(readClosedGates({ gates: "none" })).toEqual([]);
  expect(readClosedGates(undefined)).toEqual([]);
});

test("a closed gate is a row at the time it was decided, and a step of the path that says so", () => {
  const { answers } = CLOSED_STATES.pastGates;
  const { task } = readTaskAnswer(answers.get(taskPath("t-past1")));
  const closed = readClosedGates(CLOSED_GATES);
  const rows = entriesOf(
    task,
    NOW,
    [visitRows, gateRows, closedGateRows(closed)],
    [],
  );
  const kinds = rows.map((row) =>
    row.kind === "stage" ? row.name : row.kind === "closed" ? "closed" : "",
  );
  // After the stage it follows, before the stage that came next.
  expect(kinds.filter(Boolean)).toEqual([
    "plan",
    "closed",
    "implement",
    "unit-tests",
    "review",
    "closed",
    "deliver",
  ]);
  const path = pathOf(task, MAP.blueprint, closedKeys(closed));
  expect(
    path
      .filter(({ state }) => state === "closed")
      .map(({ name, note }) => [name, note]),
  ).toEqual([
    ["approve-plan", "not opened"],
    ["ship", "not opened"],
  ]);
  // Without the read, the same gates are steps the task has not reached.
  expect(
    pathOf(task, MAP.blueprint).filter(({ state }) => state === "closed"),
  ).toEqual([]);
});

test("the page says of each closed gate that it was not opened, and what decided", async () => {
  await open("gates-not-opened");
  const list = screen.getByRole("list", {
    name: "What happened, stage by stage",
  });
  const text = within(list).getAllByText("Not opened");
  expect(text).toHaveLength(2);
  expect(list.textContent).toContain(
    "approve-planafter planNot opened· the worker decided: a change to the documents alone, with no plan to approve",
  );
  expect(list.textContent).toContain(
    "shipafter reviewNot opened· test -f needs-a-person exited 1",
  );
  expect(screen.getByRole("main").textContent).toContain(
    "ship: passed without being openednot opened",
  );
});

test("a server without the route draws the page of a task as before", async () => {
  await open("complete");
  expect(screen.queryByText("Not opened")).toBeNull();
  expect(screen.getByRole("main").textContent).toContain("Completed");
});
