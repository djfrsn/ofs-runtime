/**
 * The Inbox over the fixture home, in a real browser: what it asks the server, and what the live
 * stream changes. A gate that is answered elsewhere leaves the open ones and enters the history
 * without a reload, and nothing moves while the reader is at the list. Every test ends by checking
 * that the policy was not violated and that every request was a GET (`shell-support.ts`). Its
 * states and its sizes: `inbox.test.ts`.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import type { InboxHistoryResponse } from "../../../src/ui/server/api/inbox-history-types.js";
import { appendError, taskId } from "../app/support-tasks.js";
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
  it("asks the server for the gates of its factory in the range, and a tab asks nothing more", async () => {
    const asked: string[] = [];
    await on(
      `/${factory("storefront")}/inbox`,
      async (page) => {
        await page.locator(OPEN).first().waitFor();
        await answered(page).click();
        await page.locator(".ofs-answers-row").first().waitFor();
        expect(new URL(page.url()).search).toBe("?tab=answered");
        await open(page).click();
        await page.locator(OPEN).first().waitFor();
        expect(asked).toEqual([
          `/api/inbox?factory=${factory("storefront")}&answered=20&days=90`,
        ]);
      },
      {
        before: async (page) => {
          // The stream's first word has everything read again (data/live.ts): with a stream that
          // says nothing, what is asked is what the page itself asks.
          await page.route("**/api/live", (route) =>
            route.fulfill({
              contentType: "text/event-stream",
              body: ": quiet\n\n",
            }),
          );
          page.on("request", (request) => {
            const { pathname, search } = new URL(request.url());
            if (pathname === "/api/inbox") asked.push(pathname + search);
          });
        },
      },
    );
  });

  it("a filter asks the server, and only gates it names are listed", async () => {
    await on(`/${factory("storefront")}/inbox?tab=answered`, async (page) => {
      const rows = page.locator(".ofs-answers-row");
      await rows.first().waitFor();
      await page.getByRole("button", { name: /Answered by/ }).click();
      const narrowed = page.waitForResponse((response) =>
        new URL(response.url()).search.includes("by=person"),
      );
      await page.getByRole("menuitemradio", { name: "A person" }).click();
      await narrowed;
      await expect
        .poll(() => new URL(page.url()).search)
        .toBe("?tab=answered&by=person");
      // Fewer than before, and every one of them a person's.
      const kinds = () =>
        rows
          .locator(".ofs-answers-mark")
          .evaluateAll((marks) => [
            ...new Set(marks.map((mark) => mark.getAttribute("data-kind"))),
          ]);
      await expect.poll(kinds).toEqual(["person"]);
      expect(await count(answered(page))).toBe(await rows.count());
    });
  });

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

  it("a gate that is answered elsewhere leaves the open ones and enters the history without a reload", async () => {
    await onAnswering("", async (page, now) => {
      const [waiting, done] = [
        await count(open(page)),
        await count(answered(page)),
      ];
      expect(waiting).toBeGreaterThan(0);
      const rows = await page.locator(OPEN).count();
      expect(rows).toBe(waiting);
      let loaded = 0;
      page.on("load", () => {
        loaded += 1;
      });
      await page.mouse.move(0, 0);
      now();
      await expect.poll(() => count(open(page))).toBe(waiting - 1);
      expect(await count(answered(page))).toBe(done + 1);
      await expect.poll(() => page.locator(OPEN).count()).toBe(rows - 1);
      await answered(page).click();
      const first = page.locator(".ofs-answers-row").first();
      await expect.poll(() => first.innerText()).toMatch(/answered-elsewhere/);
      expect(await first.innerText()).toMatch(/sam · in a terminal/);
      expect(loaded).toBe(0);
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
  it("a gate that waits is followed by keyboard to its task, on a card whose button is a part of the link", async () => {
    await on(`/${factory("storefront")}/inbox`, async (page) => {
      const card = page.locator(OPEN).first();
      await card.waitFor();
      expect(await card.innerText()).toMatch(/waiting .+\n?Review gate/);
      // The one button of a card shows its form, and is no part of the link.
      expect(await card.locator("button").count()).toBe(0);
      const address = await card.getAttribute("href");
      expect(address).toMatch(/^\/[^/]+\/tasks\/t-[^/]+$/);
      await card.focus();
      await page.keyboard.press("Enter");
      await expect.poll(() => pathOf(page)).toBe(address);
    });
  });

  it("stands under Tasks: the top bar says so, the sidebar marks Tasks, and the Tasks page leads to the history", async () => {
    await on(`/${factory("storefront")}/tasks`, async (page) => {
      await page.getByRole("link", { name: "Gate history" }).click();
      await page.locator(".ofs-answers-row").first().waitFor();
      expect(pathOf(page)).toBe(`/${factory("storefront")}/inbox`);
      expect(new URL(page.url()).search).toBe("?tab=answered");
      expect(await page.getByRole("heading", { level: 1 }).innerText()).toBe(
        "Inbox",
      );
      const crumbs = await page.locator(".shell-crumb").allInnerTexts();
      expect(crumbs.map((crumb) => crumb.trim()).slice(-2)).toEqual([
        "Tasks",
        "Inbox",
      ]);
      expect(
        await page.locator(".shell-pages [aria-current]").allInnerTexts(),
      ).toEqual([expect.stringMatching(/^Tasks/)]);
      // The way back beside the title.
      await page.locator("main").getByRole("link", { name: "Tasks" }).click();
      await expect
        .poll(() => pathOf(page))
        .toBe(`/${factory("storefront")}/tasks`);
    });
  });
});
