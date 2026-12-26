// @module-tag ordinary
/**
 * A task that waits for a time where there is little room to say it, in a real browser: its row in
 * a window 1220 wide, among all that a row can say, and its card on the board.
 */
import { join } from "node:path";
import { expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";
import { boxesOf, firstOf, rightOf } from "./tasks-support.js";

const { on } = servedShell();

it("AC3: in a crowded row 1220 wide the retry time is whole, and nothing lies over the name", async () => {
  await on("/workbench/shell?state=tasks/long-facts", async (page) => {
    await page.setViewportSize({ width: 1220, height: 900 });
    const row = page.locator('.ofs-long-link[href$="/t-heal"]');
    await row.waitFor();
    await settled(page);
    await page.screenshot({
      path: join(SHOTS, "next-tasks-long-facts-1220.png"),
    });
    const of = (part: string) =>
      boxesOf(page, `.ofs-long-link[href$="/t-heal"] ${part}`);
    const [name, time, pill] = await Promise.all([
      firstOf(of(".ofs-long-text")),
      firstOf(of(".ofs-long-when")),
      firstOf(of(".ofs-long-plain")),
    ]);
    expect(time.x).toBeGreaterThan(pill.x);
    expect(rightOf(time)).toBeLessThan(rightOf(pill));
    const facts = await of("> .ofs-long-facts > *");
    expect(facts.length).toBeGreaterThan(1);
    // All of them stand on the one line of the row.
    const middles = facts.map(({ y, height }) => y + height / 2);
    expect(Math.max(...middles) - Math.min(...middles)).toBeLessThan(3);
    for (const [at, { x }] of facts.entries()) {
      const before = facts[at - 1] ?? name;
      expect(x).toBeGreaterThan(rightOf(before));
    }
    // Nor do they reach the pull request at the end.
    const [last, pull] = await Promise.all([
      firstOf(of(".ofs-long-age")),
      firstOf(boxesOf(page, 'li:has([href$="/t-heal"]) > .ofs-long-pull')),
    ]);
    expect(rightOf(last)).toBeLessThan(pull.x);
  });
});

it("AC4: on a card of the board a long wait is one text, whose second line begins under its first", async () => {
  await on("/workbench/shell?state=tasks/board", async (page) => {
    await page.setViewportSize({ width: 1220, height: 900 });
    await page.locator(".ofs-board-card .ofs-long-when").first().waitFor();
    await settled(page);
    const { word, time } = await page.evaluate<{
      word: { x: number; y: number }[];
      time: { x: number; y: number }[];
    }>(
      `(() => {
        const pill = document.querySelector(".ofs-board-card .ofs-long-plain:has(.ofs-long-when)");
        const lines = (part) => [...pill.querySelector(part).getClientRects()].map(({ x, y }) => ({ x, y }));
        return { word: lines(".kit-pill-word"), time: lines(".ofs-long-when") };
      })()`,
    );
    // The word is on its one line, and the time goes on after it and on the next.
    expect(word).toHaveLength(1);
    expect(time.at(-1)?.y).toBeGreaterThan(word[0]?.y ?? 0);
    expect(time.at(-1)?.x).toBeCloseTo(word[0]?.x ?? 0, 0);
  });
});
