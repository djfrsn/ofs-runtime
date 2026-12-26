/**
 * What the Settings page changes, over the made-up server: what it sends, what it says before, and
 * what it shows after. The real server and its files: `test/app/act-settings.test.ts` and
 * `test/app/act-plugins.test.ts`.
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
import {
  PARALLEL_TASKS_PATH,
  PLUGIN_DISABLE_PATH,
  PLUGIN_ENABLE_PATH,
  SOURCE_PATH,
} from "../../../../src/app/act-settings.ts";
import { noticesKept } from "../../shell/notices.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { SHOP } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`settings/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  await act(() => import("./settings.tsx"));
  await pass();
  return server;
}

const region = (name: string) =>
  within(screen.getByRole("main")).getByRole("region", { name });
const press = async (control: HTMLElement) => {
  fireEvent.click(control);
  await pass();
};
const toasts = () =>
  screen.getByRole("region", { name: "Notifications" }).textContent;

test("a step of the stepper sends the number it shall be, and the page shows the server's", async () => {
  const server = await open("machine");
  const count = within(region("Local machine")).getByRole("group", {
    name: "How many tasks run at once",
  });
  expect(count.textContent).toBe("2");
  await press(within(count).getByRole("button", { name: "One more" }));
  expect(server.sent).toEqual([[PARALLEL_TASKS_PATH, { parallelRuns: 3 }]]);
  expect(count.textContent).toBe("3");
});

test("AC5: every factory is listed with what runs, its slots and a total, and a step changes the slots of one", async () => {
  const server = await open("machine-slots");
  const slots = within(region("Slots"));
  const rows = () =>
    slots
      .getAllByRole("row")
      .map((one) => [...one.children].map(({ textContent }) => textContent));
  expect(rows()).toEqual([
    ["Factory", "Running", "Slots"],
    ["storefront", "1", "2"],
    ["docs-site", "0", "1"],
    ["release-train", "1", "3"],
    ["Total", "2", "6"],
  ]);
  const step = (name: string) => press(slots.getByRole("button", { name }));
  // Tasks keep one beside what is reserved, and one is the least there is.
  await step("Fewer slots for docs-site");
  await step("More slots for storefront");
  expect(server.sent).toEqual([
    [
      "/api/act/queue/slots",
      { factory: SHOP.id, from: 4, what: "total", slots: 3 },
    ],
  ]);
  expect(rows().at(-1)).toEqual(["Total", "2", "7"]);
  expect(slots.getByRole("status").textContent).toBe("storefront 3 slots");
});

test("the machine's number is there to read and to change also when each factory has its own", async () => {
  const server = await open("machine-slots");
  const machine = within(region("Local machine"));
  expect(machine.getByText("Parallel tasks")).toBeDefined();
  await press(machine.getByRole("button", { name: "One more" }));
  expect(server.sent).toEqual([
    ["/api/act/settings/parallel-tasks", { parallelRuns: 3 }],
  ]);
});

test("a factory whose queue cannot be read is in the table, with a mark that says so", async () => {
  await open("machine-slots-unread");
  const rows = within(region("Slots")).getAllByRole("row");
  expect(
    rows.map((row) => [...row.children].map(({ textContent }) => textContent)),
  ).toEqual([
    ["Factory", "Running", "Slots"],
    ["storefrontShares Parallel tasks", "1", "2"],
    ["docs-siteShares Parallel tasks", "0", "1"],
    ["release-train", "Cannot be read"],
    ["Total", "1", "5"],
  ]);
});

test("AC5: factories without a number of their own say that they share Parallel tasks, which is there for them", async () => {
  await open("machine");
  expect(
    within(region("Slots"))
      .getAllByRole("rowheader")
      .map(({ textContent }) => textContent),
  ).toEqual([
    "storefrontShares Parallel tasks",
    "docs-siteShares Parallel tasks",
    "release-train",
    "Total",
  ]);
  expect(region("Local machine").textContent).toContain("Parallel tasks");
});

test("a change the server refuses is said with its reason and what to do, and nothing is drawn as changed", async () => {
  await open("machine-refused");
  const local = region("Local machine");
  await press(within(local).getByRole("button", { name: "One fewer" }));
  expect(toasts()).toContain("The number of parallel tasks was not changed");
  expect(toasts()).toContain("change it by hand");
  expect(toasts()).toContain("config.yaml");
  expect(
    within(local).getByRole("group", { name: "How many tasks run at once" })
      .textContent,
  ).toBe("2");
});

test("choosing a branch says what it does, and sends nothing before it is confirmed", async () => {
  const server = await open("machine-source");
  const source = region("Read this factory from");
  const card = (name: RegExp) => within(source).getByRole("radio", { name });
  await press(card(/^Branch/));
  expect(source.textContent).toContain(
    "Tasks started from now on read the factory as it is committed on this branch. Tasks that were started before keep where they read it from.",
  );
  const confirm = () =>
    within(source).getByRole("button", { name: "Read from this branch" });
  // Without a name there is nothing to read from.
  await press(confirm());
  expect(server.sent).toEqual([]);
  // Left, it is as it was.
  await press(within(source).getByRole("button", { name: "Not now" }));
  expect(card(/^Working tree/).getAttribute("aria-checked")).toBe("true");
  await press(card(/^Branch/));
  fireEvent.change(within(source).getByLabelText("Branch"), {
    target: { value: " origin/main " },
  });
  await press(confirm());
  expect(server.sent).toEqual([
    [SOURCE_PATH, { factory: SHOP.id, from: "branch", branch: "origin/main" }],
  ]);
  expect(card(/^Branch/).getAttribute("aria-checked")).toBe("true");
  expect(source.textContent).toContain("Read fromBranch origin/main");
  expect(within(source).queryByLabelText("Branch")).toBeNull();
  // And back again.
  await press(card(/^Working tree/));
  await press(
    within(source).getByRole("button", { name: "Read from the working tree" }),
  );
  expect(server.sent.at(-1)).toEqual([
    SOURCE_PATH,
    { factory: SHOP.id, from: "checkout" },
  ]);
});

test("a delegate is told why it changes no setting, and shown the way in a terminal", async () => {
  const server = await open("machine-delegate");
  const local = region("Local machine");
  expect(local.textContent).toContain(
    "This control room acts as the delegate release-desk-bot, and only a person changes a setting.",
  );
  expect(local.textContent).toContain("config.yaml");
  await press(within(local).getByRole("button", { name: "One more" }));
  const source = region("Read this factory from");
  await press(within(source).getByRole("radio", { name: /^Branch/ }));
  expect(within(source).queryByLabelText("Branch")).toBeNull();
  expect(source.textContent).toContain("only a person changes a setting");
  expect(server.sent).toEqual([]);
});

test("the commit in use and the limits of a turn are said as values", async () => {
  await open("machine");
  const source = region("Read this factory from").textContent;
  expect(source).toContain(
    "Commit4be1f09c7d2aChecked out on try-new-prompts, with changes that are not committed. A task reads those too.",
  );
  const limits = region("Turn limits").textContent;
  expect(limits).toMatch(/Cut a turn after silence.*the runtime's\.30 min/);
  expect(limits).toMatch(/Max turn length.*No cap/);
  expect(limits).toContain("Fix testsSilent for 5 min, at most 10 min");
  const local = region("Local machine").textContent;
  expect(local).toContain(
    "A task that is queued while no runner runs waits, and starts when the runner comes back.",
  );
  const manage = within(region("Schedules")).getByRole("link");
  expect(manage.getAttribute("href")).toBe(`/${SHOP.id}/automations`);
  cleanup();
  await open("machine-branch");
  expect(region("Read this factory from").textContent).toContain(
    "Commit91c0de55aa03The branch as last fetched.",
  );
  expect(region("Turn limits").textContent).toMatch(/15 min.*1 h 30 min/);
  cleanup();
  await open("machine-branch-unread");
  expect(region("Turn limits").textContent).toContain("Not known");
});

test("the newest tasks that agents started are listed, each leading to its page", async () => {
  await open("agents");
  const list = within(region("Agent sessions")).getByRole("list", {
    name: "Recent tasks started by agent sessions",
  });
  expect(
    within(list)
      .getAllByRole("listitem")
      .map((item) => item.textContent),
  ).toEqual([
    "checkout-limitsAgent · MCP · 24m ago",
    "search-indexAgent: release-desk-bot · 1h ago",
    "Do the work of gift-messageAgent · MCP · 5h ago",
    "tax-roundingAgent · MCP · yesterday",
    "empty-cartAgent · CLI · 2d ago",
  ]);
  expect(
    within(list)
      .getByRole("link", { name: "checkout-limits" })
      .getAttribute("href"),
  ).toBe(`/${SHOP.id}/tasks/t-start0`);
  expect(region("Agent sessions").textContent).toContain(
    "2 older not listed here.",
  );
  cleanup();
  await open("agents-nothing");
  expect(region("Agent sessions").textContent).toContain(
    "No agent session has started a task here yet",
  );
});

test("a plugin is disabled with one press, and enabled once the reader has seen what it is granted", async () => {
  const server = await open("integrations-plugins");
  await act(() => import("../../contributions/slots.tsx"));
  await pass();
  const plugins = region("Plugins");
  await press(
    within(plugins).getByRole("button", {
      name: /^Disable on this factory ?: Checks$/,
    }),
  );
  const which = { factory: SHOP.id, plugin: "example.checks" };
  expect(server.sent).toEqual([[PLUGIN_DISABLE_PATH, which]]);
  await press(
    within(plugins).getByRole("button", {
      name: /^Enable on this factory ?: Quiet$/,
    }),
  );
  expect(server.sent).toHaveLength(1);
  const asked = screen.getByRole("dialog", {
    name: "Enable Quiet on this factory?",
  });
  expect(asked.textContent).toContain(
    "Permissionsstorage:own, ui:contributeEvents it readstask.created@1, task.ended@1Credentialsqa",
  );
  // It is not promised to start while something it needs has no valid value.
  expect(asked.textContent).toContain(
    "is not started until it has a valid value for the credential qa, set in a terminal",
  );
  expect(asked.textContent).not.toContain("from now on");
  await press(within(asked).getByRole("button", { name: "Enable" }));
  expect(server.sent.at(-1)).toEqual([
    PLUGIN_ENABLE_PATH,
    {
      factory: SHOP.id,
      plugin: "example.quiet",
      permissions: ["storage:own", "ui:contribute"],
      events: ["task.created@1", "task.ended@1"],
      credentials: ["qa"],
    },
  ]);
});

const notify = () =>
  within(region("Notification settings")).getByRole("switch", {
    name: "Notify through the system",
  });

test("a gate that opens is said by the system once the reader has turned that on, and leads to its task", async () => {
  const server = await open("integrations");
  const { openStorage, addresses } = server.services;
  // Off until it is turned on: only the toast says it.
  await act(async () => server.openGates(1));
  await pass();
  expect(toasts()).toContain("A gate is open");
  expect(server.said).toEqual([]);

  expect(notify().getAttribute("aria-checked")).toBe("false");
  await press(notify());
  expect(notify().getAttribute("aria-checked")).toBe("true");
  expect(noticesKept(openStorage)).toBe(true);
  // It changes nothing of the machine.
  expect(server.sent).toEqual([]);
  await act(async () => server.openGates(1));
  await pass();
  expect(server.said).toHaveLength(1);
  const [notice] = server.said;
  expect(notice).toMatchObject({
    title: "A gate is open: checkout-limits",
    body: "In storefront",
  });
  act(() => notice?.open());
  expect(addresses.current()).toMatch(/\/tasks\//);
});

test("notices are kept from the last visit, turned off again, and said to be impossible where they are", async () => {
  const server = await open("notices-on");
  expect(notify().getAttribute("aria-checked")).toBe("true");
  await press(notify());
  expect(notify().getAttribute("aria-checked")).toBe("false");
  expect(noticesKept(server.services.openStorage)).toBe(false);
  await act(async () => server.openGates(1));
  await pass();
  expect(server.said).toEqual([]);
  cleanup();

  const refused = await open("notices-denied");
  await press(notify());
  expect(notify().getAttribute("aria-checked")).toBe("false");
  expect(region("Notification settings").textContent).toContain(
    "This browser does not allow them for this page.",
  );
  expect(noticesKept(refused.services.openStorage)).toBe(false);
  cleanup();

  await open("notices-none");
  expect(notify().getAttribute("aria-disabled")).toBe("true");
  expect(region("Notification settings").textContent).toContain(
    "This browser gives this page no notifications.",
  );
});
