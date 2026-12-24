/** What the Automations page says, in the frame over its made-up server; its look: `test/browser/next/`. */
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
import { BENCH } from "./automations.bench.ts";
import { LONG } from "../../kit/samples.ts";
import { LONG_NAME, SHOP } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`automations/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./automations.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const words = () => main().textContent;
const card = (name: string) => within(main()).getByRole("region", { name });
const stat = (name: string) =>
  within(main()).getByRole("group", { name }).textContent;
const off = (element: HTMLElement) =>
  element.getAttribute("aria-disabled") === "true";

test("every state of the bench opens the page", () => {
  for (const id of BENCH.keys())
    expect(seededServer(`automations/${id}`), id).toBeDefined();
});

test("the list has every automation of the files: what fires it, its last poll and when it is next", async () => {
  await open("five");
  expect(words()).toContain("Runner online · 2 of 5 active on this machine");
  const issues = card("Issues labelled factory");
  expect(issues.textContent).toContain("Poll · every 5m");
  expect(issues.textContent).toContain(
    "Last task: 7m ago · 1 new · started #88",
  );
  expect(issues.textContent).toContain("Next: In 3m");
  expect(issues.textContent).toContain("automations/issues/automation.md");
  expect(
    within(issues).getByRole("link", { name: "Issues labelled factory" }),
  ).toHaveProperty("pathname", `/${SHOP.id}/automations/issues`);
  expect(card("reviews").textContent).toContain(
    "Last poll: 42m ago · failed: exit 1",
  );
  expect(card("stale-branches").textContent).toContain(
    "Next: Switched off in its file",
  );
});

test("a schedule and a hook are drawn in place, and say that nothing fires them yet", async () => {
  await open("five");
  for (const [name, fires] of [
    ["Nightly scoring pass", "Schedule · 0 23 * * * UTC"],
    ["On push to main", "Hook · github push"],
  ] as const) {
    expect(card(name).textContent).toContain(fires);
    expect(card(name).textContent).toContain(
      "Last poll: Never: nothing fires it yet",
    );
    expect(card(name).textContent).toContain("Next: Not built yet");
    expect(
      within(card(name)).getByRole("switch", {
        name: "Active on this machine",
      }),
    ).toHaveProperty("checked", false);
  }
});

test("nothing on the list acts: run now is off, and a switch stays as it is when it is pressed", async () => {
  await open("five");
  const issues = card("Issues labelled factory");
  const run = within(issues).getByRole("button", { name: /^Run now/ });
  expect(off(run)).toBe(true);
  const active = within(issues).getByRole("switch", {
    name: "Active on this machine",
  });
  expect(off(active)).toBe(true);
  expect(active).toHaveProperty("checked", true);
  fireEvent.click(active);
  await pass();
  expect(active).toHaveProperty("checked", true);
});

test("without a runner nothing is polled, and no automation names a next time", async () => {
  await open("no-runner");
  expect(words()).toContain(
    "Runner offline · none of 5 is polled until it runs",
  );
  expect(card("Issues labelled factory").textContent).toContain(
    "Next: Not polled: no runner",
  );
});

test("a factory without an automation says what one is, and one whose files cannot be read says why", async () => {
  await open("none");
  expect(words()).toContain("This factory has no automation yet.");
  expect(words()).toContain("ofs triggers");
  cleanup();
  await open("not-read");
  expect(words()).toContain(
    "The automations cannot be read: the factory does not validate (2 errors)",
  );
  expect(within(main()).queryAllByRole("region")).toHaveLength(0);
});

test("the form of a new automation is drawn and all of it is off, but the way back", async () => {
  await open("five");
  expect(
    within(main()).getByRole("link", { name: "New automation" }),
  ).toHaveProperty("pathname", `/${SHOP.id}/automations/new/automation`);
  cleanup();
  await open("new");
  expect(within(main()).getByRole("heading", { level: 1 }).textContent).toBe(
    "New automation",
  );
  for (const name of ["Name", "Request"])
    expect(within(main()).getByRole("textbox", { name })).toHaveProperty(
      "disabled",
      true,
    );
  // The design's controls stand in place, each off; a field shows an example and holds no value.
  for (const name of [
    "Schedule",
    "Git hook",
    "Poll",
    /^A task/,
    /^A scorer pass/,
    /^A benchmark/,
    "Repeat Every weekday",
    "At 09:00",
    "Time zone This machine",
    "Start at stage triage",
  ])
    expect(off(within(main()).getByRole("button", { name }))).toBe(true);
  expect(
    within(main()).getByRole("switch", { name: "Activate on this machine" }),
  ).toHaveProperty("checked", false);
  expect(
    within(main()).getByRole("region", {
      name: "automations/<name>/automation.md",
    }).textContent,
  ).toContain("New file");
  expect(
    off(within(main()).getByRole("button", { name: /^Create automation\.md/ })),
  ).toBe(true);
  expect(within(main()).getByRole("link", { name: "Cancel" })).toHaveProperty(
    "pathname",
    `/${SHOP.id}/automations`,
  );
});

test("one automation has its numbers, what its file says of its trigger, and its polls newest first", async () => {
  await open("one");
  expect(within(main()).getByRole("heading", { level: 1 }).textContent).toBe(
    "Issues labelled factory",
  );
  expect(screen.getByRole("banner").textContent).toContain(
    "Issues labelled factory",
  );
  expect(stat("Last poll")).toContain("2m ago");
  expect(stat("Next poll in")).toContain("3m");
  expect(stat("Tasks started")).toContain("2· 1 active");
  // Every kept poll is shown: the number needs no word about which polls it counts.
  expect(stat("Tasks started")).not.toContain("polls shown");
  expect(stat("Last poll")).toContain("2m agook");
  expect(stat("Failed polls, last 24h")).toContain("1of 8");
  const trigger = within(main()).getByRole("region", { name: "Trigger" });
  expect(trigger.textContent).toContain("node source/list.mjs");
  expect(trigger.textContent).toContain("Claims asrobin/r-9f3a");
  const rows = within(
    within(main()).getByRole("table", { name: "Poll history" }),
  ).getAllByRole("row");
  // The names of the columns, then a row for each poll.
  expect(rows).toHaveLength(9);
  expect(rows[1]?.textContent).toContain("exit 0");
  expect(rows[2]?.textContent).toContain("1 task · #88");
  expect(rows[4]?.textContent).toContain("exit 1");
  // The foot of the design stands under the polls, and is off while no older poll is kept.
  expect(
    off(within(main()).getByRole("button", { name: "Show older polls" })),
  ).toBe(true);
  const limits = within(main()).getByRole("region", { name: "Limits" });
  expect(limits.textContent).toContain("maxItems 2 · timeout 1m");
  expect(
    within(limits).getByRole("img", { name: "Parallel tasks: not built yet" }),
  ).toBeTruthy();
});

test("a poll that has more to say opens in place: the task it started leads to the task, and what came from outside is plain text", async () => {
  await open("one");
  fireEvent.click(screen.getByRole("button", { name: /^Open .*:35$/ }));
  await pass();
  expect(
    within(main()).getByRole("link", {
      name: "Export drops footnotes in nested lists",
    }),
  ).toHaveProperty("pathname", `/${SHOP.id}/tasks/t-88`);
  expect(words()).toContain("Held for a later poll #90, #91");
  expect(words()).toContain("Claimed elsewhere #86 · by robin/r-1c2d");

  fireEvent.click(screen.getByRole("button", { name: /^Open .*:25$/ }));
  await pass();
  const output = screen.getByLabelText("The end of the command's output");
  expect(output.textContent).toBe(
    "error: API rate limit exceeded\n<b>not markup</b>",
  );
  expect(output.querySelector("b")).toBe(null);
});

test("the items of the last poll are those it started, refused or held, each by its key", async () => {
  await open("one");
  const items = within(main()).getByRole("region", {
    name: "Items in the last poll",
  });
  expect(items.textContent).toContain("#85");
  expect(items.textContent).toContain("Refused");
  expect(items.textContent).toContain("no slot is free");
});

test("where more polls are kept than shown, older ones are asked for and stand under those that were there", async () => {
  await open("one-more");
  expect(words()).toContain("8 of 288 polls kept");
  expect(stat("Tasks started")).toContain("In the 8 polls shown");
  fireEvent.click(screen.getByRole("button", { name: "Show older polls" }));
  await pass();
  expect(words()).toContain("20 of 288 polls kept");
  // The twelve before them, under those that were there.
  expect(
    within(
      within(main()).getByRole("table", { name: "Poll history" }),
    ).getAllByRole("row"),
  ).toHaveLength(21);
});

test("an automation that never polled, one that nothing fires, and one the factory does not have say so", async () => {
  await open("one-never");
  expect(stat("Last poll")).toContain("It never polled");
  expect(words()).toContain("It has not polled yet");
  cleanup();
  await open("one-schedule");
  expect(words()).toContain("Nothing fires this automation");
  expect(words()).toContain("Nothing fires it, so it has no poll");
  expect(within(main()).queryByRole("group", { name: "Last poll" })).toBe(null);
  cleanup();
  await open("one-unknown");
  expect(words()).toContain("This factory has no automation no-such.");
});

test("a poll that keeps failing says how many failed in a row, and without a runner when it is not polled", async () => {
  await open("one-failing");
  expect(stat("Failed polls, last 24h")).toContain("3of 3");
  expect(stat("Failed polls, last 24h")).toContain("3 or more failed in a row");
  expect(stat("Last poll")).toContain("failed: exit 1");
  cleanup();
  await open("one-no-runner");
  expect(stat("Next poll in")).toContain("Not polled: no runner");
});

test("long names are whole in a title and open the automation they name", async () => {
  await open("one-long-names");
  const title = within(main()).getByRole("heading", { level: 1 });
  expect(title.textContent).toBe(LONG);
  expect(title.getAttribute("title") ?? LONG).toBe(LONG);
  expect(words()).toContain(`automations/${LONG_NAME}/automation.md`);
});

test("an answer that cannot be read says so, and names the command that starts the control room again", async () => {
  await open("cannot-be-read");
  await pass(60_000);
  expect(words()).toContain(
    "The server's answer about the automations cannot be read.",
  );
  expect(words()).toContain("ofs ui");
  expect(words()).not.toContain("ofs ui --");
});

test("the time to the next poll counts down between two answers of the server", async () => {
  await open("one");
  expect(stat("Next poll in")).toContain("3m");
  await pass(5000);
  expect(stat("Next poll in")).toContain("2m 55s");
});
