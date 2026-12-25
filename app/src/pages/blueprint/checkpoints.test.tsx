/** A factory's checkpoints on its Blueprint, in the frame over its made-up server: the panel and the marks. */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { paneOf, readCheckpoints } from "./checkpoints.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

async function open(state: string) {
  const server = seededServer(`blueprint/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./blueprint.tsx"));
  await act(() => vi.advanceTimersByTimeAsync(1000));
}

const main = () => screen.getByRole("main");
const panel = () => within(main()).getByRole("complementary");
const drawing = () =>
  within(main()).getByRole("group", { name: /^The blueprint of/ });
/** What each box of the drawing is called. */
const called = () =>
  [...drawing().querySelectorAll('[role="button"]')].map((one) =>
    one.getAttribute("aria-label"),
  );

/** The title of each part of the panel that opens and closes, and whether it can. */
const folds = () =>
  [...panel().querySelectorAll("button")]
    .filter((one) =>
      /^(Checkpoints|Gates|How a task|In factory)/.test(one.textContent),
    )
    .map((one) => [one.textContent, one.getAttribute("aria-disabled")]);

test("a blueprint with checkpoints: where each stands, how many tasks stopped at it, and which gates an approval answers", async () => {
  await open("checkpoints");
  const text = panel().textContent;
  expect(text).toContain(
    "scopedafter Triage and its gate scoping · before Spec2 tasks",
  );
  expect(text).toContain(
    "ready-for-reviewafter Security check · before Review5 tasks",
  );
  expect(text).toContain("change-madeafter Work0 tasks");
  expect(
    within(panel())
      .getAllByRole("row")
      .map((row) => row.textContent),
  ).toEqual([
    "GatePre-approvableWhy",
    "scopingafter TriageYesAn approval that runs past it answers approve.",
  ]);
  expect(text).toContain("- name: ready-for-review");
  // At the gate the task leaves its stage by, at the stage itself without one, and at a scope.
  expect(called().filter((name) => name?.includes("checkpoint"))).toEqual([
    "Scope Work, 5 nested stages, checkpoint change-made",
    expect.stringMatching(/^Gate scoping, checkpoint scoped$/),
    expect.stringMatching(/^Stage Spec, .*checkpoint spec-done$/),
    expect.stringMatching(
      /^Stage Security check, .*checkpoints ready-for-review, checked$/,
    ),
  ]);
  // A factory's file has no word for these, so nothing on the page says them.
  expect(text).not.toMatch(/recommended|always stops|never/i);
});

test("a gate the file names no answer for asks a person", () => {
  expect(
    paneOf({
      checkpoints: [],
      gates: [{ gate: "ship", stage: "implement" }],
    }).gates,
  ).toEqual([
    {
      id: "gate:implement/ship",
      gate: "ship",
      place: "after Implement",
      rule: "no",
      why: "The file names no answer for it: it asks a person.",
    },
  ]);
});

test("a blueprint without checkpoints is as it was, whether the server says so or has no such answer", async () => {
  await open("overview");
  expect(folds()).toEqual([[expect.stringMatching(/^Checkpoints/), "true"]]);
  expect(drawing().querySelector(".kit-diagram-checkpoint")).toBeNull();
  expect(
    readCheckpoints({
      checkpoints: [],
      gates: [{ gate: "ship", stage: "implement" }],
    }),
  ).toBeNull();
});
