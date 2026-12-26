// @module-tag ordinary
// @walks sections
/**
 * Tab alone comes to no tab that is off, in any row of tabs: on the page of a task, on Metrics, and
 * on the sections of the workbench that draw the kit's rows, where the walk begins after the links to
 * every section.
 */
import type { Locator, Page } from "playwright";
import { describe, expect, it } from "vitest";
import { json } from "../../ui/helpers.js";
import { framed, servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const { on, served } = servedShell();

/** The page is drawn with what it reads, and what it does when it appears is done. */
async function drawn(page: Page): Promise<void> {
  await framed(page);
  await page.locator("main :is(h1, h2)").first().waitFor();
  await settled(page);
}

/** A tab that is off. */
const OFF = "[role=tab][aria-disabled=true]";

const focused = async (tab: Locator): Promise<boolean> =>
  (await tab.and(tab.page().locator(":focus")).count()) === 1;

/** The tabs that Tab alone comes to, each once: one that is off says so. */
async function tabStops(page: Page, presses: number): Promise<string[]> {
  const stops = new Set<string>();
  for (let press = 0; press < presses; press += 1) {
    await page.keyboard.press("Tab");
    const at = await page.evaluate<string>(
      "(() => { const at = document.activeElement; return at.getAttribute('role') === 'tab' ? at.textContent + (at.getAttribute('aria-disabled') === 'true' ? ' (off)' : '') : ''; })()",
    );
    if (at !== "") stops.add(at);
  }
  return [...stops];
}

describe("the rows of tabs", () => {
  it("Tab alone comes to no tab that is off, in any row of tabs; the arrow keys reach it and its tooltip", async () => {
    const { home, base } = served();
    const [factory] = home.factories();
    if (factory === undefined) throw new Error("the fixture has no factory");
    const { tasks } = await json<{ tasks: { id: string }[] }>(
      Number(new URL(base).port),
      `/api/tasks?factory=${encodeURIComponent(factory.id)}`,
    );
    await on(`/${factory.id}/tasks/${tasks[0]?.id}`, async (page) => {
      await drawn(page);
      // The tabs of a task's page are all built: one stop for each row, the tab that is shown.
      expect(await page.locator(OFF).count()).toBe(0);
      expect(await tabStops(page, 80)).toEqual(["Timeline", "Metadata"]);
      await page.getByRole("tab", { name: "Metadata" }).focus();
      await page.keyboard.press("ArrowLeft");
      const artifacts = page.getByRole("tab", { name: "Artifacts" });
      await expect.poll(() => focused(artifacts)).toBe(true);
      expect(await artifacts.getAttribute("aria-selected")).toBe("true");
      // Metrics has kinds of measures that are not built, each a tab that is off. Scorers is one
      // more, only while the experimental features are on.
      await page.goto(`${base}/${factory.id}/metrics`);
      await drawn(page);
      expect(await page.locator(OFF).count()).toBe(2);
      expect(await tabStops(page, 80)).toEqual(["Reliability"]);
      // The workbench draws the kit's rows of tabs in every look and on every surface, and the row
      // of a side card, each with a tab that is off: Tab stops at none of them.
      for (const [section, least] of [
        ["tabs", 3],
        ["record", 2],
      ] as const) {
        await page.goto(`${base}/workbench?section=${section}`);
        await page.locator("[role=tab]").first().waitFor();
        const off = page.locator(`.bench-component ${OFF}`);
        expect(await off.count(), section).toBeGreaterThanOrEqual(least);
        const kitStops: boolean[] = [];
        // Tab goes on from the last link to a section: there is one more of them with every part of
        // the kit, so a count of presses from the top of the page would run out one day.
        const sections = page.getByRole("navigation", { name: "Sections" });
        await sections.getByRole("link").last().focus();
        // It goes on to the end of what the section draws, so that no row is left out.
        let left = false;
        for (let stop = 0; stop < 500 && !left; stop += 1) {
          await page.keyboard.press("Tab");
          const at = await page.evaluate<string>(
            "(() => { const at = document.activeElement; return at.closest('.bench-component') === null ? 'outside' : at.getAttribute('role') !== 'tab' ? 'other' : at.getAttribute('aria-disabled') === 'true' ? 'off' : 'on'; })()",
          );
          left = at === "outside";
          if (at === "on" || at === "off") kitStops.push(at === "off");
        }
        expect(left, `${section}: Tab came to the end`).toBe(true);
        // It came to the rows of tabs, and in none of them to a tab that is off.
        expect(kitStops.length, section).toBeGreaterThanOrEqual(least);
        expect(kitStops.filter(Boolean), section).toEqual([]);
      }
      // The arrow keys come to the tab of the side card that is off, and it says why it is.
      const row = page.getByRole("tablist", {
        name: "About this, on window",
      });
      const facts = row.getByRole("tab", { name: "Facts" });
      await facts.focus();
      await page.keyboard.press("ArrowLeft");
      const later = row.getByRole("tab", { name: "Not built", exact: true });
      await expect.poll(() => focused(later)).toBe(true);
      expect(await later.getAttribute("aria-disabled")).toBe("true");
      await row.getByRole("tooltip", { name: "Not built yet" }).waitFor();
      await page.keyboard.press("ArrowRight");
      expect(await focused(facts)).toBe(true);
    });
  });
});
