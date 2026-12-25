/**
 * The tab Artifacts beside a task: its documents and its pull request, each group under its name,
 * and at its foot the ways to its commits and to the files it changed.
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

/** Opens the card of the files, which comes closed. */
const unfold = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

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
    "chart.htmlnot attached by Record: no such file was there when the command ended",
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

test("a task with a pull request and no document has that group, and its review as the one document", async () => {
  fireEvent.click(await open("delivered"));
  await pass();
  expect(heads()).toEqual(["Pull request1", "Documents1"]);
});

const commits = () =>
  within(
    screen.getByRole("group", { name: "What the task changed" }),
  ).getByRole("button", { name: /^Commits/ }).textContent;
const ways = () =>
  within(screen.getByRole("group", { name: "What the task changed" }))
    .getAllByRole("link")
    .map((one) => `${one.textContent} ${one.getAttribute("href")}`);

test("the commits and the way to the files stand at the foot, with the forge's count of files and lines", async () => {
  await open("changes-files");
  expect(commits()).toBe("Commits3");
  expect(ways()).toEqual([
    "Files changed5+142 lines put in −18 lines taken away /storefront-00000001/tasks/t-pull1?view=files",
  ]);
  // A task that kept no picture has no group of them, and nothing says that one is to come.
  expect(heads()).toEqual(["Pull request1", "Documents1"]);
  expect(panel().textContent).not.toContain("Not built yet");
  expect(panel().textContent).not.toContain("changed files.");
});

test("the files are those of the pull request, each with its lines", async () => {
  await open("changes-files");
  unfold("Files changed");
  const shown = screen.getByRole("region", { name: "Files changed" });
  expect(shown.textContent).toContain(
    "5 files · +142 lines put in −18 lines taken away",
  );
  const rows = within(shown).getAllByRole("listitem");
  expect(rows).toHaveLength(5);
  expect(rows[0]?.textContent).toBe(
    "Show the lines of src/search/index.tssrc/search/index.ts+9 lines put in −1 lines taken away",
  );
  expect(shown.textContent).toContain(
    "As the pull request has them on its forge, against its target.",
  );
  expect(
    within(panel())
      .getAllByRole("link", { current: true })
      .map((one) => one.textContent),
  ).toEqual(["Files changed5+142 lines put in −18 lines taken away"]);
});

test("more files than the forge lists are said as so many more", async () => {
  await open("changes-files-more");
  unfold("Files changed");
  const shown = screen.getByRole("region", { name: "Files changed" });
  expect(shown.textContent).toContain("1,320 files");
  expect(within(shown).getAllByRole("listitem").at(-1)?.textContent).toBe(
    "and 1314 more",
  );
});

test("without a pull request the files are those the commits name, with no lines, and it says so", async () => {
  await open("changes-files-log");
  unfold("Files changed");
  const shown = screen.getByRole("region", { name: "Files changed" });
  // Three of the first commit and fifty of the second, which changed more than its event lists.
  expect(shown.textContent).toContain("53+ files");
  expect(shown.textContent).not.toMatch(/[+−]\d/);
  expect(within(shown).getAllByRole("listitem").at(-1)?.textContent).toBe(
    "and more that the commits do not list",
  );
  expect(shown.textContent).toContain(
    "The lines of a file are counted when it is opened.",
  );
  expect(shown.textContent).toContain(
    "A commit that took in the target branch lists that branch's files with its own.",
  );
  expect(commits()).toBe("Commits2");
  expect(ways()).toEqual([
    "Files changed53+ /storefront-00000001/tasks/t-chg1?view=files",
  ]);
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
    "HTML · from Spec · v2",
  );
  expect(documentWords({ ...one, kind: "text" })).toBe(
    "Text · attached at start",
  );
});
