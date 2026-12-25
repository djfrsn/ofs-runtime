/** The tasks that look finished in the Inbox: one, several, and what stands where they do not. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { madeUpMatches } from "../../data/made-up-matches.ts";
import { madeUpOverview } from "../../data/made-up.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { LooksFinished, partsOf, withMatches } from "./looks-finished.tsx";
import { needsOf } from "./needs.ts";
import { dashboardQuery } from "./reads.ts";

const WIDE = window.innerWidth;
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.innerWidth = WIDE;
});

async function open(state: string) {
  const server = seededServer(`dashboard/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  await act(() => import("./dashboard.tsx"));
  await act(() => vi.advanceTimersByTimeAsync(1000));
}

const inbox = () => screen.getByRole("region", { name: /^Inbox/ });
const hrefOf = (name: string | RegExp) =>
  screen.getByRole("link", { name }).getAttribute("href");
const SIX = "6 failed tasks look finished";

test("one is a row with what was found, and both its name and Check lead to the question", async () => {
  await open("looks-finished");
  expect(inbox().textContent).toContain(
    "search-indexLooks finished: something very like its work was found7c03e9a on main has 98% of its lines · storefront · 3dCheck",
  );
  expect(hrefOf("Check")).toMatch(/^\/storefront-[0-9a-f]+\/tasks\/t-look1$/);
  // It is not asked about as a failed task too.
  expect(inbox().textContent).not.toContain("Failed at unit-tests");
});

test("several are one item that opens to them, the most alike first, and begins with that one", async () => {
  await open("looks-finished-several");
  expect(inbox().textContent).toContain("storefront · most alike first");
  expect(screen.queryByRole("list", { name: SIX })).toBeNull();
  const button = screen.getByRole("button", { name: SIX });
  expect(button.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(button);
  const list = screen.getByRole("list", { name: SIX });
  expect([...list.children].map((row) => row.textContent)).toEqual([
    "search-index X-search-index98% on main7c03e9a3d",
    "gift-message X-gift-message96% on main4d9a1164d",
    "tax-rounding X-tax-rounding94% on main1be7c9e5d",
    "order-export X-order-export88% on main77fa2106d",
    "photo-links X-photo-links71% on mainc0a3f4e8d",
    "cart-memory X-cart-memory62% on main5e2b70cyesterday",
  ]);
  expect(hrefOf("Check one by one")).toMatch(/\/tasks\/t-look1$/);
  expect(hrefOf("cart-memory X-cart-memory")).toMatch(/\/tasks\/t-look6$/);
  fireEvent.click(button);
  expect(screen.queryByRole("list", { name: SIX })).toBeNull();
});

test("where nothing else waits, the Inbox does not say that nothing waits", async () => {
  await open("looks-finished-alone");
  expect(inbox().textContent).toContain("2 failed tasks look finished");
  expect(inbox().textContent).not.toContain("Nothing waiting on you");
});

test("narrow: one is a card that asks, and the way to its question", async () => {
  window.innerWidth = 390;
  await open("looks-finished");
  const card = screen.getByRole("link", { name: /Is it finished\?$/ });
  expect(card.textContent).toBe(
    "Looks finished: something very like its work was found3dsearch-index X-search-index7c03e9a on main has 98% of its lines. Is it finished?",
  );
  expect(card.getAttribute("href")).toMatch(/\/tasks\/t-look1$/);
});

/** What the page reads of an overview with these. */
function read(looksFinished: unknown) {
  const { select } = dashboardQuery(() => Promise.reject(new Error("unused")));
  if (select === undefined) throw new Error("it selects nothing");
  return select({ ...madeUpOverview({}), looksFinished });
}

test("with a cancelled one they are tasks, and over two factories their number is said", () => {
  const [one, two] = madeUpMatches(2);
  if (one === undefined || two === undefined) throw new Error("two are made");
  const data = read([
    { ...one, status: "cancelled" },
    { ...two, factory: { id: "docs-site-1", name: "docs-site" } },
  ]);
  const { matches } = partsOf(withMatches([], data.looksFinished));
  render(<LooksFinished matches={matches} now={data.now} narrow={false} />);
  screen.getByRole("button", { name: "2 tasks look finished" });
  screen.getByText("2 factories · most alike first");
});

test("a server that does not say, or says it in a way this page does not know, has none", () => {
  expect(read(undefined).looksFinished).toEqual([]);
  expect(read([{ id: "t-1" }]).looksFinished).toEqual([]);
});

test("a failed task of another factory with the same id still waits", () => {
  const [one] = madeUpMatches(1);
  if (one === undefined) throw new Error("one is made");
  const data = read([one]);
  const failed = [
    { ...one, id: one.id, title: "Its own" },
    { ...one, factory: { id: "docs-site-1", name: "docs-site" } },
  ];
  expect(needsOf({ ...data, failed }).map(({ of }) => of)).toEqual([
    "docs-site",
  ]);
});
