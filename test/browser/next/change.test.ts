/**
 * The colours of a diff's words, as drawn: they come after the text and move nothing. Each state
 * of the part is drawn by `every-state.ts`, with axe.
 */
import { expect, it } from "vitest";
import { boxesOf } from "./measure-support.js";
import { servedSections, settled } from "./support.js";

const onSection = servedSections();

it("a coloured word takes the room it had: every letter is one width, every line one height", async () => {
  await onSection("change", async (page) => {
    // Each change on the page is coloured by itself, one after another.
    const coloured = page.locator(".kit-change-text > [data-token]");
    await expect.poll(() => coloured.count()).toBeGreaterThan(50);
    await settled(page);
    const letters = await page.evaluate<number[]>(
      "[...document.querySelectorAll('.kit-change-text > [data-token]')].map((word) => word.getBoundingClientRect().width / word.textContent.length)",
    );
    expect(letters.length).toBeGreaterThan(50);
    const colours = await page.evaluate<number>(
      "new Set([...document.querySelectorAll('.kit-change-text > [data-token]')].map((word) => getComputedStyle(word).color)).size",
    );
    expect(colours).toBeGreaterThan(1);
    expect(new Set(letters.map((width) => width.toFixed(1))).size).toBe(1);
    const rows = await boxesOf(page, ".kit-change-line");
    expect([...new Set(rows.map(({ height }) => height))]).toEqual([24]);
  });
});
