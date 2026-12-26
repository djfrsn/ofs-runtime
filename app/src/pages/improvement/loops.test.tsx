/** The list of loops on the Self-improvement page, in the frame over its made-up server; its look: `test/browser/next/`. */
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
  AUTOMATION_SWITCH_PATH,
  COMPLAINTS_SWITCH_PATH,
} from "../../../../src/app/act-automation-file.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { complaintsRow, loopRow, watchesWords } from "./loop-words.ts";
import { FACTORY } from "./seed.ts";
import { HEALING, LOOP_TASK } from "./seed-automations.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`improvement/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The pages' own code is loaded in real time, which no fake timer passes.
  await act(() => import("./improvement.tsx"));
  await act(() => import("../automations/automations.tsx"));
  await act(() => import("../task/task.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const loops = () =>
  within(
    screen.getByRole("list", { name: "Loops of this factory" }),
  ).getAllByRole("listitem");
/** What a row says, cell by cell. */
const said = (row: HTMLElement) => ({
  title: row.querySelector(".ofs-loop-title")?.textContent,
  watches: row.querySelector(".ofs-loop-watches")?.textContent,
  facts: [...row.querySelectorAll(".ofs-loop-fact")].map(
    (fact) => fact.textContent,
  ),
  on: within(row).getByRole<HTMLInputElement>("switch").checked,
});
const rowOf = (title: string) => {
  const row = loops().find((one) => said(one).title === title);
  if (row === undefined) throw new Error(`no loop ${title}`);
  return row;
};
const press = async (title: string, on: string) => {
  fireEvent.click(
    within(rowOf(title)).getByRole("switch", {
      name: `${on === "on" ? "Off" : "On"}: ${title}`,
    }),
  );
  await pass();
  const dialog = screen.getByRole("dialog", {
    name: `Switch ${title} ${on}?`,
  });
  return within(dialog);
};

test("each loop says what it watches, what it starts, when it ran and runs, and whether it is on (AC1)", async () => {
  await open("loops");
  expect(loops().map(said)).toEqual([
    {
      title: "Budgets after a landing",
      watches: "A budget is broken on main",
      facts: ["Starts Fix task", "Last run Failed 3h ago", "Next run In 1m"],
      on: true,
    },
    {
      title: "Failed grades",
      watches: "Tasks the scorer quality failed",
      facts: ["Starts Proposal", "Last run Never", "Next run Off"],
      on: false,
    },
    {
      title: "Repeated problems",
      watches: "Failures that repeat across tasks",
      facts: ["Starts Proposal", "Last run Never", "Next run Off"],
      on: false,
    },
    {
      title: "Self-healing",
      watches: "A required check failed on main",
      facts: ["Starts Fix task", "Last run 4m ago", "Next run In 1m"],
      on: true,
    },
    {
      title: "Agents' complaints",
      watches: "What slowed the agents down. You choose what is fixed",
      facts: ["Starts Nothing", "Last run –", "Next run Each stage"],
      on: true,
    },
  ]);
  // The page's cards, in the order of the drawing.
  const titles = [...main().querySelectorAll(".kit-with-aside-main h2")].map(
    (title) => title.textContent,
  );
  expect(titles).toEqual(["To review", "In flight", "Loops"]);
  expect(
    main().querySelector(".kit-with-aside-main")?.lastElementChild,
  ).toHaveProperty("tagName", "DETAILS");
});

test("each loop can be run now, and the complaints, which have no run, cannot", async () => {
  await open("loops");
  const card = within(screen.getByRole("region", { name: "Loops" }));
  expect(card.getAllByRole("button")).toHaveLength(4);
  for (const title of [
    "Budgets after a landing",
    "Failed grades",
    "Repeated problems",
    "Self-healing",
  ])
    expect(
      within(rowOf(title)).getByRole("button", {
        name: new RegExp(`^Run now ?: runs ${title} once$`),
      }),
    ).toBeDefined();
});

test("a loop whose scorer is not validated says so, and its page says why (AC8)", async () => {
  await open("loops");
  expect(rowOf("Failed grades").textContent).toContain(
    "Needs a validated scorer",
  );
  expect(rowOf("Repeated problems").textContent).not.toContain("Needs");
  fireEvent.click(
    within(rowOf("Failed grades")).getByRole("link", {
      name: /^Failed grades/,
    }),
  );
  await pass();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "Failed grades",
  );
  expect(main().textContent).toContain(
    "starts nothing until then: the scorer quality is not validated: 6 more labels needed (14 of 20).",
  );
});

test("the page of a loop says what it watches, how much is enough and what follows", async () => {
  await open("loops");
  fireEvent.click(
    within(rowOf("Repeated problems")).getByRole("link", {
      name: /^Repeated problems/,
    }),
  );
  await pass();
  for (const words of [
    "Failures that repeat across tasks",
    "3 problems of one kind from 2 tasks in the last 14 days",
    "proposes one change, which waits for your answer",
    "Its tasks open at once",
  ])
    expect(main().textContent).toContain(words);
});

test("the switch of a row writes the automation's file, and the row shows what it says then (AC3)", async () => {
  const server = await open("loops");
  const dialog = await press("Repeated problems", "on");
  expect(server.sent).toEqual([]);
  fireEvent.click(dialog.getByRole("button", { name: "Switch on" }));
  await pass();
  expect(server.sent).toEqual([
    [
      AUTOMATION_SWITCH_PATH,
      { factory: FACTORY.id, automation: "repeated-problems", on: true },
    ],
  ]);
  expect(said(rowOf("Repeated problems"))).toMatchObject({
    on: true,
    facts: [
      "Starts Proposal",
      "Last run Never",
      expect.stringMatching(/^Next run In 1h/),
    ],
  });
});

test("the switch of the complaints writes the factory's own setting, and says what waits for it", async () => {
  const server = await open("loops");
  const dialog = await press("Agents' complaints", "off");
  expect(screen.getByRole("dialog").textContent).toContain("ofs accept");
  fireEvent.click(dialog.getByRole("button", { name: "Switch off" }));
  await pass();
  expect(server.sent).toEqual([
    [COMPLAINTS_SWITCH_PATH, { factory: FACTORY.id, on: false }],
  ]);
  expect(said(rowOf("Agents' complaints"))).toMatchObject({ on: false });
});

test("a delegate is told why it switches none, and nothing is sent (AC4)", async () => {
  const server = await open("loops-delegate");
  const dialog = await press("Repeated problems", "on");
  expect(screen.getByRole("dialog").textContent).toContain(
    "foreman-bot, and only a person switches an automation",
  );
  expect(dialog.queryByRole("button", { name: "Switch on" })).toBeNull();
  expect(server.sent).toEqual([]);
});

test("a loop names the task it started, and the task names the loop (AC9)", async () => {
  const server = await open("loops");
  fireEvent.click(
    within(rowOf("Self-healing")).getByRole("link", {
      name: "Mend the date test",
    }),
  );
  await pass();
  expect(server.services.addresses.current()).toBe(
    `/${FACTORY.id}/tasks/${LOOP_TASK}`,
  );
  const chip = main().querySelector<HTMLElement>(".ofs-starter");
  expect(chip?.textContent).toBe("Automation: self-healing");
  act(() => chip?.focus());
  await pass();
  expect(within(main()).getByRole("tooltip").textContent).toBe(
    "Started by self-healing · Loop",
  );
});

test("a list without a loop, or that cannot be read, says so", async () => {
  await open("loops-none");
  expect(loops().map((row) => said(row).title)).toEqual(["Agents' complaints"]);
  cleanup();
  await open("loops-not-read");
  expect(screen.getByRole("region", { name: "Loops" }).textContent).toContain(
    "The loops are not known: the factory does not validate (2 errors)",
  );
  cleanup();
  // A server that does not answer for the automations.
  await open("fields-absent");
  // It is asked once more a second later, and only then known not to answer.
  await pass();
  expect(screen.getByRole("region", { name: "Loops" }).textContent).toContain(
    "The loops cannot be read",
  );
});

test("the words of a loop that asks for more than a word", () => {
  const watch = { min: 3, tasks: 2, days: 14 };
  expect(
    watchesWords({
      about: "",
      watch: { ...watch, problems: "check-failed", at: "unit-tests" },
    }),
  ).toEqual({ watches: "Failed checks, at Unit tests" });
  expect(watchesWords({ about: "", run: "npm run slow" })).toEqual({
    watches: "npm run slow",
    mono: true,
  });
  expect(watchesWords({ about: "" }).watches).toBe("Its file does not say");
  const read = { polling: true, now: HEALING.lastPoll?.at ?? "" };
  const next = (more: Partial<typeof HEALING>, polling = true) =>
    loopRow(FACTORY.id, { ...HEALING, ...more }, { ...read, polling }).next
      .text;
  expect(next({ asked: { at: read.now } })).toBe("Now, asked for");
  expect(next({ asked: { at: read.now } }, false)).toBe("Asked for, no runner");
  expect(next({}, false)).toBe("No runner");
  expect(next({ kind: "none", fires: false })).toBe("Only when asked");
  expect(next({ fires: false })).toBe("Never");
  expect(complaintsRow(false).next.text).toBe("Off");
});
