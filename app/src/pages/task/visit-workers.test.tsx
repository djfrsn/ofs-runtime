// @module-tag ordinary
/**
 * A visit in which several workers ran, two of them of one name and one whose only turn failed: the
 * conversation of each under its own line of the timeline and in its own row on the stage's page,
 * and what the address says of them. Over the made-up server; which turns are whose is the server's:
 * `test/ui/visit-workers.test.ts`. In a real browser: `test/browser/next/task-workers.test.ts`.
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
import { readTaskPlace, taskPlaceAddress } from "./place.ts";
import { InSight, openLive, pass, thought, turnOf } from "./talk.testing.tsx";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", InSight);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const FIRST = "Lifecycle worker : conversation of Implement, 2 turns";
const SECOND = "Lifecycle worker 2 : conversation of Implement, 1 turn";
const FAILED = "Docs worker : conversation of Implement, 1 turn";

async function open(place = "") {
  const server = seededServer("task/timeline-workers");
  if (server === undefined) throw new Error("no such state");
  const { addresses } = server.services;
  addresses.replace(addresses.current().replace(/\?.*/, "") + place);
  render(<Shell services={server.services} />);
  await act(() => import("./task.tsx"));
  await act(() => import("./visit.tsx"));
  await pass();
  await pass();
  return addresses;
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const press = async (part: HTMLElement) => {
  fireEvent.click(part);
  await pass();
  await pass();
};
const search = (address: string) => new URL(address, "http://x.invalid").search;
/** What the conversation under a line, or a row of the stage's page, says. */
const under = (name: string | RegExp) => {
  const area = document.getElementById(
    button(name).getAttribute("aria-controls") ?? "",
  );
  if (area === null) throw new Error(`${name} is closed`);
  return within(area).getByRole("region", { name: /^Conversation of/ });
};
/** The turns whose entries are drawn, by a thing that only one of them did. */
const has = (part: HTMLElement) => ({
  first: part.textContent.includes("Now the picture of the page"),
  second: part.textContent.includes("npm install @example/push-notifications"),
});

test("each line under three workers opens the turns of its own worker, and several are open at once (AC1, AC2)", async () => {
  const addresses = await open();
  await press(button("3 workers"));
  await press(button(FIRST));
  expect(search(addresses.current())).toBe("?conversation=4");
  expect(has(under(FIRST))).toEqual({ first: true, second: false });
  await press(button(SECOND));
  expect(search(addresses.current())).toBe("?conversation=4&conversation=4.2");
  expect(has(under(FIRST))).toEqual({ first: true, second: false });
  expect(has(under(SECOND))).toEqual({ first: false, second: true });
  expect(button(SECOND).closest("li")?.contains(under(SECOND))).toBe(true);
  // The page is the same.
  expect(document.querySelector(".ofs-visit-main")).toBeNull();
  await press(button(FIRST));
  expect(search(addresses.current())).toBe("?conversation=4.2");
});

test("an address opens the fold and the conversation of the worker it names, and no other (AC3)", async () => {
  await open("?conversation=4.2");
  expect(button("3 workers").getAttribute("aria-expanded")).toBe("true");
  expect(button(FIRST).getAttribute("aria-expanded")).toBe("false");
  expect(has(under(SECOND))).toEqual({ first: false, second: true });
  cleanup();
  // One saved when the visit had one worker is that worker's: it was the first.
  await open("?conversation=4");
  expect(has(under(FIRST))).toEqual({ first: true, second: false });
  cleanup();
  await open("?conversation=4.9");
  expect(button("3 workers").getAttribute("aria-expanded")).toBe("false");
});

test("folding the workers closes their conversations, and the address says so", async () => {
  const addresses = await open("?conversation=4&conversation=4.2");
  await press(button("3 workers"));
  expect(search(addresses.current())).toBe("");
  await press(button("3 workers"));
  expect(button(SECOND).getAttribute("aria-expanded")).toBe("false");
});

test("a worker whose only turn failed says in one line that nothing was kept (AC6)", async () => {
  await open("?conversation=4.3");
  const said = within(under(FAILED)).getAllByRole("listitem");
  expect(said.map(({ textContent }) => textContent)).toEqual([
    "Nothing was kept of this turn: it did not complete.",
  ]);
});

test("the stage's page has a conversation for each worker under its name (AC5)", async () => {
  const addresses = await open("?stage=4&conversation=open");
  const rows = screen
    .getAllByRole("button", { name: /^Conversation of/ })
    .map(({ textContent }) => textContent);
  expect(rows).toEqual([
    "Conversation of Lifecycle worker2 turns",
    "Conversation of Lifecycle worker 21 turn",
    "Conversation of Docs worker1 turn",
  ]);
  const [first, second] = [/worker ?2 turns/, /worker 2 ?1 turn/];
  expect(has(under(first))).toEqual({ first: true, second: false });
  await press(button(second));
  expect(has(under(second))).toEqual({ first: false, second: true });
  expect(search(addresses.current())).toBe(
    "?stage=4&conversation=open&conversation=open.2",
  );
  await press(button(first));
  expect(search(addresses.current())).toBe("?stage=4&conversation=open.2");
});

test("the last thought of several workers opens the conversation of the one that thought it", async () => {
  const works = "/api/task/t-depth2";
  const talk = { ...turnOf([thought(90)], true), worker: 2 };
  talk.entries = [
    { type: "thinking", at: "2026-01-15T10:00:10.000Z", newest: "Look again." },
  ];
  const answers = seededServer("task/stage-thinks")?.services.ask(works);
  const said: { task: { stageVisits: { workers?: object[] }[] } } = JSON.parse(
    (await (await answers)?.text()) ?? "",
  );
  const last = said.task.stageVisits.at(-1);
  if (last === undefined) throw new Error("no visit");
  const one = { name: "lifecycle-worker", turns: 0, turnsBegun: 1 };
  last.workers = [
    { ...one, session: "other" },
    { ...one, session: "lifecycle-worker", again: 2 },
  ];
  const turns = JSON.stringify({ turns: [talk] });
  await openLive(
    () => talk,
    "on the timeline",
    new Map([
      [works, () => new Response(JSON.stringify(said))],
      [`${works}/visit/4/conversation?worker=2`, () => new Response(turns)],
    ]),
  );
  const quote = document.querySelector<HTMLAnchorElement>(".ofs-last-thought");
  expect(quote?.getAttribute("href")).toMatch(/\?conversation=4\.2&thought=/);
  // Its fold is closed until then.
  if (quote === null) throw new Error("no thought is quoted");
  await press(quote);
  expect(under(/^Lifecycle worker 2/).textContent).toContain("Look again.");
  expect(document.querySelector(".ofs-last-thought")).toBeNull();
});

test("the address names a worker of a visit, and the first as it named the only one (AC4)", () => {
  expect(
    readTaskPlace("/f/tasks/t?conversation=3&conversation=4.1&conversation=4.2")
      .talks,
  ).toEqual(["3", "4", "4.2"]);
  expect(readTaskPlace("/f/tasks/t?conversation=4.0").talks).toEqual([]);
  const place = { stage: 4, conversations: [1, 3] };
  const address = taskPlaceAddress("f", "t", place);
  expect(address).toMatch(/\?stage=4&conversation=open&conversation=open\.3$/);
  expect(readTaskPlace(address)).toMatchObject({ ...place, talks: [] });
});
