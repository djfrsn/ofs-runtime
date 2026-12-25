/**
 * The name of a task written in its place on its page, in a real browser over the made-up server,
 * in light and in dark: the field has the focus, axe finds nothing in it, and a name that is
 * refused stays there. On the real server: `act-task.test.ts`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();
mkdirSync(SHOTS, { recursive: true });

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

it.each(["light", "dark"] as const)(
  "the name is written in its place, and a name that is refused stays there with the reason (%s)",
  async (scheme) => {
    await on(
      "/workbench/shell?state=task/rename-refused",
      async (page) => {
        await page.getByRole("button", { name: "Rename the task" }).click();
        const field = page.getByRole("textbox", { name: "Rename the task" });
        await expect
          .poll(() =>
            page.evaluate<boolean>(
              "document.activeElement.matches('input[aria-label=\"Rename the task\"]')",
            ),
          )
          .toBe(true);
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-task-rename-${scheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
        await field.fill("A name that is refused");
        await page.keyboard.press("Enter");
        await page.getByText("a name is at most 100 characters").waitFor();
        expect(await field.inputValue()).toBe("A name that is refused");
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-task-rename-refused-${scheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
        await page.keyboard.press("Escape");
        await field.waitFor({ state: "detached" });
      },
      { colorScheme: scheme },
    );
  },
);
