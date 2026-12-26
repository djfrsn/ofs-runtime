/** What the frame says and does, over its made-up server; its look and motion: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { OpenGate } from "../data/reads.ts";
import type { PageEntry, PageProps } from "../pages/registry.ts";
import { pageAddress } from "./address.ts";
import { gateNews } from "./gate-news.ts";
import { keptAddresses } from "./kept-addresses.ts";
import { type SeededServer, SEEDS, seededServer } from "./seed.ts";
import { SeededShell } from "./seeded.tsx";
import { browserAddresses, type Services } from "./services.ts";
import { Shell } from "./shell.tsx";

beforeEach(() => {
  vi.useFakeTimers();
  window.innerWidth = 1280;
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The shell over the made-up server of a state, with some of its services replaced. */
async function open(state: string, other: Partial<Services> = {}) {
  const server = seededServer(state);
  if (server === undefined) throw new Error(`no state ${state}`);
  const services = { ...server.services, ...other };
  const { unmount } = render(<Shell services={services} />);
  await pass();
  return { ...server, services, unmount };
}

const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
/** The pages of a factory, as the sidebar lists them. */
const pages = (factory = "storefront") =>
  within(screen.getByRole("navigation", { name: factory }));
const item = (name: RegExp, factory?: string) =>
  pages(factory).getByRole("link", { name });
const head = (name: RegExp) =>
  within(screen.getByRole("complementary", { name: "Sidebar" })).getByRole(
    "button",
    { name },
  );
/** What the top bar says of where the reader is. */
const where = () =>
  within(screen.getByRole("navigation", { name: "Where you are" }))
    .getAllByRole("listitem")
    .map((one) => one.textContent);
const at = ({ services }: Pick<SeededServer, "services">) =>
  services.addresses.current();
const toasts = () => [...document.querySelectorAll(".kit-toast")];
const gate = (id: string, name: string): OpenGate => ({
  id: `g-${id}`,
  factory: { id, name },
  taskId: `t-${id}`,
  taskTitle: "",
});

test.each([...SEEDS.keys()])(
  "the state %s is drawn and React reports nothing",
  async (state) => {
    const reported = vi.spyOn(console, "error").mockReturnValue();
    render(<SeededShell state={state} />);
    await pass(3000);
    expect(heading()).toBeTruthy();
    expect(reported.mock.calls).toEqual([]);
    reported.mockRestore();
  },
);

test("a state that does not exist is said so", () => {
  render(<SeededShell state="none" />);
  expect(heading()).toContain("There is no state “none”");
});

test.each([
  ["runner-alive", "Runner online"],
  ["runner-not-alive", "Runner offline"],
  ["runner-hands-over", "Handing over, 2 steps left"],
  ["loading", "Runner loading"],
  ["unavailable", "Runner unavailable"],
])("the top bar in the state %s says %j", async (state, words) => {
  await open(state);
  await pass(3000);
  expect(screen.getByRole("button", { name: words }).className).toBe(
    "shell-runner",
  );
});

/** The rows of the runner's popover: what each is called, what it says and what the pointer is told. */
async function runnerRows(state: string) {
  await open(state);
  fireEvent.click(screen.getByRole("button", { name: /^(Runner|Handing)/ }));
  await pass();
  const rows = screen
    .getByRole("dialog", { name: "Local runner" })
    .querySelectorAll("dl > div");
  return new Map(
    [...rows].map((row) => {
      const value = row.querySelector("dd");
      return [
        row.querySelector("dt")?.textContent,
        [value?.textContent, value?.getAttribute("title")],
      ];
    }),
  );
}

test("the runner's popover says when a task it works on last did something, and the name of the home's folder", async () => {
  const rows = await runnerRows("runner-works");
  expect(rows.get("Last activity")).toEqual(["3m ago", "2026-01-15 10:39:00"]);
  expect(rows.get("Data")).toEqual([".ofs", ".ofs"]);
});

test("the popover says how many steps a runner that hands over still has", async () => {
  const rows = await runnerRows("runner-hands-over");
  expect(rows.get("Handing over")?.[0]).toBe("2 steps left");
});

test("with no activity the popover has no row for it, and a server that names no home is said to name none", async () => {
  const rests = await runnerRows("runner-rests");
  expect([...rests.keys()]).toEqual([
    "Process",
    "Queue",
    "Parallel tasks",
    "Data",
  ]);
  cleanup();
  const older = await runnerRows("runner-alive");
  expect(older.has("Last activity")).toBe(false);
  expect(older.get("Data")).toEqual(["–", "Not recorded"]);
});

test.each([
  ["live", ""],
  ["paused", "Paused since 10:42 · retrying"],
  ["never-connected", "Never connected · retrying"],
])(
  "while the page is not live the top bar says so: %s, %j",
  async (state, words) => {
    await open(state);
    // A page that was just opened may still connect: it says nothing of it yet.
    if (state === "never-connected")
      expect(document.querySelector(".shell-live")?.textContent).toBe("");
    await pass(3000);
    expect(document.querySelector(".shell-live")?.textContent).toBe(words);
  },
);

test("the top bar says where the reader is: the factory and the page, or the page alone", async () => {
  await open("live");
  expect(where()).toEqual(["storefront", "Tasks"]);
  fireEvent.click(screen.getByRole("link", { name: "Dashboard" }));
  expect(where()).toEqual(["Dashboard"]);
  expect(document.title).toBe("(2) Dashboard · ofs control room");
  expect(
    screen
      .getByRole("link", { name: "Dashboard" })
      .getAttribute("aria-current"),
  ).toBe("page");
  // At the Dashboard the reader is in no factory: no page of one is marked.
  expect(document.querySelectorAll(".shell-pages [aria-current]")).toHaveLength(
    0,
  );
});

test("where a person starts the runner is a command to copy", async () => {
  await open("runner-not-alive");
  fireEvent.click(screen.getByRole("button", { name: /^Runner/ }));
  await pass();
  // The made-up server gives no command for the runner: the button leads to the one to copy.
  fireEvent.click(screen.getByRole("button", { name: "Start runner" }));
  await pass();
  expect(screen.getByText("ofs start").tagName).toBe("CODE");
});

test("a link goes inside the page, unless a key asks for another window", async () => {
  const opened = await open("live");
  fireEvent.click(item(/Blueprint/));
  expect(heading()).toBe("Blueprint");
  expect(document.title).toBe("(2) Blueprint · storefront · ofs control room");
  const left = fireEvent.click(item(/Metrics/), { metaKey: true });
  expect(left).toBe(true);
  expect(at(opened)).toBe("/storefront-00000001/blueprint");
  fireEvent.click(head(/^docs-site/));
  fireEvent.click(item(/Metrics/, "docs-site"));
  expect(at(opened)).toBe("/docs-site-00000002/metrics");
  expect(item(/Metrics/, "docs-site").getAttribute("aria-current")).toBe(
    "page",
  );
});

test("a gate that opens raises the count and is one toast that names its task; several are one with their count", async () => {
  const { openGates } = await open("live");
  expect(toasts()).toHaveLength(0);
  act(() => openGates(1));
  await pass();
  expect(item(/Tasks/).textContent).toBe("Tasks, 3 waiting on you");
  expect(toasts()).toHaveLength(1);
  expect(toasts()[0]?.textContent).toContain("A gate is open: checkout-limits");
  expect(
    screen.getByRole("link", { name: "Open the task" }).getAttribute("href"),
  ).toBe("/storefront-00000001/tasks/t-new2");
  await pass(10_000);
  expect(toasts()).toHaveLength(0);
  act(() => openGates(3));
  await pass();
  expect(item(/Tasks/).textContent).toBe("Tasks, 6 waiting on you");
  expect(toasts()).toHaveLength(1);
  expect(toasts()[0]?.textContent).toContain("3 gates opened");
});

test("gates of several factories name them, and lead to the Inbox of the one the reader is in", () => {
  const gates = [gate("a", "storefront"), gate("b", "docs-site")];
  expect(gateNews(gates, "b")).toMatchObject({
    title: "2 gates opened",
    description: "In storefront, docs-site",
    link: { to: { path: "/b/inbox" } },
  });
  expect(gateNews(gates, "c")?.link?.to).toMatchObject({ path: "/a/inbox" });
  // A task without a name, a ticket or a title is called by its id.
  expect(gateNews(gates.slice(1), "b")?.title).toBe("A gate is open: t-b");
  expect(gateNews([], "b")).toBeUndefined();
});

/** The start at `hash`, over a server that knows the task `t-1` and the run `r-1` of docs-site. */
async function startAt(hash: string) {
  const plain = seededServer("live")?.services;
  if (plain === undefined) throw new Error("no state live");
  plain.addresses.replace(`/${hash}`);
  const leave = vi.fn<(address: string) => void>();
  const factory = { id: "docs-site-00000002", name: "docs-site" };
  const answers = new Map([
    ["/api/task/t-1", { task: { factory } }],
    ["/api/measure", { runs: [{ factory, runId: "r-1" }] }],
  ]);
  const opened = await open("live", {
    addresses: { ...plain.addresses, leave },
    ask: (path) => {
      const answer = answers.get(path);
      return answer === undefined
        ? plain.ask(path)
        : Promise.resolve(new Response(JSON.stringify(answer)));
    },
  });
  return { address: at(opened), leave };
}

test.each([
  ["", "/storefront-00000001/dashboard"],
  ["#/inbox", "/storefront-00000001/dashboard"],
  ["#/tasks", "/storefront-00000001/all-tasks"],
  ["#/task/t-1", "/docs-site-00000002/tasks/t-1"],
  ["#/measure?run=r-1", "/docs-site-00000002/benchmarks?run=r-1"],
  // The first two tasks of the list are gone; the third is there.
  [
    "#/tasks?ids=t-gone,,t-lost,t-1",
    "/docs-site-00000002/tasks?ids=t-gone%2C%2Ct-lost%2Ct-1",
  ],
])("the start with %j goes to %s", async (hash, address) => {
  expect((await startAt(hash)).address).toBe(address);
});

test("an old address of a task that is gone is not found, and the old kit is the workbench", async () => {
  await startAt("#/task/t-gone");
  expect(heading()).toBe("Not found");
  cleanup();
  await startAt("#/tasks?ids=t-gone,t-lost");
  expect(heading()).toBe("Not found");
  cleanup();
  const { leave } = await startAt("#/kit");
  expect(leave).toHaveBeenCalledWith("/workbench");
});

test("a task id the server refuses is not found; a server that fails is asked again until it answers", async () => {
  const plain = seededServer("live")?.services;
  if (plain === undefined) throw new Error("no state live");
  let status = 400;
  const services: Services = {
    ...plain,
    ask: (path) =>
      path.startsWith("/api/task/")
        ? Promise.resolve(
            new Response(
              JSON.stringify({
                task: {
                  factory: { id: "docs-site-00000002", name: "docs-site" },
                },
              }),
              { status },
            ),
          )
        : plain.ask(path),
  };
  plain.addresses.replace("/#/task/x");
  render(<Shell services={services} />);
  await pass();
  expect(heading()).toBe("Not found");
  cleanup();
  status = 500;
  plain.addresses.replace("/#/task/t-1");
  render(<Shell services={services} />);
  await pass(5000);
  // Also while it is asked again, which takes a second here: twice in this time.
  const said = new Set<string | null>();
  for (let step = 0; step < 700; step += 1) {
    said.add(heading());
    await pass(100);
  }
  expect([...said]).toEqual(["Unavailable"]);
  status = 200;
  await pass(31_000);
  expect(plain.addresses.current()).toBe("/docs-site-00000002/tasks/t-1");
});

test("an address of no factory is not found, and leads on to one there is", async () => {
  const server = seededServer("live");
  server?.services.addresses.replace("/gone-00000009/inbox");
  render(server && <Shell services={server.services} />);
  await pass();
  expect(heading()).toBe("Not found");
  expect(screen.getByRole("navigation", { name: "storefront" })).toBeTruthy();
  fireEvent.click(screen.getByRole("link", { name: "Open the dashboard" }));
  expect(heading()).toBe("Dashboard");
});

/** A page with places of its own: it says which one the address names. */
const Places = ({ rest }: PageProps) => (
  <h1>{rest?.length ? `One: ${rest.join(", ")}` : "All of them"}</h1>
);

test("a page with places of its own gives the steps of the top bar and draws its own title", async () => {
  const server = seededServer("experimental");
  if (server === undefined) throw new Error("no such state");
  const SHOP = "storefront-00000001";
  const entry: PageEntry = {
    id: "improvement",
    places: true,
    load: async () => ({
      Page: Places,
      crumbs: ({ factory, rest = [] }) =>
        rest.length === 0
          ? []
          : [
              {
                label: "Self-improvement",
                to: pageAddress(factory, "improvement"),
              },
              { label: rest.join("/") },
            ],
    }),
  };
  server.services.addresses.replace(pageAddress(SHOP, "improvement", "p-1"));
  render(<Shell services={server.services} pages={[entry]} />);
  await pass();
  // The steps come after the factory's; the last is where the reader is, and the frame's own
  // title is not drawn over the page's.
  expect(where()).toEqual(["storefront", "Self-improvement", "p-1"]);
  expect(
    document.querySelector(".shell-crumb[aria-current]")?.textContent,
  ).toBe("p-1");
  expect(heading()).toBe("One: p-1");
  // A step with an address leads there, and the page with no part has the frame's title again.
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "Where you are" })).getByRole(
      "link",
      { name: "Self-improvement" },
    ),
  );
  await pass();
  expect(at(server)).toBe(pageAddress(SHOP, "improvement"));
  expect(where()).toEqual(["storefront", "Self-improvement"]);
  expect(
    screen.getAllByRole("heading", { level: 1 }).map((one) => one.textContent),
  ).toEqual(["Self-improvement", "All of them"]);
});

test("further parts of an address name nothing on a page that has no places of its own", async () => {
  const server = seededServer("experimental");
  if (server === undefined) throw new Error("no such state");
  const entry: PageEntry = {
    id: "improvement",
    load: async () => ({ Page: Places }),
  };
  server.services.addresses.replace(
    pageAddress("storefront-00000001", "improvement", "p-1"),
  );
  render(<Shell services={server.services} pages={[entry]} />);
  await pass();
  expect(heading()).toBe("Not found");
  expect(where().at(-1)).toBe("Not found");
});

/** Steps that read as a hook does, as the page of a task reads its name. */
const useTaskSteps = ({ factory, task }: PageProps) => {
  const [name] = useState(`Fix ${task}`);
  return [{ label: "Tasks", to: `/${factory}/tasks` }, { label: name }];
};
const taskPages: PageEntry[] = [
  { id: "tasks", load: async () => ({ Page: () => <p>The list</p> }) },
  {
    id: "tasks",
    of: "task",
    load: async () => ({ Page: () => <p>One task</p>, crumbs: useTaskSteps }),
  },
];

test("the page of one task is another than its list's, and its steps, which may read as a hook does, name the window", async () => {
  const errors = vi.spyOn(console, "error").mockImplementation(() => {});
  const server = seededServer("live");
  if (server === undefined) throw new Error("no state live");
  const { addresses } = server.services;
  // Opened at the task's own address, before any code of a page is here.
  addresses.replace("/storefront-00000001/tasks/t-1");
  render(<Shell services={server.services} pages={taskPages} />);
  expect(where()).toEqual(["Task t-1"]);
  await pass();
  // The sidebar says the factory, and the window's title does: the way to a task leaves it out.
  expect(where()).toEqual(["Tasks", "Fix t-1"]);
  expect(document.title).toBe("(2) Fix t-1 · storefront · ofs control room");
  expect(screen.getByText("One task")).toBeTruthy();
  const bar = screen.getByRole("navigation", { name: "Where you are" });
  const back = within(bar).getByRole("link", { name: "Tasks" });
  expect(back.getAttribute("href")).toBe("/storefront-00000001/tasks");
  // To the list, which gives no steps and has the frame's title, and to the task again.
  fireEvent.click(back);
  await pass();
  expect(where()).toEqual(["storefront", "Tasks"]);
  expect(document.title).toBe("(2) Tasks · storefront · ofs control room");
  expect(screen.getByText("The list")).toBeTruthy();
  expect(heading()).toBe("Tasks");
  act(() => addresses.replace("/storefront-00000001/tasks/t-1"));
  await pass();
  expect(where()).toEqual(["Tasks", "Fix t-1"]);
  expect(errors.mock.calls).toEqual([]);
  errors.mockRestore();
});

test("Back goes to the place the page was left at, and a link to the top of its page", async () => {
  const seeded = seededServer("live");
  if (seeded === undefined) throw new Error("no state live");
  const addresses = keptAddresses(seeded.services.addresses.current());
  await open("live", { addresses });
  const area = screen.getByRole("main");
  area.scrollTop = 420;
  fireEvent.click(item(/^Workers/));
  await pass();
  expect(area.scrollTop).toBe(0);
  area.scrollTop = 70;
  fireEvent.click(item(/^Tasks/));
  await pass();
  expect(area.scrollTop).toBe(0);
  act(() => addresses.back());
  await pass();
  expect(area.scrollTop).toBe(70);
  act(() => addresses.back());
  await pass();
  expect(area.scrollTop).toBe(420);
  // The same page by a link is opened at its top, whatever place it was left at before.
  fireEvent.click(item(/^Workers/));
  await pass();
  expect(area.scrollTop).toBe(0);
});

test("each entry of the browser's history has a name of its own, which replacing its address keeps", () => {
  const addresses = browserAddresses(window);
  const heard = vi.fn();
  const stop = addresses.follow(heard);
  const first = addresses.entry();
  addresses.go("/one");
  const second = addresses.entry();
  addresses.replace("/two");
  expect([addresses.current(), addresses.entry()]).toEqual(["/two", second]);
  expect(new Set(["", first, second]).size).toBe(3);
  expect(heard).toHaveBeenCalledTimes(2);
  stop();
});
