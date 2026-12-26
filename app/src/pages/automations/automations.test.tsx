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
import { switchExperimental } from "../../shell/experimental.ts";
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
  expect(words()).toContain("Runner online · 3 of 5 fire by themselves");
  const issues = card("Issues labelled factory");
  expect(issues.textContent).toContain("Poll · every 5m");
  expect(issues.textContent).toContain(
    "Last task: 7m ago · 10:35 · 1 new · started #88",
  );
  expect(issues.textContent).toContain("Next: In 3m · 10:45");
  expect(issues.textContent).toContain("automations/issues/automation.md");
  expect(
    within(issues).getByRole("link", { name: "Issues labelled factory" }),
  ).toHaveProperty("pathname", `/${SHOP.id}/automations/issues`);
  expect(card("reviews").textContent).toContain(
    "Last poll: 42m ago · failed: exit 1",
  );
  // Of one that is off the switch says it, and nothing else does.
  expect(card("stale-branches").textContent).not.toContain("Next:");
  expect(words()).not.toContain("Switched off in its file");
  expect(words()).not.toContain("on its own page");
});

test("a schedule says when it last started its task and is due next by the reader's clock, and a hook that it is not built", async () => {
  await open("five");
  const nightly = card("Nightly scoring pass").textContent;
  expect(nightly).toContain("Schedule · 0 23 * * * UTC");
  expect(nightly).toContain("Last task: 1h 35m ago · 09:07 · asked for by sam");
  expect(nightly).toContain("Next: In 12h 18m · 23:00");
  const pushed = card("On push to main").textContent;
  expect(pushed).toContain("Hook · github push");
  expect(pushed).toContain("Last start: Never");
  expect(pushed).toContain("Next: Not built yet: only when asked");
});

const switchOf = (name: string) =>
  within(card(name)).getByRole("switch", {
    name: new RegExp(`^(On|Off): ${name}$`),
  });

test("each card has its automation's own switch: it asks first, writes the same file, and then shows the new state (AC5)", async () => {
  const server = await open("switched");
  expect(switchOf("Issues labelled factory")).toHaveProperty("checked", true);
  expect(switchOf("stale-branches")).toHaveProperty("checked", false);
  fireEvent.click(switchOf("stale-branches"));
  await pass();
  const dialog = screen.getByRole("dialog", {
    name: "Switch stale-branches on?",
  });
  expect(dialog.textContent).toContain(
    "automations/stale-branches/automation.md",
  );
  expect(server.sent).toEqual([]);
  fireEvent.click(within(dialog).getByRole("button", { name: "Switch on" }));
  await pass();
  expect(server.sent).toEqual([
    [
      "/api/act/automation/switch",
      { factory: SHOP.id, automation: "stale-branches", on: true },
    ],
  ]);
  expect(switchOf("stale-branches")).toHaveProperty("checked", true);
  expect(card("stale-branches").textContent).toContain("Next:");
});

test.each(["delegate", "read-only"])(
  "in the list too, who may not switch is told why, and nothing can be switched: %s (AC5)",
  async (state) => {
    const server = await open(state);
    fireEvent.click(switchOf("stale-branches"));
    await pass();
    const dialog = screen.getByRole("dialog", {
      name: "Switch stale-branches on?",
    });
    expect(within(dialog).queryByRole("button", { name: /^Switch/ })).toBe(
      null,
    );
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await pass();
    expect(server.sent).toEqual([]);
    expect(switchOf("stale-branches")).toHaveProperty("checked", false);
  },
);

test("a description shows what stands between its code marks as code, without the marks", async () => {
  await open("five");
  const issues = card("Issues labelled factory");
  expect(issues.querySelector("code")?.textContent).toBe("factory");
  expect(issues.textContent).toContain("was labelled factory.");
  expect(issues.textContent).not.toContain("`");
});

const press = async (name: string) => {
  fireEvent.click(within(card(name)).getByRole("button", { name: /^Run now/ }));
  await pass();
};
const toasts = () =>
  screen.getByRole("region", { name: "Notifications" }).textContent;

test("the list leads to one automation and to the form, and each leads back", async () => {
  // This state answers for the list and for one automation of it.
  await open("one");
  const follow = async (name: string) => {
    fireEvent.click(within(main()).getByRole("link", { name }));
    await pass();
  };
  const title = () =>
    within(main()).getByRole("heading", { level: 1 }).textContent;
  await follow("Automations");
  expect(title()).toBe("Automations");
  await follow("Issues labelled factory");
  expect(title()).toBe("Issues labelled factory");
  expect(words()).toContain("Poll history");
  await follow("Automations");
  await follow("New automation");
  expect(title()).toBe("New automation");
  await follow("Cancel");
  expect(title()).toBe("Automations");
});

test("run now asks the server for the automation, and the card says that the request waits (AC5)", async () => {
  const server = await open("run-now");
  await press("Nightly scoring pass");
  expect(server.sent).toEqual([
    [
      "/api/act/automation/run",
      { factory: SHOP.id, automation: "nightly-scoring" },
    ],
  ]);
  expect(toasts()).toContain("Nightly scoring pass runs soon");
  expect(card("Nightly scoring pass").textContent).toContain(
    "Asked for: 10:42 by sam · runs at the runner's next look",
  );
});

test("without a runner run now says that nothing starts until one is on (AC6)", async () => {
  await open("run-now-no-runner");
  await press("Nightly scoring pass");
  expect(toasts()).toContain("No runner is on");
  expect(toasts()).toContain("Nothing starts until one is: ofs start.");
  expect(card("Nightly scoring pass").textContent).toContain(
    "nothing starts until a runner is on",
  );
});

test("a refused request says why and the command, and a server that only reads takes none", async () => {
  await open("run-now-refused");
  await press("stale-branches");
  expect(toasts()).toContain("only a person runs such an automation");
  expect(toasts()).toContain("ofs triggers run stale-branches");
  cleanup();
  const server = await open("read-only");
  const run = within(card("stale-branches")).getByRole("button", {
    name: /^Run now/,
  });
  expect(off(run)).toBe(true);
  fireEvent.click(run);
  await pass();
  expect(server.sent).toEqual([]);
});

test("without a runner nothing is polled, and no automation names a next time", async () => {
  await open("no-runner");
  expect(words()).toContain("Runner offline · none of 5 fires until it runs");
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
  for (const name of ["Schedule", "Git hook", "Poll", /^A task/, "At 09:00"])
    expect(off(within(main()).getByRole("button", { name }))).toBe(true);
  for (const [name, example] of [
    ["Repeat", "Every weekday"],
    ["Time zone", "This machine"],
    ["Start at stage", "triage"],
  ] as const) {
    const select = within(main()).getByRole("combobox", { name });
    expect(off(select)).toBe(true);
    expect(select).toHaveProperty("value", example);
  }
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
      name: "Export drops footnotes in nested lists · no title yet",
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

test("a poll that listed nothing and said why opens to its words, and one that said nothing does not open", async () => {
  await open("one");
  fireEvent.click(screen.getByRole("button", { name: /^Open .*:30$/ }));
  await pass();
  expect(
    screen.getByLabelText("The end of the command's output").textContent,
  ).toBe("No issue is labelled for the factory, of 14 that are open.");
  expect(screen.queryByRole("button", { name: /^Open .*:20$/ })).toBe(null);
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

test("an automation that never polled, a schedule, a hook, one that waits, and one the factory does not have say so", async () => {
  await open("one-never");
  expect(stat("Last poll")).toContain("It never polled");
  expect(words()).toContain("It has not polled yet");
  cleanup();
  await open("one-schedule");
  expect(stat("Last start")).toContain("1h 35m ago");
  expect(stat("Next start in")).toContain("12h 18m");
  expect(stat("Next start in")).toContain("At 23:00");
  expect(within(main()).getByRole("button", { name: /^Run now/ })).toBeTruthy();
  const starts = within(
    within(main()).getByRole("table", { name: "Start history" }),
  ).getAllByRole("row");
  expect(starts).toHaveLength(5);
  expect(starts[1]?.textContent).toContain("asked for by sam");
  expect(starts[3]?.textContent).toContain("it starts again at its next time");
  cleanup();
  await open("one-hook");
  expect(words()).toContain("Nothing fires this automation by itself");
  expect(words()).toContain("It has not started a task yet");
  cleanup();
  await open("one-asked-no-runner");
  expect(words()).toContain("nothing starts until a runner is on.");
  expect(within(main()).getByRole("switch", { name: /^Off: / })).toHaveProperty(
    "checked",
    false,
  );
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

test("a new automation starts a task; a scorer pass and a benchmark are offered only while those are shown", async () => {
  const { services } = await open("new");
  const starts = () =>
    within(within(main()).getByRole("group", { name: "What it starts" }))
      .getAllByRole("button", { name: /^A / })
      .map((one) => one.querySelector("span")?.textContent);
  expect(starts()).toEqual(["A task"]);
  act(() => switchExperimental(services.openStorage, true));
  expect(starts()).toEqual(["A task", "A scorer pass", "A benchmark"]);
});

test("the list has no way to a new loop, which the Self-improvement page has", async () => {
  const { services } = await open("five");
  act(() => switchExperimental(services.openStorage, true));
  expect(
    within(main()).getByRole("link", { name: "New automation" }),
  ).toBeDefined();
  expect(within(main()).queryByRole("link", { name: "New loop" })).toBeNull();
});
