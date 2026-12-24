/** The tab Artifacts beside a task: its documents and its pull request, each group under its name. */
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
import { documentWords } from "./words.ts";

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
  await pass();
  return screen.getByRole("tab", { name: "Artifacts" });
}

const panel = () => screen.getByRole("tabpanel", { name: "Artifacts" });
const heads = () =>
  within(panel())
    .queryAllByRole("heading")
    .map((one) => one.textContent);

test("a document given with the task is listed with who gave it, with the files a stage could not attach", async () => {
  await open("documents-left-out");
  expect(heads()).toEqual(["Documents1"]);
  const link = within(panel()).getByRole("link");
  expect(link.textContent).toBe("notes.mdMarkdown · attached by sam at start");
  expect(link.getAttribute("href")).toMatch(
    /\/tasks\/t-doc6\?view=documents&doc=notes\.md$/,
  );
  expect(panel().textContent).toContain(
    "chart.htmlnot attached by record: no such file was there when the command ended",
  );
});

test("a document opens in the place of the timeline, is marked in the list, and leads back", async () => {
  await open("documents-text");
  expect(screen.queryByRole("tab", { name: /Documents/ })).toBeNull();
  expect(screen.queryByRole("tab", { name: "Timeline" })).toBeNull();
  const shown = screen.getByRole("region", { name: "Document" });
  expect(shown.textContent).toContain("# Notes for the nightly index");
  expect(
    within(panel())
      .getAllByRole("link")
      .map((one) => one.getAttribute("aria-current")),
  ).toEqual([null, "true"]);
  fireEvent.click(screen.getByRole("button", { name: "Back to task" }));
  await pass();
  expect(screen.getByRole("tab", { name: "Timeline" })).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Document" })).toBeNull();
});

test("a task with a pull request alone has that group alone", async () => {
  fireEvent.click(await open("delivered"));
  await pass();
  expect(heads()).toEqual(["Pull request1"]);
});

test("the tab is on for a task with nothing yet, and says what will stand there", async () => {
  await open("documents-none");
  expect(panel().textContent).toBe(
    "Nothing yet. The pull request and any documents a stage saves show up here.",
  );
});

test("a document's line says what it is, whose it is, and its version from the second on", () => {
  const one = {
    name: "a",
    title: "a",
    size: 1,
    at: "2026-01-01T00:00:00Z",
    version: 1,
  };
  const stage = { kind: "stage", stage: "spec", visit: 1 };
  expect(documentWords({ ...one, kind: "html", version: 2, by: stage })).toBe(
    "HTML · from spec · v2",
  );
  expect(documentWords({ ...one, kind: "text" })).toBe(
    "Text · attached at start",
  );
});
