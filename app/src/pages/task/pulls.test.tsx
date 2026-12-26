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
import { openEarlier } from "./earlier.testing.ts";
import { PullOfState } from "./pull-card.testing.tsx";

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
  render(<PullOfState services={server.services} />);
  // Less than a second, so that what was read is as old as the server says.
  await pass(900);
}

/** The page, and the card with the line of the checks opened. */
async function look(state: string) {
  await open(state);
  fireEvent.click(screen.getByRole("button", { name: "CI checks" }));
}

/** The tab that is shown beside what happened. */
const side = () =>
  within(
    screen.getByRole("tablist", { name: "About this task" }).parentElement ??
      document.body,
  ).getByRole("tabpanel");

/** The facts of the task, which stand behind what a completed one made. */
async function facts() {
  fireEvent.click(screen.getByRole("tab", { name: "Metadata" }));
  await pass(0);
  return side();
}

/** The card's words from its checks on. */
const checks = () =>
  document.querySelector(".ofs-pull-checks")?.textContent ?? "";

/** How the pull request stands, by the name of its mark in the card. */
const main = () => screen.getByRole("main").textContent;
const mark = () =>
  document
    .querySelector(".ofs-pull .ofs-pull-named")
    ?.getAttribute("aria-label")
    ?.replace(" (opens in a new tab)", "");

const isOpen = () =>
  screen
    .getByRole("button", { name: "CI checks" })
    .getAttribute("aria-expanded");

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
  await look("delivered");
  expect(document.querySelector(".ofs-pull")?.textContent).toContain(
    "Build the search index at night",
  );
  expect(mark()).toBe("Pull request 132, Checks running");
  expect(checks()).toContain("CI checks2/3 checks passed");
  expect(checks()).toContain("1 running · GitHub Actions");
  expect(checks()).toContain("7c2e9a1 · read 4s ago");
  expect(rows()).toEqual([
    ["test", "Run the tests", "Running", "2m 14s"],
    ["build", "CI", "Passed", "1m 02s"],
    ["lint", "CI", "Passed", "18s"],
  ]);
});

test("some passed: the facts and the artifacts say it too", async () => {
  await look("delivered");
  const said = await facts();
  expect(
    within(said).getByRole("link", {
      name: /^Pull request 132, Checks running/,
    }),
  ).toBeDefined();
  expect(said.textContent).toContain("CI2/3 checks passed");
  fireEvent.mouseDown(screen.getByRole("tab", { name: /^Artifacts/ }));
  fireEvent.click(screen.getByRole("tab", { name: /^Artifacts/ }));
  await pass();
  const entry = side().textContent;
  expect(entry).toContain("#1322/3 checks passedBuild the search index");
});

test("the description is folded, is Markdown, and nothing in it is HTML or a link without https", async () => {
  await open("delivered");
  const toggle = screen.getByRole("button", { name: /PR description/ });
  expect(toggle.getAttribute("aria-expanded")).toBe("false");
  expect(document.querySelector(".ofs-pull-words")).toBeNull();
  fireEvent.click(toggle);
  const words = document.querySelector(".ofs-pull-words");
  expect(toggle.textContent).toBe("PR description");
  expect(words?.querySelector("strong")?.textContent).toBe("night");
  expect(words?.querySelector("script")).toBeNull();
  const links = [...(words?.querySelectorAll("a[href]") ?? [])];
  expect(links.map((link) => link.getAttribute("href"))).toEqual([
    "https://example.com/plan",
  ]);
});

test("all under way: no check passed, one waits, and the pull request is a draft", async () => {
  await look("checks-running");
  expect(mark()).toBe("Pull request 132, Draft");
  expect(checks()).toContain("0/3 checks passed");
  expect(rows().map(([, , state]) => state)).toEqual([
    "Running",
    "Running",
    "Queued",
  ]);
  expect(rows()[2]).toEqual(["test", "CI", "Queued", ""]);
  expect(checks()).toContain("2 running · 1 waiting");
  expect((await facts()).textContent).toContain("CI0/3 checks passed");
});

test("one failed: the closed line names it, and it is the first row", async () => {
  await open("checks-failed");
  expect(isOpen()).toBe("false");
  expect(checks()).toContain("CI checks2/4 checks passedtest failed");
  expect(screen.queryByRole("list", { name: "Checks" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "CI checks" }));
  expect(checks()).toContain("1 failed · 1 stopped");
  expect(mark()).toBe("Pull request 132, Checks failed");
  expect(rows()[0]).toEqual([
    "test",
    "Required · Run the tests",
    "Failed",
    "1m 34s",
  ]);
  expect((await facts()).textContent).toContain("CI2/4 checks passed");
});

test("all passed", async () => {
  await look("checks-passed");
  expect(checks()).toContain("CI checks3/3 checks passed");
  expect(mark()).toBe("Pull request 132, Ready to merge");
  expect((await facts()).textContent).toContain("CI3/3 checks passed");
});

test("none reported yet: it says so, and an empty description has no control", async () => {
  await look("checks-none");
  expect(checks()).toContain("No checks");
  expect(screen.queryByRole("button", { name: /PR description/ })).toBeNull();
  expect(checks()).not.toMatch(/passed/i);
});

test("an older commit's answer: it names both commits and shows no check", async () => {
  await look("checks-older");
  expect(checks()).toContain(
    "The branch is at 7c2e9a1 now, and the forge still answers for 3dd1c07.",
  );
  expect(
    within(screen.getByRole("main")).queryByRole("list", { name: "Checks" }),
  ).toBeNull();
  expect(checks()).not.toMatch(/passed/i);
});

test("a commit the task did not push: the checks are shown as that commit's", async () => {
  await look("checks-other");
  expect(checks()).toContain(
    "These checks are of 3dd1c07, which this task did not push. The last it pushed is 7c2e9a1.",
  );
  expect(rows()).toHaveLength(1);
});

test("a failed read with none before it: the reason, and no word of a check that passed", async () => {
  await look("checks-unread");
  expect(mark()).toBe("Pull request 132, Open");
  expect(checks()).toContain(
    "The checks cannot be shown: gh is not signed in to the forge on this machine.",
  );
  expect(checks()).not.toMatch(/passed/i);
  expect((await facts()).textContent).toContain("CINot read");
});

test("a failed read after a good one: what was read stays, with its age and the reason", async () => {
  await look("checks-stale");
  expect(checks()).toContain(
    "This is what was read 1m ago and may have changed since: the forge could not be reached.",
  );
  expect(rows()).toHaveLength(3);
  expect((await facts()).textContent).toContain(
    "CI2/3 checks passed · not up to date",
  );
});

test("a failed read after a good one: a running check's time stays where it was read", async () => {
  await look("checks-stale");
  const before = rows()[0];
  await pass(5000);
  expect(rows()[0]).toEqual(before);
});

test("a reading from minutes ago: its age is said in each place, and nothing of it is drawn as under way", async () => {
  await look("checks-kept");
  expect(checks()).toContain("read 5m ago");
  expect(document.querySelector(".ofs-pull-check[data-look=live]")).toBeNull();
  const before = rows()[0];
  await pass(5000);
  expect(rows()[0]).toEqual(before);
  // What was under way then is not known now, so no mark says that it still is.
  expect(mark()).toBe("Pull request 132, Open");
  expect((await facts()).textContent).toContain(
    "CI2/3 checks passed · read 5m ago",
  );
  fireEvent.mouseDown(screen.getByRole("tab", { name: /^Artifacts/ }));
  fireEvent.click(screen.getByRole("tab", { name: /^Artifacts/ }));
  await pass();
  expect(side().textContent).toContain("read 5m ago");
});

test("before the forge has answered: the number, the address and that it landed, from the task's log", async () => {
  await look("pull-logged");
  const card = document.querySelector(".ofs-pull");
  expect(card?.textContent).toContain("#132");
  expect(card?.querySelector("a[href]")?.getAttribute("href")).toBe(
    "https://github.com/example-org/storefront/pull/132",
  );
  expect(mark()).toBe("Pull request 132, Merged");
  expect(checks()).toContain("Reading them from the forge");
  expect(checks()).toContain(
    "The task's log says that this change landed, as 5e8b7f1.",
  );
  // The forge may have merged it: that is not known yet.
  expect(checks()).not.toContain("its own push");
  expect((await facts()).textContent).toContain("CIReading…");
});

test("more than fifteen: what passed beyond them and what was skipped are folded into counts", async () => {
  await look("checks-many");
  expect(rows()).toHaveLength(15);
  expect(rows().slice(0, 3)).toEqual([
    ["test", "Required · Collect the results", "Running", "40s"],
    ["test-windows", "Required", "Pending", ""],
    ["linux (3)", "Run the tests", "Failed", "3m 14s"],
  ]);
  expect(checks()).toContain("8 more passed");
  expect(checks()).toContain("2 skipped");
  expect(checks()).toContain("20/23 checks passedlinux (3) failed");
});

test("merged", async () => {
  await look("pull-merged");
  expect(mark()).toBe("Pull request 132, Merged");
});

test("closed", async () => {
  await look("pull-closed");
  expect(mark()).toBe("Pull request 132, Closed");
  expect(main()).not.toContain("landed this change");
});

test("landed by the runtime: it says so, though the forge calls it closed", async () => {
  await look("pull-landed");
  expect(mark()).toBe("Pull request 132, Merged");
  expect(checks()).toContain(
    "The runtime landed this change with its own push, as 5e8b7f1. The forge calls the pull request closed, not merged.",
  );
});

test("a server without this read: the card says that, and the page is whole", async () => {
  await look("conflict");
  openEarlier();
  expect(checks()).toContain("does not read the forge");
  expect(main()).toContain("Conflict with main");
});
