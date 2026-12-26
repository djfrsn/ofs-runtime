/** What the panel of a stage says of it: its description, and whether a task has come to it. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** What the panel of a stage says, in a state of the page. */
async function panelOf(state: string, stage: string) {
  const server = seededServer(`blueprint/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  await act(() => import("./blueprint.tsx"));
  await act(() => vi.advanceTimersByTimeAsync(1000));
  fireEvent.click(
    screen.getByRole("button", { name: new RegExp(`^Stage ${stage}\\b`) }),
  );
  await act(() => vi.advanceTimersByTimeAsync(1000));
  return screen.getByRole("complementary", { name: `About the stage ${stage}` })
    .textContent;
}

const NONE = "No task of this factory has come to this stage.";

test("a stage no task came to says so, with the way that leads to it", async () => {
  const said = await panelOf("no-tasks", "Triage");
  expect(said).toContain(NONE);
  expect(said).toContain("Comes fromStart of WorkAlways");
  expect(said).toContain("has no description of this stage");
});

test("a stage that had tasks, and one whose tasks are not known, say no such thing", async () => {
  expect(await panelOf("stage", "Triage")).not.toContain(NONE);
  cleanup();
  expect(await panelOf("fields-absent", "Triage")).not.toContain(NONE);
});
