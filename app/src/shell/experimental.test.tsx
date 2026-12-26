// @module-tag ordinary
/**
 * The experimental features: the switch, what the frame draws with it off and on, and what stays
 * either way. What each page leaves out is tested with the page.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { GATE_RIGHTS_PATH, SESSION_PATH } from "../../../src/app/act.ts";
import { automationPath, automationsPath } from "../pages/automations/reads.ts";
import { PERSON, SHOP } from "../pages/automations/seed.ts";
import type { PageState } from "../pages/bench.ts";
import { BENCHES } from "../pages/benches.ts";
import { HEALING, LOOPS } from "../pages/improvement/seed-automations.ts";
import { OPEN, pagesOf } from "../pages/inbox/seed.ts";
import { BUILT_PAGES } from "../pages/registry.ts";
import type { PageId } from "./address.ts";
import {
  EXPERIMENTAL,
  experimentalOn,
  isExperimental,
  switchExperimental,
} from "./experimental.ts";
import { nameOfPage } from "./navigation.ts";
import { seededServer } from "./seed.ts";
import type { Services } from "./services.ts";
import { Shell } from "./shell.tsx";

// The code of the pages comes in real time, which the made-up clock does not wait for.
beforeAll(
  async () => void (await Promise.all(BUILT_PAGES.map((one) => one.load()))),
);
beforeEach(() => {
  vi.useFakeTimers();
  window.innerWidth = 1280;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The shell over a made-up server; `asked` has every path the page asked it for. */
async function open(
  state: string,
  {
    pages = BENCHES,
    ...other
  }: Partial<Services> & {
    pages?: Parameters<typeof seededServer>[1];
  } = {},
) {
  const server = seededServer(state, pages);
  if (server === undefined) throw new Error(`no state ${state}`);
  const asked: string[] = [];
  const services: Services = {
    ...server.services,
    ask: (path) => {
      asked.push(path);
      return server.services.ask(path);
    },
    ...other,
  };
  render(<Shell services={services} />);
  await pass();
  return { ...server, services, asked };
}

const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const main = () => screen.getByRole("main");
const listed = () =>
  within(screen.getByRole("navigation", { name: "storefront" }))
    .getAllByRole("link")
    .map((link) => link.querySelector(".kit-nav-label")?.textContent);

const CORE = [
  "New task",
  "Tasks",
  "Blueprint",
  "Workers",
  "Automations",
  "Metrics",
  "Factory definition",
  "Factory settings",
];
const ALL = CORE.toSpliced(5, 0, "Scorers", "Self-improvement", "Benchmarks");

const storage = () => {
  const kept = new Map<string, string>();
  return {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
};

/** A browser that keeps nothing. */
const blocked = () => {
  throw new Error("blocked");
};

test("they are off in a new browser, and a choice is kept in its storage", () => {
  const kept = storage();
  const first = () => kept;
  expect(experimentalOn(first)).toBe(false);
  switchExperimental(first, true);
  // Another visit of the same browser.
  expect(experimentalOn(() => kept)).toBe(true);
  switchExperimental(first, false);
  expect(experimentalOn(() => kept)).toBe(false);
});

test("where the browser keeps nothing the choice holds until the page is closed", () => {
  expect(experimentalOn(blocked)).toBe(false);
  switchExperimental(blocked, true);
  expect(experimentalOn(blocked)).toBe(true);
  switchExperimental(blocked, false);
  expect(experimentalOn(blocked)).toBe(false);
});

test("the list has the three features and no page of the core", () => {
  expect(EXPERIMENTAL.map(nameOfPage)).toEqual([
    "Scorers",
    "Benchmarks",
    "Self-improvement",
  ]);
  expect(isExperimental("metrics")).toBe(false);
});

test("in a new browser the sidebar has the core pages alone, and nothing is asked about proposals", async () => {
  const { asked } = await open("live");
  expect(listed()).toEqual(CORE);
  expect(asked.filter((path) => path.includes("proposals"))).toEqual([]);
  cleanup();
  const on = await open("experimental");
  expect(listed()).toEqual(ALL);
  expect(on.asked.some((path) => path.includes("proposals"))).toBe(true);
});

test("the list of shortcuts names none of them, off or on", async () => {
  for (const state of ["live", "experimental"]) {
    await open(state);
    fireEvent.keyDown(document.body, { key: "?", shiftKey: true });
    await pass();
    const list = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    expect(list.textContent).toContain("Blueprint of the factory");
    expect(list.textContent).not.toMatch(/scorer|benchmark|improvement/i);
    cleanup();
  }
});

test.each([
  "new-task",
  "tasks",
  "blueprint",
  "workers",
  "automations",
  "metrics",
  "definition",
  "settings",
] satisfies PageId[])("while they are off, the page %s opens", async (page) => {
  const { services } = await open("live");
  act(() => services.addresses.go(`/${SHOP.id}/${page}`));
  await pass();
  expect(main().textContent).not.toContain("Experimental, switched off");
  // The made-up server has no answer for some of the pages: such a page stays at loading, where its
  // title is laid out and hidden from the reader.
  const title = screen.getByRole("heading", { level: 1, hidden: true });
  expect(title.textContent).not.toBe("Not found");
});

test.each([
  ["scorers", "Scorers"],
  ["benchmarks/checkout/r-1", "Benchmarks"],
  ["improvement/p-1", "Self-improvement"],
])(
  "the address %s says that the feature is switched off, reads nothing of it and leads to the switch",
  async (address, name) => {
    const { services, asked } = await open("live");
    asked.length = 0;
    act(() => services.addresses.go(`/${SHOP.id}/${address}`));
    await pass();
    expect(heading()).toBe(name);
    expect(main().textContent).toContain("Experimental, switched off");
    expect(main().textContent).not.toContain("no page at this address");
    expect(asked.filter((path) => /measure|improve|bench/.test(path))).toEqual(
      [],
    );
    fireEvent.click(
      within(main()).getByRole("link", { name: "Experimental settings" }),
    );
    expect(services.addresses.current()).toBe(
      `/${SHOP.id}/settings/app/experimental`,
    );
  },
);

const toggle = () =>
  within(main()).getByRole("switch", {
    name: "Scorers, benchmarks and self-improvement",
  });

test("the switch shows and hides the pages at once, sends nothing, and the next visit has the choice", async () => {
  const { services, sent } = await open("settings/app");
  await act(() => import("../pages/settings/settings.tsx"));
  await pass();
  expect(listed()).toEqual(CORE);
  expect(toggle().getAttribute("aria-checked")).toBe("false");
  fireEvent.click(toggle());
  expect(toggle().getAttribute("aria-checked")).toBe("true");
  expect(listed()).toEqual(ALL);
  await pass();
  expect(sent).toEqual([]);
  cleanup();
  const { openStorage } = services;
  await open("live", { openStorage: () => openStorage() });
  expect(listed()).toEqual(ALL);
  cleanup();
  await open("settings/app", { openStorage });
  await pass();
  fireEvent.click(toggle());
  expect(listed()).toEqual(CORE);
});

test("a choice made in another tab is followed", async () => {
  const { services } = await open("live");
  act(() => {
    services.openStorage().setItem("ofs-app-experimental", "on");
    window.dispatchEvent(new Event("storage"));
  });
  expect(listed()).toEqual(ALL);
});

/** A bench with one state more of a page. */
const withState = (page: string, state: PageState) => ({
  ...BENCHES,
  [page]: new Map([["here", state]]),
});

test("while they are off, a self-improvement loop is among the automations, and its page has its switch", async () => {
  const answers = new Map<string, object>([
    [SESSION_PATH, PERSON],
    [automationsPath(SHOP.id), LOOPS],
    [
      automationPath(SHOP.id, HEALING.name),
      {
        now: LOOPS.now,
        polling: true,
        factory: SHOP,
        automation: HEALING,
        polls: [],
        total: 0,
        limit: 20,
        day: { polls: 0, failed: 0 },
      },
    ],
  ]);
  const { services } = await open("automations/here", {
    pages: withState("automations", { name: "Loops", answers }),
  });
  await act(() => import("../pages/automations/automations.tsx"));
  await pass();
  expect(listed()).toEqual(CORE);
  const link = within(main()).getByRole("link", { name: /^Self-healing/ });
  fireEvent.click(link);
  await pass();
  expect(services.addresses.current()).toBe(
    `/${SHOP.id}/automations/self-healing`,
  );
  const loop = within(main()).getByRole("switch", { name: /^On: / });
  expect(loop).toHaveProperty("checked", true);
  expect(loop).toHaveProperty("disabled", false);
});

test("while they are off, a proposal that waits is among the questions to a person, and is answered there", async () => {
  const [gate] = OPEN;
  if (gate === undefined) throw new Error("no gate");
  const proposal = {
    ...gate,
    name: "Have the implementer run the tests",
    stage: "propose",
    gate: "proposal",
    question: "Start a task for this proposal?",
    answers: ["approve", "revise", "reject"],
  };
  const { sent } = await open("inbox/here", {
    pages: withState("inbox", {
      name: "A proposal",
      at: `inbox?answer=${gate.id}`,
      answers: new Map<string, object>([
        ...pagesOf({}, [], { open: [proposal] }),
        [SESSION_PATH, PERSON],
        [
          `${GATE_RIGHTS_PATH}/${gate.id}`,
          { may: true, choices: proposal.answers },
        ],
      ]),
      act: { status: 200, says: { gate: { id: gate.id }, runnerAlive: true } },
    }),
  });
  await act(() => import("../pages/inbox/inbox.tsx"));
  await pass();
  expect(listed()).toEqual(CORE);
  expect(main().textContent).toContain("Have the implementer run the tests");
  const form = within(main()).getByRole("group", {
    name: /^Answer the gate proposal/,
  });
  fireEvent.click(within(form).getByRole("radio", { name: "approve" }));
  fireEvent.click(within(form).getByRole("button", { name: /^Answer/ }));
  await pass();
  expect(sent).toEqual([
    ["/api/act/answer", { gate: gate.id, choice: "approve" }],
  ]);
});
