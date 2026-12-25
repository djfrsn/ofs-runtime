/**
 * What the page of a task says of its pull request, in each state the forge can answer with, over
 * its made-up server; when it reads again: `pull-timing.test.tsx`; its look:
 * `test/browser/next/task-pulls.test.ts`.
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

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass();
}

const main = () => screen.getByRole("main").textContent;

/** The card's words from its checks on. */
const checks = () =>
  document.querySelector(".ofs-pull-checks")?.textContent ?? "";

const pill = () => document.querySelector(".ofs-pull-state")?.textContent;

/** The rows of a list of checks: name, detail, state and time. */
const rows = (name = "Checks") =>
  within(screen.getByRole("list", { name }))
    .getAllByRole("listitem")
    .map((row) =>
      ["name", "detail", "state", "time"].map((part) =>
        row
          .querySelector(`.ofs-pull-check-${part}`)
          ?.textContent.replace(" (opens in a new tab)", ""),
      ),
    );

test("some passed: the card has the title, the state, the count and a row for each", async () => {
  await open("delivered");
  expect(screen.getByText("Build the search index at night")).toBeDefined();
  expect(pill()).toBe("Open");
  expect(checks()).toContain("CI checks on #1322 of 3 passed · GitHub Actions");
  expect(checks()).toContain("7c2e9a1 · read 4s ago");
  expect(rows()).toEqual([
    ["test", "Run the tests", "Running", "2m 14s"],
    ["build", "CI", "Passed", "1m 02s"],
    ["lint", "CI", "Passed", "18s"],
  ]);
});

test("some passed: the facts and the artifacts say it too", async () => {
  await open("delivered");
  expect(main()).toContain("· open");
  expect(main()).toContain("CI2 of 3 passed · 1 running");
  fireEvent.mouseDown(screen.getByRole("tab", { name: /^Artifacts/ }));
  fireEvent.click(screen.getByRole("tab", { name: /^Artifacts/ }));
  await pass();
  expect(main()).toContain("Open · 2 of 3 checks passed, 1 running");
});

test("the description is folded, is Markdown, and nothing in it is HTML or a link without https", async () => {
  await open("delivered");
  const toggle = screen.getByRole("button", { name: /PR description/ });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(document.querySelector(".ofs-pull-words")).toBeNull();
  fireEvent.click(toggle);
  const words = document.querySelector(".ofs-pull-words");
  expect(toggle.textContent).toBe("Hide PR description");
  expect(words?.querySelector("strong")?.textContent).toBe("night");
  expect(words?.querySelector("script")).toBeNull();
  const links = [...(words?.querySelectorAll("a[href]") ?? [])];
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "https://example.com/plan",
  ]);
});

test("all under way: no check passed, one waits, and the pull request is a draft", async () => {
  await open("checks-running");
  expect(pill()).toBe("Draft");
  expect(checks()).toContain("0 of 3 passed");
  expect(rows().map(([, , state]) => state)).toEqual([
    "Running",
    "Running",
    "Queued",
  ]);
  expect(rows()[2]).toEqual(["test", "CI", "Queued", ""]);
  expect(main()).toContain("CI0 of 3 passed · 2 running · 1 waiting");
});

test("one failed: the count begins with it, and it is the first row", async () => {
  await open("checks-failed");
  expect(checks()).toContain("1 failed · 2 of 4 passed");
  expect(rows()[0]).toEqual([
    "test",
    "Required · Run the tests",
    "Failed",
    "1m 34s",
  ]);
  expect(main()).toContain("CI2 of 4 passed · 1 failed · 1 stopped");
});

test("all passed", async () => {
  await open("checks-passed");
  expect(checks()).toContain("3 of 3 passed · GitHub Actions");
  expect(main()).toContain("CI3 of 3 passed");
});

test("none reported yet: it says so, and an empty description has no control", async () => {
  await open("checks-none");
  expect(checks()).toContain("No checks reported yet");
  expect(screen.queryByRole("button", { name: /PR description/ })).toBeNull();
  expect(checks()).not.toMatch(/passed/i);
});

test("an older commit's answer: it names both commits and shows no check", async () => {
  await open("checks-older");
  expect(checks()).toContain(
    "The branch is at 7c2e9a1 now, and the forge still answers for 3dd1c07.",
  );
  expect(
    within(screen.getByRole("main")).queryByRole("list", { name: "Checks" }),
  ).toBeNull();
  expect(checks()).not.toMatch(/passed/i);
});

test("a commit the task did not push: the checks are shown as that commit's", async () => {
  await open("checks-other");
  expect(checks()).toContain(
    "These checks are of 3dd1c07, which this task did not push. The last it pushed is 7c2e9a1.",
  );
  expect(rows()).toHaveLength(1);
});

test("a failed read with none before it: the reason, and no word of a check that passed", async () => {
  await open("checks-unread");
  expect(pill()).toBe("Opened");
  expect(checks()).toContain(
    "The checks cannot be shown: gh is not signed in to the forge on this machine.",
  );
  expect(checks()).not.toMatch(/passed/i);
  expect(main()).toContain("CINot read");
});

test("a failed read after a good one: what was read stays, with its age and the reason", async () => {
  await open("checks-stale");
  expect(checks()).toContain(
    "This is what was read 1m ago and may have changed since: the forge could not be reached.",
  );
  expect(rows()).toHaveLength(3);
  expect(main()).toContain("2 of 3 passed · 1 running · not up to date");
});

test("a failed read after a good one: a running check's time stays where it was read", async () => {
  await open("checks-stale");
  const before = rows()[0];
  await pass(5000);
  expect(rows()[0]).toEqual(before);
});

test("a reading from minutes ago: its age is said in each place, and nothing of it is drawn as under way", async () => {
  await open("checks-kept");
  expect(checks()).toContain("read 5m ago");
  expect(document.querySelector(".ofs-pull-check[data-look=live]")).toBeNull();
  const before = rows()[0];
  await pass(5000);
  expect(rows()[0]).toEqual(before);
  expect(main()).toContain("· open · read 5m ago");
  expect(main()).toContain("CI2 of 3 passed · 1 running · read 5m ago");
  fireEvent.mouseDown(screen.getByRole("tab", { name: /^Artifacts/ }));
  fireEvent.click(screen.getByRole("tab", { name: /^Artifacts/ }));
  await pass();
  expect(main()).toContain("2 of 3 checks passed, 1 running · read 5m ago");
});

test("before the forge has answered: the number, the address and that it landed, from the task's log", async () => {
  await open("pull-logged");
  const card = document.querySelector(".ofs-pull");
  expect(card?.textContent).toContain("#132");
  expect(card?.querySelector("a[href]")?.getAttribute("href")).toBe(
    "https://github.com/example-org/storefront/pull/132",
  );
  expect(pill()).toBe("Landed");
  expect(checks()).toContain("Reading them from the forge");
  expect(checks()).toContain(
    "The task's log says that this change landed, as 5e8b7f1.",
  );
  // The forge may have merged it: that is not known yet.
  expect(checks()).not.toContain("its own push");
  expect(main()).toContain("CIReading…");
});

test("more than fifteen: what passed beyond them and what was skipped are folded into counts", async () => {
  await open("checks-many");
  expect(rows()).toHaveLength(15);
  expect(rows().slice(0, 3)).toEqual([
    ["test", "Required · Collect the results", "Running", "40s"],
    ["test-windows", "Required · has not reported yet", "Waiting", ""],
    ["linux (3)", "Run the tests", "Failed", "3m 14s"],
  ]);
  expect(checks()).toContain("8 more passed");
  expect(checks()).toContain("2 skipped");
  expect(checks()).toContain("1 failed · 20 of 23 passed");
});

test("merged", async () => {
  await open("pull-merged");
  expect(pill()).toBe("Merged");
  expect(main()).toContain("· merged");
});

test("closed", async () => {
  await open("pull-closed");
  expect(pill()).toBe("Closed");
  expect(main()).not.toContain("landed this change");
});

test("landed by the runtime: it says so, though the forge calls it closed", async () => {
  await open("pull-landed");
  expect(pill()).toBe("Landed");
  expect(checks()).toContain(
    "The runtime landed this change with its own push, as 5e8b7f1. The forge calls the pull request closed, not merged.",
  );
});

test("a server without this read: the card says that, and the page is whole", async () => {
  await open("conflict");
  expect(checks()).toContain("does not read the forge");
  expect(main()).toContain("Sent back to implement-worker at implement");
});
