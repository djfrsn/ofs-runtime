// @walks words
/**
 * What a task is called where it is listed, in the browser: the title over its ticket, what stands
 * in for a title, and the whole of one that is cut, under the pointer and at the focus.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { expect, it } from "vitest";
import { expectClean, SHOTS, watchedPage } from "../helpers.js";
import { boxOf, servedShell } from "./shell-support.js";

const { on, served } = servedShell();
mkdirSync(SHOTS, { recursive: true });

const SHORT = "Wait for the usage limit to reset";
const BARE = "Round prices the same way on every page";
const LONG =
  "Show every state of the search in the picture for the design gate";
const TIP = "[role=tooltip]";

const shot = (of: Page | Locator, name: string) =>
  of.screenshot({ path: join(SHOTS, `next-titles-${name}.png`) });

/** One state of a section of the workbench, on its first surface. */
async function onState(
  section: string,
  state: string,
  body: (drawn: Locator, page: Page) => Promise<void>,
  colorScheme: "light" | "dark" = "light",
) {
  const s = served();
  const w = await watchedPage(s, { colorScheme });
  try {
    await w.page.setViewportSize({ width: 1280, height: 860 });
    await w.page.goto(`${s.base}/workbench?section=${section}`);
    const drawn = w.page
      .getByRole("group", { name: state, exact: true })
      .first();
    await drawn.waitFor();
    await w.page.evaluate("document.fonts.ready.then(() => 0)");
    await drawn.scrollIntoViewIfNeeded();
    await body(drawn, w.page);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

/** How the first text a selector finds is set. */
const styleOf = (page: Page, selector: string, name: string) =>
  page.evaluate<string>(
    `getComputedStyle(document.querySelector(${JSON.stringify(selector)})).getPropertyValue(${JSON.stringify(name)})`,
  );
const IN_LIST = '[aria-label="Titles"] .ofs-title-text';
const REAL = `${IN_LIST}:not([data-stand-in])`;
const RECENT = "li:first-child > .shell-recent .ofs-title-text";
const STANDS = `${IN_LIST}[data-stand-in]`;

it.each(["light", "dark"] as const)(
  "a list has the title over its ticket, one line where there is none, and what stands in set lighter (%s)",
  async (scheme) => {
    await onState(
      "long-rows",
      "Titles",
      async (list, page) => {
        const rows = list.locator(".ofs-long-link");
        const titled = rows.filter({ hasText: SHORT });
        const bare = rows.filter({ hasText: BARE });
        const title = await titled.locator(".ofs-title-text").boundingBox();
        const ticket = await titled.locator(".ofs-title-ticket").boundingBox();
        const two = await titled.boundingBox();
        const one = await bare.boundingBox();
        if (!title || !ticket || !two || !one) throw new Error("not drawn");
        expect(ticket.y).toBeGreaterThanOrEqual(title.y + title.height);
        expect(ticket.x).toBe(title.x);
        expect(await bare.locator("code").count()).toBe(0);
        expect(one.height).toBeLessThan(two.height);
        expect(await list.locator("[data-stand-in]").count()).toBe(1);
        expect(await styleOf(page, STANDS, "color")).not.toBe(
          await styleOf(page, REAL, "color"),
        );
        expect(await styleOf(page, REAL, "font-weight")).toBe("600");
        expect(await styleOf(page, STANDS, "font-weight")).toBe("400");
        await shot(list, `rows-${scheme}`);
      },
      scheme,
    );
  },
);

it("a title without room is whole under the pointer and at the focus, until Escape", async () => {
  await onState("link-list", "Titles", async (list, page) => {
    // Less room than the longest title takes.
    await page.setViewportSize({ width: 900, height: 860 });
    const title = list.locator(".ofs-title-text").filter({ hasText: LONG });
    const link = list.getByRole("link").filter({ hasText: LONG });
    const tip = page.locator(TIP);
    await title.hover();
    await tip.waitFor();
    expect(await tip.innerText()).toBe(LONG);
    await shot(page, "hover");
    await page.mouse.move(2, 2);
    await expect.poll(() => tip.count()).toBe(0);
    // The keyboard's focus, and not that of a click.
    await page.keyboard.press("Tab");
    await link.focus();
    await tip.waitFor();
    expect(await tip.innerText()).toBe(LONG);
    await shot(page, "focus");
    await page.keyboard.press("Escape");
    await expect.poll(() => tip.count()).toBe(0);
    // One that is all there says nothing twice.
    await page.setViewportSize({ width: 1280, height: 860 });
    await list.locator(".ofs-title-text").filter({ hasText: SHORT }).hover();
    await page.waitForTimeout(900);
    expect(await tip.count()).toBe(0);
  });
});

it("the narrow card of a task that looks finished has all of a cut title under the pointer and at the focus", async () => {
  await on("/workbench/shell?state=dashboard/looks-finished", async (page) => {
    // Under 900 the Dashboard has the card, and only a phone lets a title wrap.
    await page.setViewportSize({ width: 700, height: 860 });
    const card = page.locator(".ofs-match-card");
    await card.waitFor();
    const whole = `${LONG}, and in the one after it, on every page there is`;
    // The made-up task has a short title: a longer one is written in its place.
    await page.evaluate(
      `document.querySelector(".ofs-match-card .ofs-title-text").textContent = ${JSON.stringify(whole)}`,
    );
    const tip = page.locator(TIP);
    await card.locator(".ofs-title-text").hover();
    await tip.waitFor();
    await shot(page, "card-hover");
    await page.mouse.move(2, 2);
    await expect.poll(() => tip.count()).toBe(0);
    await page.keyboard.press("Tab");
    await card.focus();
    await tip.waitFor();
  });
});

it("a task in a card of rows says that it has no title yet under the pointer, and a title there says nothing twice", async () => {
  await on("/workbench/shell?state=improvement/asked-waiting", async (page) => {
    const text = page.locator(".kit-entry .ofs-title-text");
    const tip = page.locator(TIP);
    await text.filter({ hasText: "Show the delivery date" }).hover();
    await page.waitForTimeout(900);
    expect(await tip.count()).toBe(0);
    await text.filter({ hasText: "Round prices" }).hover();
    await tip.waitFor();
    expect(await tip.innerText()).toContain("No title yet");
    await shot(page, "entry-hover");
  });
});

it("the sidebar has a title on two lines at most, and says all of it at the focus", async () => {
  await on("/workbench/shell?state=tasks/long-names", async (page) => {
    const recent = page.locator(".shell-recent").first();
    await recent.waitFor();
    const line = parseFloat(await styleOf(page, RECENT, "line-height"));
    const { height } = await boxOf(page, RECENT);
    expect(height).toBeLessThanOrEqual(2 * line + 1);
    expect(await recent.locator("code").count()).toBe(0);
    await page.keyboard.press("Tab");
    await recent.focus();
    await page.locator(TIP).waitFor();
    await shot(page, "sidebar");
  });
});

it("on a phone nothing is wider than the page", async () => {
  await on("/workbench/shell?state=tasks/long-names", async (page) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator(".ofs-long-link").first().waitFor();
    const wider = await page.evaluate<number>(
      "document.querySelector('main').scrollWidth - document.querySelector('main').clientWidth",
    );
    expect(wider).toBe(0);
    await shot(page, "phone");
  });
});
