/** What the Inbox says and does, in the frame over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { minutesAgo } from "../../data/made-up.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { filtersSearch, NO_FILTERS, readFilters } from "./filters.ts";
import { inboxPath } from "./reads.ts";
import { answererOf, openRows, waitedText } from "./rows.ts";
import { FACTORY, MANY, OPEN, pagesOf, WAITING } from "./seed.ts";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string, pages?: Parameters<typeof seededServer>[1]) {
  const server = seededServer(`inbox/${state}`, pages);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./inbox.tsx"));
  await pass();
  return server;
}

/** The link of a row, and not that of its pull request. */
const ROW = /^(?!Pull request )/;
const main = () => screen.getByRole("main");
const tab = (name: RegExp) => screen.getByRole("tab", { name });
const answers = () =>
  within(screen.getByRole("region", { name: "Answered gates" })).getAllByRole(
    "listitem",
  );

test.each([
  ["waiting", "checkout-limits"],
  ["nothing-waiting", "Nothing waiting on you"],
  ["answered", "Showing 20 of 44 answered gates of storefront"],
  [
    "none-answered",
    "No gate of this factory was answered in the last 90 days.",
  ],
  ["none-ever", "No gate of this factory has been answered yet."],
  ["no-match", "No answered gate matches the filters."],
  ["no-match-open", "2 gates wait on you in this factory."],
  ["long-text", "not bold"],
  ["long-text-open", "waiting 5m"],
  ["fields-absent", "Who answered is not available"],
  ["loading", "Loading the gates"],
  ["unavailable", "The control room's server does not answer"],
])("the state %s says %j, and React reports nothing", async (state, words) => {
  const reported = vi.spyOn(console, "error").mockReturnValue();
  await open(state);
  await pass(3000);
  expect(main().textContent).toContain(words);
  expect(reported.mock.calls).toEqual([]);
  reported.mockRestore();
});

test("the page is headed Inbox, counts what waits and what was answered, and each open gate leads to its task", async () => {
  await open("waiting");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Inbox");
  expect(tab(/^Open/).textContent).toContain("2");
  expect(tab(/^Answered/).textContent).toContain("44");
  expect(tab(/^Open/).getAttribute("aria-selected")).toBe("true");
  const list = screen.getByRole("list", { name: "What waits on you" });
  const links = within(list).getAllByRole("link", { name: ROW });
  expect(links.map((link) => link.getAttribute("href"))).toEqual(
    OPEN.map(({ taskId }) => `/${FACTORY.id}/tasks/${taskId}`),
  );
  // Nothing on the page answers a gate: the way to an answer is the task's page.
  expect(
    within(list).queryByRole("button", { name: /approve|reject/i }),
  ).toBeNull();
});

test("an answered gate says who answered and how, and only what the server calls a person is drawn as one", async () => {
  await open("answered");
  const [person, delegate, , script] = answers();
  // The stage is named in the title of the answer alone, so its identifier stands beside its name.
  expect(
    person?.querySelector(".ofs-answers-given")?.getAttribute("title"),
  ).toBe(
    "After the stage Scoping (scoping): Is this the right scope for the change?",
  );
  expect(person?.textContent).toContain("alex · in the control room");
  expect(person?.querySelector('[data-kind="person"]')?.textContent).toBe("A");
  expect(delegate?.textContent).toContain(
    "triage-bot · a delegate, not a person",
  );
  expect(delegate?.querySelector('[data-kind="person"]')).toBeNull();
  expect(delegate?.textContent).toContain(
    "“The issue has the label ready-to-build.”",
  );
  // A person's name on an answer no person typed.
  expect(script?.textContent).toContain("alex · a script, not a person");
  expect(script?.querySelector('[data-kind="person"]')).toBeNull();
  if (person === undefined) throw new Error("no row");
  const link = within(person).getByRole("link");
  expect(link.getAttribute("href")).toBe(`/${FACTORY.id}/tasks/t-cart-badge`);
});

test("who answered is never guessed from a kind the page does not know", () => {
  expect(answererOf({ kind: "robot", name: "x" }).kind).toBe("none");
  expect(answererOf({ kind: "unconfirmed", name: "human" })).toEqual({
    kind: "none",
    name: "human",
    how: "whether a person typed it was not recorded",
  });
  expect(answererOf(undefined).kind).toBe("none");
});

test("a person's answer names the way it came by, and a way the page does not know is not called a terminal", () => {
  expect(answererOf({ kind: "person", name: "alex" }).how).toBe(
    "in a terminal",
  );
  expect(answererOf({ kind: "person", name: "alex", via: "mcp" }).how).toBe(
    "through an MCP client",
  );
  expect(answererOf({ kind: "person", name: "alex", via: "pager" }).how).toBe(
    "through pager",
  );
});

test("the gates that wait are narrowed by the gate and by how the task was started, and counted so", async () => {
  const NOW = minutesAgo(0);
  const all = { gate: "", started: "" };
  expect(openRows(OPEN, all, NOW)).toHaveLength(2);
  expect(
    openRows(OPEN, { ...all, gate: "ship" }, NOW).map(({ text }) => text),
  ).toEqual(["gift-message"]);
  expect(
    openRows(OPEN, { ...all, started: "manual" }, NOW).map(({ text }) => text),
  ).toEqual(["checkout-limits"]);
  expect(openRows(OPEN, { gate: "ship", started: "manual" }, NOW)).toEqual([]);
  await open("no-match-open");
  // A tab that holds nothing says no number.
  expect(tab(/^Open/).textContent).toBe("Open");
  fireEvent.click(screen.getByRole("button", { name: "Clear the filters" }));
  await pass();
  expect(tab(/^Open/).textContent).toContain("2");
});

test("with two pages shown, an answer that comes is listed first and no gate is listed twice or left out", async () => {
  let gates = MANY;
  const server = seededServer("inbox/answered");
  if (server === undefined) throw new Error("no state");
  const { ask } = server.services;
  render(
    <Shell
      services={{
        ...server.services,
        ask: (path) => {
          const answer = new Map(pagesOf({}, gates)).get(path);
          return answer === undefined
            ? ask(path)
            : Promise.resolve(new Response(JSON.stringify(answer)));
        },
      }}
    />,
  );
  await act(() => import("./inbox.tsx"));
  await pass();
  fireEvent.click(screen.getByRole("button", { name: "Show 20 more" }));
  await pass();
  expect(answers()).toHaveLength(40);
  const [newest] = MANY;
  if (newest === undefined) throw new Error("no gate");
  gates = [
    { ...newest, id: "g-new", taskId: "t-new", name: "new-answer" },
    ...MANY,
  ];
  act(() => server.returnStream());
  await pass(3000);
  const links = answers().map(
    (row) => within(row).getByRole("link", { name: ROW }).textContent,
  );
  expect(links).toHaveLength(40);
  expect(new Set(links).size).toBe(40);
  expect(links.slice(0, 2)).toEqual(["new-answer", newest.name]);
  expect(main().textContent).toContain("Showing 40 of 45 answered gates");
});

test("how long a gate waited is said by its two largest parts", () => {
  const from = "2026-01-01T00:00:00.000Z";
  const after = (ms: number) => new Date(Date.parse(from) + ms).toISOString();
  expect(waitedText(from, after(20_000))).toBe("under a minute");
  expect(waitedText(from, after(12 * 60_000))).toBe("12m");
  expect(waitedText(from, after(3 * 3_600_000))).toBe("3h");
  expect(waitedText(from, after(50 * 3_600_000 + 60_000))).toBe("2d 2h");
  expect(waitedText(from, after(-1))).toBeUndefined();
  expect(waitedText("never", from)).toBeUndefined();
});

test("more of the answered gates are brought twenty at a time, each once, until all are shown", async () => {
  await open("answered");
  expect(answers()).toHaveLength(20);
  fireEvent.click(screen.getByRole("button", { name: "Show 20 more" }));
  await pass();
  expect(answers()).toHaveLength(40);
  fireEvent.click(screen.getByRole("button", { name: "Show 4 more" }));
  await pass();
  expect(answers()).toHaveLength(MANY.length);
  expect(main().textContent).toContain("Showing 44 of 44 answered gates");
  expect(screen.queryByRole("button", { name: /^Show \d+ more/ })).toBeNull();
});

test("a tab and a filter are kept in the address, and a filter asks the server", async () => {
  const asked: string[] = [];
  const server = seededServer("inbox/waiting");
  if (server === undefined) throw new Error("no state");
  const { ask } = server.services;
  render(
    <Shell
      services={{
        ...server.services,
        ask: (path) => {
          if (path.startsWith("/api/inbox?")) asked.push(path);
          return ask(path);
        },
      }}
    />,
  );
  await act(() => import("./inbox.tsx"));
  await pass();
  await pass(3000);
  const before = asked.length;
  fireEvent.click(tab(/^Answered/));
  await pass();
  expect(server.services.addresses.current()).toBe(
    `/${FACTORY.id}/inbox?tab=answered`,
  );
  // The tab asks for nothing: both lists came in one answer.
  expect(asked).toHaveLength(before);
  expect(new Set(asked)).toEqual(new Set([inboxPath(FACTORY.id, NO_FILTERS)]));
  fireEvent.click(screen.getByRole("button", { name: /Answered by/ }));
  fireEvent.click(screen.getByRole("menuitemradio", { name: "A delegate" }));
  await pass();
  expect(server.services.addresses.current()).toBe(
    `/${FACTORY.id}/inbox?tab=answered&by=delegate`,
  );
  expect(asked.at(-1)).toBe(
    inboxPath(FACTORY.id, { ...NO_FILTERS, by: "delegate" }),
  );
});

test("a gate that is answered elsewhere leaves the open ones and enters the history without a reload", async () => {
  const [path, first] = [...WAITING][0] ?? [];
  const [gate, ...rest] = OPEN;
  if (path === undefined || first === undefined || gate === undefined)
    throw new Error("no answer");
  const after = {
    ...first,
    open: rest,
    answered: [
      {
        ...gate,
        answeredAt: first.now,
        choice: "approve",
        text: "approve",
        who: { kind: "person", name: "sam", via: "cli" },
      },
      ...first.answered.slice(0, 19),
    ],
    answeredTotal: first.answeredTotal + 1,
  };
  let answered = false;
  const server = seededServer("inbox/waiting");
  if (server === undefined) throw new Error("no state");
  const { ask } = server.services;
  render(
    <Shell
      services={{
        ...server.services,
        ask: (asked) =>
          asked === path
            ? Promise.resolve(
                new Response(JSON.stringify(answered ? after : first)),
              )
            : ask(asked),
      }}
    />,
  );
  await act(() => import("./inbox.tsx"));
  await pass();
  expect(tab(/^Open/).textContent).toContain("2");
  answered = true;
  act(() => server.returnStream());
  await pass(3000);
  expect(tab(/^Open/).textContent).toContain("1");
  expect(tab(/^Answered/).textContent).toContain("45");
  const list = screen.getByRole("list", { name: "What waits on you" });
  expect(within(list).getAllByRole("link", { name: ROW })).toHaveLength(1);
  fireEvent.click(tab(/^Answered/));
  await pass();
  expect(answers()[0]?.textContent).toContain("sam · in a terminal");
});

test("the filters of an address are read back as they were written, and what names nothing is none", () => {
  const filters = {
    tab: "answered",
    gate: "ship",
    by: "script",
    started: "by:issues",
    range: "all",
    answer: "g-1",
  } as const;
  expect(readFilters(filtersSearch(filters))).toEqual(filters);
  expect(filtersSearch(NO_FILTERS)).toBe("");
  expect(readFilters("?tab=archive&by=me&started=x&range=1")).toEqual(
    NO_FILTERS,
  );
});

const sent = (row: HTMLElement) =>
  row.querySelector(".ofs-answers-given")?.getAttribute("data-sent");

test("an answer is drawn by where it sent the task, and a task an agent started says so", async () => {
  await open("answered");
  const rows = answers();
  const back = rows.filter((row) => sent(row) === "back");
  expect(back.length).toBeGreaterThan(0);
  for (const row of back) expect(row.textContent).toContain("Answer: Reject");
  expect(rows.some((row) => sent(row) === "on")).toBe(true);
  const agent = rows.find((row) => row.textContent?.includes("order-export"));
  expect(agent?.textContent).toContain("Agent session");
  // The log has only the word `agent` for it: no name is made up.
  expect(agent?.textContent).not.toContain("Agent session ·");
});

test("an answer of which the server says nothing more is on a neutral ground, with no chip", async () => {
  await open("fields-absent");
  const pills = answers().map((row) => row.querySelector(".ofs-answers-given"));
  expect(pills.map((pill) => pill?.getAttribute("data-sent"))).toEqual(
    pills.map(() => null),
  );
  expect(main().textContent).not.toContain("Agent session");
});

test("the top bar says the page stands under Tasks, the sidebar marks Tasks, and the way back leads there", async () => {
  await open("waiting");
  const crumbs = [...document.querySelectorAll(".shell-crumb")].map((crumb) =>
    crumb.textContent?.trim(),
  );
  expect(crumbs.slice(-2)).toEqual(["Tasks", "Inbox"]);
  const address = `/${FACTORY.id}/tasks`;
  expect(
    document.querySelector(".kit-nav-row[aria-current]")?.getAttribute("href"),
  ).toBe(address);
  const back = within(main()).getByRole("link", { name: "Tasks" });
  expect(back.getAttribute("href")).toBe(address);
});
