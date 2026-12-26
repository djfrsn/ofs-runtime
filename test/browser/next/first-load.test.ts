/**
 * What a page of the control room asks its server for when it is opened, over the fixture home in a
 * real browser: each thing once, and nothing that happens meanwhile is missed (`app/src/data/live.ts`).
 */
import type { Page, Route } from "playwright";
import { describe, expect, it } from "vitest";
import type { ImproveResponse } from "../../../src/ui/server/api-types.js";
import { appendError, taskId } from "./fixture.js";
import { boxOf, servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const { on, served, factory } = servedShell();

const LIVE = "**/api/live";
/** Longer than changes are gathered before they are read (`stale.ts`), and the reads after it. */
const A_SECOND_ROUND_MS = 1500;

/** Keeps every address of the API the page asks for, in order. */
function askedOf(page: Page): string[] {
  const asked: string[] = [];
  page.on("request", (request) => {
    const { pathname, search } = new URL(request.url());
    if (pathname.startsWith("/api/")) asked.push(pathname + search);
  });
  return asked;
}

const waiting = () =>
  `/${factory("storefront")}/tasks/${taskId(served(), "waiting")}`;

const mainText = (page: Page) => page.locator("main").innerText();

describe("the first load of a page", () => {
  it.each([
    ["the Dashboard", () => `/${factory("storefront")}/dashboard`],
    ["the Tasks page", () => `/${factory("storefront")}/tasks`],
    ["a task's page", waiting],
  ])(
    "%s asks for each thing once, and not for the report of the proposals",
    async (_, address) => {
      let asked: string[] = [];
      await on(
        address(),
        async (page) => {
          await settled(page);
          await page.waitForTimeout(A_SECOND_ROUND_MS);
          expect(asked).toContain("/api/live");
          expect(asked).toContain("/api/overview");
          expect(asked.toSorted()).toEqual([...new Set(asked)].toSorted());
          expect(
            asked.filter((path) => path.startsWith("/api/improve")),
          ).toEqual([]);
        },
        {
          before: async (page) => {
            asked = askedOf(page);
          },
        },
      );
    },
  );

  it("the sidebar says how many proposals are to review, as the report counts them", async () => {
    const docs = factory("docs-site");
    await on(
      `/${docs}/tasks`,
      async (page) => {
        const answer = await page.request.get(
          `${served().base}/api/improve?factory=${docs}`,
        );
        const { proposals }: ImproveResponse = await answer.json();
        const open = proposals.filter(({ state }) => state === "open").length;
        expect(open).toBeGreaterThan(0);
        const item = page
          .getByRole("navigation", { name: "docs-site" })
          .getByRole("link", { name: /^Self-improvement/ });
        await expect
          .poll(() => item.innerText())
          .toMatch(new RegExp(`\\b${open}\\b`));
      },
      { experimental: true },
    );
  });
});

/**
 * The page says that its list has a new event, and shows it when it is asked to. The button is
 * clicked where it is drawn, as a person does: a locator's click first scrolls to a button that is
 * out of sight, and at the end of the list the row comes by itself and the button goes away.
 */
async function showsNew(page: Page, message: string): Promise<void> {
  const latest = page.locator(".ofs-latest button");
  await latest.waitFor();
  expect(await latest.innerText()).toMatch(/Latest · 1 new/);
  await settled(page);
  const { x, y, width, height } = await boxOf(page, ".ofs-latest button");
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect.poll(() => mainText(page)).toContain(message);
}

describe("what happens while the page is not told", () => {
  /** Where an error of the task is a row of its events. */
  const events = () => `${waiting()}?stage=1&events=all`;

  it("an event between the first read of a task and the stream's beginning is shown without a reload", async () => {
    let held: Route | undefined;
    await on(
      events(),
      async (page) => {
        // The stream is late, so the page was read without it.
        await page.locator(".ofs-activity-row").first().waitFor();
        await settled(page);
        appendError(served(), taskId(served(), "waiting"), "before the hello");
        await page.waitForTimeout(A_SECOND_ROUND_MS);
        expect(await mainText(page)).not.toContain("before the hello");
        expect(held).toBeDefined();
        await held?.continue();
        await showsNew(page, "before the hello");
      },
      {
        before: async (page) => {
          await page.route(LIVE, (route) => {
            held = route;
          });
        },
      },
    );
  });

  it("a stream that was lost and comes back has everything read again", async () => {
    let again: Route | undefined;
    let asked: string[] = [];
    let connections = 0;
    await on(
      events(),
      async (page) => {
        // The first stream begins and ends at once; the browser's second is held.
        await expect.poll(() => again !== undefined).toBe(true);
        await page.locator(".ofs-activity-row").first().waitFor();
        await settled(page);
        const first = asked.splice(0).filter((path) => path !== "/api/live");
        appendError(served(), taskId(served(), "waiting"), "while it was lost");
        await page.waitForTimeout(A_SECOND_ROUND_MS);
        expect(await mainText(page)).not.toContain("while it was lost");
        expect(asked).toEqual([]);
        await again?.continue();
        await showsNew(page, "while it was lost");
        const task = `/api/task/${taskId(served(), "waiting")}`;
        for (const path of [task, "/api/overview", "/api/frame"]) {
          expect(first).toContain(path);
          await expect.poll(() => asked).toContain(path);
        }
      },
      {
        before: async (page) => {
          asked = askedOf(page);
          await page.route(LIVE, (route) => {
            connections += 1;
            if (connections > 1) {
              again = route;
              return;
            }
            return route.fulfill({
              contentType: "text/event-stream",
              body: "retry: 100\nevent: hello\ndata: {}\n\n",
            });
          });
        },
      },
    );
  });
});
