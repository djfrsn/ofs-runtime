/** What the browser tests of the Benchmarks and the Scorers pages share. */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "playwright";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

/** What axe finds wrong in the page as it is. */
export async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

export const mainText = (page: Page) => page.locator("main").innerText();

export type Box = Record<"x" | "y" | "width" | "height", number>;

/** The box of everything in the page that the selector names. */
export function boxesOf(page: Page, selector: string): Promise<Box[]> {
  // To a tenth of a pixel: the words of a tab that counts are a sixty-fourth wider or narrower
  // with other digits in them, which moves nothing a person can see.
  return page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      const tenth = (n) => Math.round(n * 10) / 10;
      return { x: tenth(x), y: tenth(y), width: tenth(width), height: tenth(height) };
    })`,
  );
}

/** Every card, number, chart, table, row and row of tabs of the page. */
export const boxes = (page: Page) =>
  boxesOf(
    page,
    "main section, main .ofs-score-kpi, main .ofs-trend, main .ofs-trend-plot, main .ofs-link-card, main .ofs-run-card, main .ofs-scatter, main table, main tr, main [role=tablist], main h1, main h2",
  );
