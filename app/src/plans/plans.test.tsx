// @module-tag ordinary
/** The plans of a factory on the Tasks page and the Dashboard, over the frame's made-up server. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { madeUpId } from "../data/made-up.ts";
import type { OpenStream } from "../data/live.ts";
import type { PageState } from "../pages/bench.ts";
import { seededServer } from "../shell/seed.ts";
import { Shell } from "../shell/shell.tsx";
import { PLAN_STATES, PLAN_WAY_STATES, PLANNED, plansAnswer } from "./seed.ts";
import { plansPath } from "./reads.ts";

const FACTORY = madeUpId("storefront", 0);

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

const STATES = new Map([...PLAN_STATES, ...PLAN_WAY_STATES]);

const stateOf = (id: string): PageState => {
  const state = STATES.get(id);
  if (state === undefined) throw new Error(`no state ${id}`);
  return state;
};

/** Opens a page in a state; `tell` says a message of the live stream. */
async function open(page: "tasks" | "dashboard", given: PageState) {
  const server = seededServer(`${page}/it`, {
    [page]: new Map([["it", given]]),
  });
  if (server === undefined) throw new Error("no server");
  const streams: ReturnType<OpenStream>[] = [];
  const services = {
    ...server.services,
    openStream: () => {
      const stream = server.services.openStream();
      streams.push(stream);
      return stream;
    },
  };
  render(<Shell services={services} />);
  await act(() =>
    Promise.all([
      import("../pages/tasks/tasks.tsx"),
      import("../pages/dashboard/dashboard.tsx"),
    ]),
  );
  await pass();
  return {
    services,
    tell: async (type: string, data: Readonly<Record<string, string>>) => {
      for (const stream of streams)
        act(
          () =>
            void stream.dispatchEvent(
              new MessageEvent(type, { data: JSON.stringify(data) }),
            ),
        );
      await pass();
    },
  };
}

const main = () => screen.getByRole("main");
const tabs = () =>
  screen.queryByRole("navigation", { name: "Tasks and plans" });
const plans = () => within(screen.getByRole("list", { name: "Plans" }));
const heads = () => [
  ...main().querySelectorAll<HTMLElement>("button.ofs-plans-head"),
];
const card = (name: string) => screen.getByRole("region", { name });
const button = (name: RegExp) => screen.getByRole("button", { name });
const isOpen = (name: RegExp) =>
  button(name).getAttribute("aria-expanded") === "true";
/** The row of the task with that key. */
const row = (key: string) => {
  const found = within(main()).getByText(key).closest("li");
  if (found === null) throw new Error(`no row ${key}`);
  return within(found);
};

test("AC1: Plans is a tab with an address of its own, and lists every plan in order, the first unfinished one open", async () => {
  const { services } = await open("tasks", { name: "x", answers: PLANNED });
  const nav = within(tabs() ?? document.body);
  expect(
    nav.getByRole("link", { name: "Tasks" }).getAttribute("aria-current"),
  ).toBe("page");
  fireEvent.click(nav.getByRole("link", { name: "Plans" }));
  await pass();
  expect(services.addresses.current()).toBe(`/${FACTORY}/tasks?tab=plans`);
  expect(
    heads().map((head) => [
      head.querySelector(".ofs-plans-title")?.textContent,
      head.querySelector(".ofs-plans-of")?.textContent,
      head.getAttribute("aria-expanded"),
    ]),
  ).toEqual([
    ["Notes open fast and never lose an edit", "7", "false"],
    ["Find any note in a second", "8", "false"],
    ["Reach any note or tag from the keyboard", "7 of 16", "true"],
    ["Move around a long note by its headings", "0 of 6", "false"],
    ["The same notes on every device", "2 of 8", "false"],
    ["Read and edit on a phone", "0 of 5", "false"],
    ["Catch typos, skip code", "0 of 3", "false"],
  ]);
  expect(main().textContent).toContain("24 of 53 done");
  fireEvent.click(nav.getByRole("link", { name: "Tasks" }));
  await pass();
  expect(services.addresses.current()).toBe(`/${FACTORY}/tasks`);
  expect(screen.queryByRole("list", { name: "Plans" })).toBeNull();
});

test("AC1: the address opens the list again, and a plan opens and closes", async () => {
  await open("tasks", stateOf("plans"));
  expect(screen.queryByRole("tablist", { name: "Tasks by state" })).toBeNull();
  expect(isOpen(/Find any note/)).toBe(false);
  fireEvent.click(button(/Find any note/));
  expect(isOpen(/Find any note/)).toBe(true);
  fireEvent.click(button(/Reach any note/));
  expect(isOpen(/Reach any note/)).toBe(false);
  // Paused is said once, with why once it is open.
  fireEvent.click(button(/The same notes/));
  expect(main().textContent).toContain("Until the phone app is there");
});

test("AC2: each state of a task has a mark of its own with its name, and a task that is here opens from its row", async () => {
  await open("tasks", stateOf("plans"));
  // Those that ended are one line until it is opened.
  expect(screen.queryByText("X-voice")).toBeNull();
  fireEvent.click(button(/^2 done · 1 dropped$/));
  const mark = (key: string) =>
    row(key).getAllByRole("img")[0]?.getAttribute("aria-label");
  expect({
    done: mark("X-shortcut"),
    running: mark("X-letters"),
    atItsGate: mark("X-tags"),
    byAPerson: mark("words"),
    waiting: mark("X-folder"),
    notStarted: mark("X-keep"),
    dropped: mark("X-voice"),
  }).toEqual({
    done: "Done",
    running: "Running",
    atItsGate: "Waiting on you",
    byAPerson: "Waiting on you",
    waiting: "Waiting for a task",
    notStarted: "Not started",
    dropped: "Dropped",
  });
  expect(button(/^Partly done Palette|^Running Palette/).textContent).toContain(
    "2 running2 waiting on you",
  );
  const to = (key: string) =>
    row(key)
      .queryAllByRole("link")
      .map((link) => link.getAttribute("href"));
  expect(to("X-letters")).toEqual([`/${FACTORY}/tasks/t-letters`]);
  expect(to("X-tags")).toEqual([`/${FACTORY}/tasks/t-gate`]);
  expect(to("X-shortcut")).toEqual([
    `/${FACTORY}/tasks/t-shortcut`,
    "https://github.com/example-org/storefront/pull/431",
  ]);
  // It landed without a task here: only its pull request can be opened.
  expect(to("X-recent")).toEqual([
    "https://github.com/example-org/storefront/pull/432",
  ]);
  expect(to("X-keep")).toEqual([]);
});

test("AC2: a task names the first it waits for, and the rest open under it", async () => {
  await open("tasks", stateOf("plans"));
  expect(row("X-folder").getByText("After Search inside notes")).toBeTruthy();
  expect(row("X-folder").queryByRole("button")).toBeNull();
  const more = row("X-rename").getByRole("button", { name: "2 more" });
  expect(more.textContent).toBe("+2");
  fireEvent.click(more);
  expect(
    row("X-rename")
      .getAllByRole("listitem")
      .map((one) => [
        within(one).queryByRole("img")?.getAttribute("aria-label"),
        one.textContent,
      ]),
  ).toEqual([
    ["Waiting on you", "Match note tags"],
    ["Running", "Highlight the matching letters"],
    // In no plan: by its key, and nothing is known of it.
    [undefined, "X-elsewhere"],
  ]);
});

test("AC3: a tag says the version by its fill, has its name, and the number once it is released", async () => {
  await open("tasks", stateOf("plans"));
  const tag = (name: string) => plans().getByRole("img", { name });
  const drawn = (name: string) =>
    tag(name).querySelector("svg")?.dataset["version"];
  expect(drawn("Major version")).toBe("major");
  expect(drawn("Minor version 0.2.0")).toBe("minor");
  expect(drawn("Patch")).toBe("patch");
  expect(tag("Minor version 0.2.0").textContent).toContain("0.2.0");
  expect(tag("Patch").querySelector(".ofs-plans-tip")?.textContent).toBe(
    "Patch",
  );
  // In words in the last row of the open plan alone.
  const last = main().querySelectorAll(".ofs-plans-release");
  expect([...last].map((one) => one.textContent)).toEqual([
    "Minor version 1 of 3 groups tested",
  ]);
});

test("AC4: the card of a factory with a plan names the current one and opens the list; another card says nothing", async () => {
  await open("dashboard", stateOf("plan"));
  const way = screen.getByRole("link", { name: /^Plan / });
  expect(way.textContent).toBe(
    "Plan Reach any note or tag from the keyboard 7 of 16",
  );
  expect(way.getAttribute("href")).toBe(`/${FACTORY}/tasks?tab=plans`);
  expect(card("storefront").contains(way)).toBe(true);
  expect(card("docs-site").querySelector(".ofs-plans-way")).toBeNull();
});

test("AC4: a factory without a branch of plans has no tab, and its address of plans shows the tasks", async () => {
  const answers = plansAnswer(null);
  await open("tasks", { name: "x", at: "tasks?tab=plans", answers });
  expect(tabs()).toBeNull();
  expect(screen.queryByRole("list", { name: "Plans" })).toBeNull();
  expect(main().textContent).not.toContain("plan");
  cleanup();
  await open("dashboard", { name: "x", answers });
  expect(main().querySelector(".ofs-plans-way")).toBeNull();
});

test("the Dashboard says that no plan can be read, and has no row while no plan is under way", async () => {
  await open("dashboard", stateOf("plan-unread"));
  expect(screen.getByRole("link", { name: "Plan can’t be read" })).toBeTruthy();
  cleanup();
  await open("dashboard", { name: "x", answers: plansAnswer([]) });
  expect(main().querySelector(".ofs-plans-way")).toBeNull();
});

test("AC5: a file that cannot be read is named with the reason, and the other plans stand there", async () => {
  await open("tasks", stateOf("plans-unread"));
  expect(main().textContent).toContain(
    "03-tags.yaml can’t be readgroups.0.tasks.2.key: expected string",
  );
  expect(heads()).toHaveLength(6);
  expect(isOpen(/Move around a long note/)).toBe(true);
});

test("AC6: what lands is shown without a reload, and every row that was open stays open", async () => {
  const answers = new Map(PLANNED);
  const { tell } = await open("tasks", {
    name: "x",
    at: "tasks?tab=plans",
    answers,
  });
  fireEvent.click(button(/Find any note/));
  fireEvent.click(button(/Tag pages/));
  // Every task of the open plan is done: the next one is the current plan.
  const all = JSON.stringify(PLANNED.get(plansPath(FACTORY)));
  const answer = JSON.parse(all);
  const [, , plan] = answer.plans;
  for (const group of plan.groups) {
    group.count = {
      done: group.count.total,
      running: 0,
      total: group.count.total,
    };
    for (const task of group.tasks)
      if (task.state !== "dropped") task.state = "done";
  }
  plan.count = { done: 16, running: 0, total: 16 };
  answers.set(plansPath(FACTORY), answer);
  await tell("plans", { factoryId: FACTORY });
  expect(button(/Reach any note/).textContent).toMatch(/16$/);
  for (const name of [
    /Find any note/,
    /Reach any note/,
    /Tag pages/,
    // It was opened for the reader, for the tasks that ran.
    /Palette/,
    /Move around a long note/,
  ])
    expect(isOpen(name), String(name)).toBe(true);
});

test("AC6: a task that comes to its gate is shown without a reload", async () => {
  const answers = new Map(PLANNED);
  const { tell } = await open("tasks", {
    name: "x",
    at: "tasks?tab=plans",
    answers,
  });
  const text = JSON.stringify(PLANNED.get(plansPath(FACTORY)));
  answers.set(
    plansPath(FACTORY),
    JSON.parse(
      text.replace(
        '"t-letters","status":"running"',
        '"t-letters","status":"waiting_gate"',
      ),
    ),
  );
  await tell("append", {
    factoryId: FACTORY,
    taskId: "t-letters",
    type: "gate.opened",
  });
  expect(row("X-letters").getByRole("img").getAttribute("aria-label")).toBe(
    "Waiting on you",
  );
});

test.each([
  ["plans-none", "No plan yet"],
  ["plans-long-names", "0 of 2"],
  ["plans-loading", "Loading the plans"],
] as const)("the state %s says %j, under its tab", async (state, words) => {
  await open("tasks", stateOf(state));
  expect(main().textContent).toContain(words);
  expect(tabs()).not.toBeNull();
});

test("a server that cannot answer for the plans says so there, and leaves the tasks as they are", async () => {
  await open("tasks", { name: "x", at: "tasks?tab=plans" });
  expect(main().textContent).toContain(
    "The server's answer about the plans cannot be read.",
  );
  cleanup();
  await open("tasks", { name: "x" });
  expect(tabs()).toBeNull();
});

test("the Dashboard's row has its place while a plan this browser has seen is on its way", async () => {
  await open("dashboard", stateOf("plan-loading"));
  expect(main().textContent).toContain("Loading the plan");
});
