/** The form of a new loop, in the frame over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  AutomationCreateBody,
  loopFile,
} from "../../../../src/app/act-automation-file.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { BLANK, proposalOff } from "./loop-form.ts";
import { FACTORY } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(state);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The pages' own code is loaded in real time, which no fake timer passes.
  await act(() => import("./improvement.tsx"));
  await act(() => import("../automations/automations.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const words = () => main().textContent ?? "";
const field = (name: string | RegExp) =>
  within(main()).getByRole("textbox", { name });
const type = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });
const watch = (name: RegExp) =>
  fireEvent.click(
    within(
      within(main()).getByRole("group", { name: "What it watches" }),
    ).getByRole("button", { name }),
  );
const list = (name: string) =>
  within(main()).getByRole<HTMLSelectElement>("combobox", { name });
/** Chooses what reads `label` in the list `name`. */
const pick = (name: string, label: string) => {
  const option = within(list(name)).getByRole<HTMLOptionElement>("option", {
    name: label,
  });
  fireEvent.change(list(name), { target: { value: option.value } });
};
const button = (name: string | RegExp) =>
  within(main()).getByRole("button", { name });
const create = async () => {
  fireEvent.click(button("Create loop"));
  await pass();
};
/** The lines of the file beside the form, without their numbers. */
const file = () =>
  [
    ...within(main())
      .getByRole("region", { name: "The file it writes" })
      .querySelectorAll(".kit-code-line > span:last-child"),
  ]
    .map((line) => line.textContent)
    .join("\n");
/** What the note under a field says. */
const noteOf = (name: string) =>
  document.getElementById(
    field(name).getAttribute("aria-describedby")?.split(" ").at(-1) ?? "",
  )?.textContent;

test.each(["automations/five", "automations/none", "improvement/to-review"])(
  "New loop in the head of %s leads to the form (AC7)",
  async (state) => {
    await open(state);
    expect(
      within(main()).getByRole("link", { name: "New loop" }),
    ).toHaveProperty("pathname", `/${FACTORY.id}/improvement/new`);
  },
);

test("a loop that is filled in is created off, as the file beside it says, and its page opens (AC1)", async () => {
  const server = await open("improvement/new-loop");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "New self-improvement loop",
  );
  expect(screen.getByRole("banner").textContent).toContain("New loop");
  expect(
    within(main()).getByRole("switch", { name: "Turn on now" }),
  ).toHaveProperty("checked", false);
  type("Name", "Failed checks");
  const shown = file();
  await create();
  const [[path, body] = [], ...more] = server.sent;
  expect(path).toBe("/api/act/automation/create");
  expect(more).toEqual([]);
  const { factory, loop } = AutomationCreateBody.parse(body);
  expect(factory).toBe(FACTORY.id);
  expect(loop.on).toBe(false);
  expect(loopFile(loop).text).toBe(`${shown}\n`);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "Failed checks",
  );
  expect(server.services.addresses.current()).toBe(
    `/${FACTORY.id}/automations/failed-checks`,
  );
});

test("every field shows in the file beside the form (AC2)", async () => {
  await open("improvement/new-loop");
  expect(words()).toContain("automations/<name>/automation.md");
  expect(file()).toContain('displayName: "<name>"');
  type("Name", "Lint, again");
  expect(words()).toContain("automations/lint-again/automation.md");
  pick("Problem", "Rejected output");
  pick("Stage", "Implement");
  type("Problems", "5");
  type("Different tasks", "4");
  pick("Seen in the last", "30 days");
  pick("Repeat", "Every Monday");
  fireEvent.change(within(main()).getByLabelText("At"), {
    target: { value: "07:30" },
  });
  pick("Start at stage", "Triage");
  type("What to tell it", "Find the cause.");
  pick("Open at the same time", "2");
  fireEvent.click(within(main()).getByRole("switch", { name: "Turn on now" }));
  expect(file()).toBe(`---
displayName: "Lint, again"
enabled: true
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      # In UTC: 07:30 in Europe/London while it is UTC+01:00
      cron: "30 6 * * 1"
stage: "triage"
x-ofs:
  loop: self-improvement
  poll:
    watch:
      problems: "output-rejected"
      at: "implement"
      min: 5
      tasks: 4
      days: 30
    maxOpen: 2
---
Find the cause.`);
  pick("Time zone", "UTC");
  expect(file()).toContain('schedule:\n      cron: "30 7 * * 1"');
  watch(/^Failed grades/);
  pick("Scorer", "change-quality");
  expect(file()).toContain('      grades: "change-quality"\n      min: 5');
  watch(/^A command/);
  type("Command", "node list.mjs");
  expect(file()).toContain('  poll:\n    run: "node list.mjs"\n    maxOpen: 2');
}, 20_000);

test("a wrong value is said at its field once the loop is asked for, and nothing is sent (AC3)", async () => {
  const server = await open("improvement/new-loop");
  type("Problems", "0");
  expect(words()).not.toContain("Error:");
  await create();
  expect(noteOf("Name")).toBe("Error: A loop needs a name.");
  expect(noteOf("Problems")).toBe("Error: A whole number, 1 or more.");
  expect(noteOf("Different tasks")).toBeUndefined();
  watch(/^Failed grades/);
  expect(
    within(main()).getByRole("combobox", {
      name: "Scorer",
      description: "Error: Choose a scorer.",
    }),
  ).toHaveProperty("value", "");
  expect(server.sent).toEqual([]);
  type("Problems", "2");
  expect(noteOf("Problems")).toBeUndefined();
});

test("a time that was cleared keeps no loop from being created that runs every hour", async () => {
  const server = await open("improvement/new-loop");
  type("Name", "Failed checks");
  fireEvent.change(within(main()).getByLabelText("At"), {
    target: { value: "" },
  });
  await create();
  expect(words()).toContain("Error: A time, as 06:00.");
  expect(server.sent).toEqual([]);
  expect(words()).not.toContain("Next three:");
  pick("Repeat", "Every hour");
  expect(words()).toContain("Next three:");
  expect(file()).toContain('cron: "0 * * * *"');
  await create();
  expect(server.sent).toHaveLength(1);
});

test("a name that is taken is said at the name until it is changed, and the form stays (AC4)", async () => {
  await open("improvement/new-loop-taken");
  type("Name", "Failed checks");
  await create();
  expect(noteOf("Name")).toContain(
    "Error: The factory has an automation in automations/failed-checks already.",
  );
  expect(field("Name")).toHaveProperty("value", "Failed checks");
  type("Name", "Other checks");
  expect(noteOf("Name")).not.toContain("Error:");
});

test("what is wrong with the factory and no field of the form is said under the form", async () => {
  await open("improvement/new-loop-invalid");
  type("Name", "Failed checks");
  await create();
  expect(words()).toContain("does not validate without this file either");
});

test.each([
  ["new-loop-delegate", "acts as the delegate foreman-bot, and only a person"],
  ["new-loop-read-only", "was started with --read-only"],
  ["new-loop-branch", "is read from the branch main"],
])("%s: the form says why and sends nothing (AC6)", async (state, why) => {
  const server = await open(`improvement/${state}`);
  expect(words()).toContain(why);
  expect(button("Create loop").getAttribute("aria-disabled")).toBe("true");
  type("Name", "Failed checks");
  await create();
  expect(server.sent).toEqual([]);
});

test("a loop that has a change proposed starts at the stage that proposes, for any problem", async () => {
  const server = await open("improvement/new-loop");
  type("Name", "Repeated problems");
  pick("Problem", "Any problem");
  fireEvent.click(button(/^A proposal/));
  expect(button(/^A proposal/).getAttribute("aria-pressed")).toBe("true");
  // Where it starts is the factory's one stage for it, and no choice.
  expect(
    within(main()).queryByRole("combobox", { name: "Start at stage" }),
  ).toBeNull();
  expect(file()).toContain('stage: "propose"\n');
  expect(file()).toContain('problems: "any"');
  await create();
  expect(AutomationCreateBody.parse(server.sent[0]?.[1]).loop).toMatchObject({
    stage: "propose",
    watch: { kind: "problems", problems: "any" },
    on: false,
  });
});

test("a proposal is only for problems of the log, and for a factory with the stage", async () => {
  await open("improvement/new-loop");
  fireEvent.click(button(/^A proposal/));
  watch(/^A command/);
  const proposal = () => button(/^A proposal/);
  expect(proposal().getAttribute("aria-disabled")).toBe("true");
  expect(button(/^A fix task/).getAttribute("aria-pressed")).toBe("true");
  expect(file()).not.toContain("stage:");
  watch(/^Repeated problems/);
  expect(proposal().getAttribute("aria-disabled")).toBeNull();
  const stages = [{ name: "implement", starts: true }];
  expect(proposalOff(BLANK, { stages })).toContain("no stage that proposes");
  expect(proposalOff(BLANK, { stages, proposing: "propose" })).toBeUndefined();
  expect(proposalOff(BLANK, { stages: [] })).toContain("are not known");
});

test("what no loop can do yet, and a stage its task may not enter, is drawn with why and cannot be chosen", async () => {
  await open("improvement/new-loop");
  const off = (name: string) =>
    within(list(name))
      .getAllByRole<HTMLOptionElement>("option")
      .filter(({ disabled }) => disabled)
      .map(({ textContent }) => textContent);
  expect(off("Repeat")).toEqual(["After each landing · Not built yet"]);
  expect(off("Start at stage")).toEqual([
    "Land · a loop's task may not enter here",
    "Propose · a loop's task may not enter here",
  ]);
  // The loop can still watch what goes wrong in that stage.
  expect(off("Stage")).toEqual([]);
});
