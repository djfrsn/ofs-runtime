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

test("a document given with the task is listed with who gave it, and opens in the tab Documents", async () => {
  const tab = await open("documents-left-out");
  fireEvent.click(tab);
  await pass();
  const panel = screen.getByRole("tabpanel", { name: "Artifacts" });
  expect(within(panel).getByRole("heading").textContent).toBe("Documents1");
  const link = within(panel).getByRole("link");
  expect(link.textContent).toBe("notes.mdMarkdown · attached by sam at start");
  expect(link.getAttribute("href")).toMatch(
    /\/tasks\/t-doc6\?view=documents&doc=notes\.md$/,
  );
});

test("a task with a pull request alone has that group alone; one with neither has the tab off", async () => {
  const tab = await open("delivered");
  fireEvent.click(tab);
  await pass();
  const panel = screen.getByRole("tabpanel", { name: "Artifacts" });
  expect(within(panel).getByRole("heading").textContent).toBe("Pull request1");
  cleanup();
  const off = await open("documents-none");
  expect(off.getAttribute("aria-disabled")).toBe("true");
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
