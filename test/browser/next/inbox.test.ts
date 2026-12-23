/**
 * The Inbox in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=inbox/<id>`), in light and in dark, where axe finds nothing; the sizes
 * of the design; and what a long answer and the keyboard do. Every test ends by checking that the
 * policy was not violated and that every request was a GET (`shell-support.ts`). Each state is also
 * written as a picture to `test-output/ui-screenshots`, for a person to look at. What the live
 * stream changes: `inbox-live.test.ts`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";
import { boxesOf } from "./tasks-support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["waiting", /Gate scope: Approve the scope before the spec is written\./],
  ["nothing-waiting", /Nothing waiting on you/],
  ["answered", /Showing 20 of 44 answered gates of storefront/],
  [
    "none-answered",
    /No gate of this factory was answered in the last 90 days\./,
  ],
  ["none-ever", /No gate of this factory has been answered yet\./],
  ["no-match", /No answered gate matches the filters\./],
  ["no-match-open", /No gate that waits matches the filters\./],
  ["long-text", /\*\*not bold\*\*/],
  ["long-text-open", /Waiting on you/],
  ["fields-absent", /Who answered is not available/],
  ["loading", /Loading the gates/],
  ["unavailable", /The control room's server does not answer/],
];

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

describe("every state of the Inbox", () => {
  for (const colorScheme of ["light", "dark"] as const)
    it.each(STATES)(
      `%s (${colorScheme}): it says so, axe finds nothing, and no policy is broken`,
      async (state, words) => {
        await on(
          `/workbench/shell?state=inbox/${state}`,
          async (page) => {
            // High enough to see the whole page in the picture.
            await page.setViewportSize({ width: 1280, height: 2200 });
            await expect
              .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
              .toMatch(words);
            await settled(page);
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `next-inbox-${state}-${colorScheme}.png`),
            });
            expect(await axeFinds(page)).toEqual([]);
            // The window, the page area and the lists are no wider than they are seen.
            const wider = await page.evaluate<number[]>(
              "[document.documentElement, ...document.querySelectorAll('main, .ofs-answers, .ofs-rows')].map((e) => e.scrollWidth - e.clientWidth)",
            );
            expect(wider.filter((width) => width > 0)).toEqual([]);
          },
          { colorScheme },
        );
      },
    );
});

const ANSWERED = "/workbench/shell?state=inbox/answered";

describe("the answered gates", () => {
  it("have the design's sizes in a window 1440 wide", async () => {
    await on(ANSWERED, async (page) => {
      await page.setViewportSize({ width: 1440, height: 1220 });
      await page.locator(".ofs-answers-row").first().waitFor();
      await settled(page);
      const one = async (selector: string) => {
        const [box] = await boxesOf(page, selector);
        if (box === undefined) throw new Error(`${selector} is not drawn`);
        return box;
      };
      const sidebar = await one(".shell-sidebar");
      const card = await one(".ofs-answers");
      const row = await one(".ofs-answers-row");
      const given = await one(".ofs-answers-given");
      const mark = await one(".ofs-answers-mark");
      const filter = await one(".ofs-filter-button");
      const tab = await one(".ofs-state-tab");
      // The card: 34 from the sidebar and from the window's edge, its rows 17 inside it.
      expect(Math.round(card.x - sidebar.width)).toBe(34);
      expect(Math.round(card.x + card.width)).toBe(1440 - 31);
      expect(Math.round(row.x - card.x)).toBe(17);
      // A row of two lines: 14 over and under, the gate and its task, the answer and who gave it.
      expect(Math.round(row.height)).toBe(80);
      expect(given.height).toBe(21);
      expect([mark.width, mark.height]).toEqual([20, 20]);
      expect(filter.height).toBe(32);
      expect(tab.height).toBe(28);
      const more = await one(".ofs-answers-foot .kit-button");
      expect(more.height).toBe(32);
    });
  });

  it("a long answer is cut, and a button of its own shows all of it; what looks like markup is text", async () => {
    await on("/workbench/shell?state=inbox/long-text", async (page) => {
      const rows = page.locator(".ofs-answers-row");
      await rows.first().waitFor();
      expect(await page.locator("main img, main script").count()).toBe(0);
      const note = rows.first().locator("blockquote");
      const cut = await note.innerText();
      expect(cut.endsWith("…”")).toBe(true);
      const all = rows.first().getByRole("button", { name: "Show all of it" });
      await all.focus();
      await page.keyboard.press("Enter");
      await rows.first().getByRole("button", { name: "Show less" }).waitFor();
      expect((await note.innerText()).length).toBeGreaterThan(cut.length);
      // The card is no wider for it.
      const wider = await page.evaluate<number>(
        "(() => { const e = document.querySelector('.ofs-answers'); return e.scrollWidth - e.clientWidth; })()",
      );
      expect(wider).toBe(0);
    });
  });

  it("twenty more are brought by the button, and then the four that are left", async () => {
    await on(ANSWERED, async (page) => {
      const rows = page.locator(".ofs-answers-row");
      await rows.first().waitFor();
      expect(await rows.count()).toBe(20);
      await page.getByRole("button", { name: "Show 20 more" }).click();
      await expect.poll(() => rows.count()).toBe(40);
      await page.getByRole("button", { name: "Show 4 more" }).click();
      await expect.poll(() => rows.count()).toBe(44);
      await page.getByText("Showing 44 of 44 answered gates").waitFor();
      expect(
        await page.getByRole("button", { name: /^Show \d+ more/ }).count(),
      ).toBe(0);
      const ids = await rows
        .getByRole("link")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
      expect(new Set(ids).size).toBe(44);
    });
  });
});

describe("the gates that wait", () => {
  it("each leads to its task, and nothing on the page answers one", async () => {
    await on("/workbench/shell?state=inbox/waiting", async (page) => {
      const list = page.getByRole("list", { name: "What waits on you" });
      await list.waitFor();
      const addresses = await list
        .getByRole("link")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
      expect(addresses).toHaveLength(2);
      for (const address of addresses)
        expect(address).toMatch(/^\/[^/]+\/tasks\/t-[^/]+$/);
      expect(await page.locator("main form, main textarea").count()).toBe(0);
    });
  });
});
