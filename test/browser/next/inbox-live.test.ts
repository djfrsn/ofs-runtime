/**
 * The Inbox over the fixture home, in a real browser: what the live stream changes, and the
 * keyboard's way to a task. An answer that comes moves nothing while the reader is at the list. Every test ends by checking
 * that the policy was not violated and that every request was a GET (`shell-support.ts`). Its
 * states and its layout: `inbox.test.ts`.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { InboxHistoryResponse } from "../../../src/ui/server/api/inbox-history-types.js";
import { appendError, taskId } from "./fixture.js";
import { pathOf, servedShell } from "./shell-support.js";
import { settled } from "./support.js";
import { boxesOf } from "./tasks-support.js";

const { on, served, factory } = servedShell();

const OPEN = ".ofs-waits-one";
const open = (page: Page) => page.getByRole("tab", { name: /^Open/ });
const answered = (page: Page) => page.getByRole("tab", { name: /^Answered/ });

/** The tabs, the filters and every row: what must not move while the reader is at them. */
const boxes = (page: Page) =>
  boxesOf(
    page,
    `main h1, .ofs-state-tabs, .ofs-state-tab, .ofs-list-bar, .ofs-filter-button, ${OPEN}, .ofs-answers-row`,
  );

/** The first open gate, as the server would say it once a person approved it in a terminal. */
function answerFirst(inbox: InboxHistoryResponse): void {
  const gate = inbox.open.shift();
  if (gate === undefined) throw new Error("the fixture has no open gate");
  inbox.answered.unshift({
    ...gate,
    answers: ["approve", "reject"],
    answeredAt: inbox.now,
    choice: "approve",
    text: "answered-elsewhere",
    by: "human",
    channel: "cli",
    interactive: true,
    who: { kind: "person", name: "sam", via: "cli" },
  });
  inbox.answeredTotal += 1;
}

/** The page over the fixture home, whose first open gate is answered once `now` was called. */
async function onAnswering(
  address: string,
  body: (page: Page, now: () => void) => Promise<void>,
): Promise<void> {
  let changed = false;
  let live: Promise<unknown> = Promise.resolve();
  await on(
    `/${factory("storefront")}/inbox${address}`,
    async (page) => {
      await open(page).waitFor();
      // The page says nowhere that it is live: the stream has answered.
      await live;
      await settled(page);
      await body(page, () => {
        changed = true;
        appendError(served(), taskId(served(), "waiting"), "something new");
      });
    },
    {
      before: async (page) => {
        live = page.waitForResponse((response) =>
          (response.headers()["content-type"] ?? "").startsWith(
            "text/event-stream",
          ),
        );
        await page.route("**/api/inbox?*", async (route) => {
          const response = await route.fetch();
          const inbox: InboxHistoryResponse = await response.json();
          if (changed) answerFirst(inbox);
          await route.fulfill({ response, json: inbox });
        });
      },
    },
  );
}

const count = async (tab: ReturnType<typeof open>) =>
  Number((await tab.innerText()).replace(/\D/g, ""));

describe("over the fixture home", () => {
  it("a row of the history is followed by keyboard to its task, and the way back leads to the history", async () => {
    await on(`/${factory("storefront")}/inbox?tab=answered`, async (page) => {
      const link = page.locator(".ofs-answers-row").first().getByRole("link");
      await link.waitFor();
      const address = await link.getAttribute("href");
      expect(address).toMatch(/^\/[^/]+\/tasks\/t-[^/]+$/);
      await link.focus();
      await page.keyboard.press("Enter");
      await expect.poll(() => pathOf(page)).toBe(address);
      await page.goBack();
      await page.locator(".ofs-answers-row").first().waitFor();
      expect(new URL(page.url()).search).toBe("?tab=answered");
    });
  });

  it("an answer that comes moves nothing while the pointer is at a row of the history, and is listed when it leaves", async () => {
    await onAnswering("?tab=answered", async (page, now) => {
      const row = page.locator(".ofs-answers-row").first();
      await row.waitFor();
      const pointed = await row.innerText();
      const done = await count(answered(page));
      await row.hover();
      const was = await boxes(page);
      now();
      await page.getByText("1 change is shown when you move away").waitFor();
      expect(await row.innerText()).toBe(pointed);
      expect(await count(answered(page))).toBe(done);
      expect(await boxes(page)).toEqual(was);
      await page.mouse.move(0, 0);
      await expect.poll(() => row.innerText()).toMatch(/answered-elsewhere/);
      expect(await count(answered(page))).toBe(done + 1);
    });
  });
});

describe("the ways to and from the Inbox", () => {
  it("a gate that waits is followed by keyboard to its task, on a link that holds no button", async () => {
    await on(`/${factory("storefront")}/inbox`, async (page) => {
      const card = page.locator(OPEN).first();
      await card.waitFor();
      // The one button of a card shows its form, and is no part of the link.
      expect(await card.locator("button").count()).toBe(0);
      const address = await card.getAttribute("href");
      expect(address).toMatch(/^\/[^/]+\/tasks\/t-[^/]+$/);
      await card.focus();
      await page.keyboard.press("Enter");
      await expect.poll(() => pathOf(page)).toBe(address);
    });
  });
});
