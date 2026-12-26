// @module-tag ordinary
/**
 * A released version of the Inbox in a real browser, in light, in dark and on a phone: axe finds
 * nothing, nothing is wider than it is seen, the keyboard says that something is wrong and is put in
 * the note, and the button takes the words of what it does. Each look is also written as a picture
 * to `test-output/ui-screenshots`. What is sent, and what became of it: `version.test.tsx` of the page.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachLook, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, factory } = servedShell();

/** The page as it is now: a picture of it, what axe finds, and what is wider than it is seen. */
async function lookedAt(page: Page, name: string): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: join(SHOTS, `next-inbox-${name}.png`) });
  await page.evaluate(AXE);
  expect(
    await page.evaluate<string[]>(
      "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
    ),
  ).toEqual([]);
  const wider = await page.evaluate<number[]>(
    "[document.documentElement, ...document.querySelectorAll('main, .ofs-version, .ofs-version-task, .ofs-waits-one')].map((e) => e.scrollWidth - e.clientWidth)",
  );
  expect(wider.filter((width) => width > 0)).toEqual([]);
}

it.each([
  ["version-waits", ".ofs-waits-one"],
  ["version-gone", ".kit-page-title"],
  ["version-long", ".ofs-version"],
  ["version-read-only", ".ofs-version"],
])("%s, in every look", async (state, part) => {
  await on(`/workbench/shell?state=inbox/${state}`, async (page) => {
    await page.locator(part).first().waitFor();
    await inEachLook(page, (look) => lookedAt(page, `${state}-${look}`));
  });
});

it("a task is called wrong by the keyboard, and its note has the focus", async () => {
  await on("/workbench/shell?state=inbox/version", async (page) => {
    const finish = page.locator(".ofs-version-foot .kit-button");
    await finish.waitFor();
    const unmarked = await finish.innerText();
    await inEachLook(page, (look) => lookedAt(page, `version-${look}`));
    await page
      .getByRole("button", {
        name: "Something is wrong : Search in the palette",
      })
      .focus();
    await page.keyboard.press("Enter");
    const note = page.getByRole("textbox", {
      name: "What is wrong with: Search in the palette",
    });
    await note.waitFor();
    await page.keyboard.type("It finds the word draft too");
    expect(await note.inputValue()).toBe("It finds the word draft too");
    await expect.poll(() => finish.innerText()).not.toBe(unmarked);
    await settled(page);
    await inEachLook(page, (look) => lookedAt(page, `version-wrong-${look}`));
  });
});

it("the address of a version loads from the server, and again after a reload", async () => {
  await on(`/${factory("storefront")}/inbox/v1.4.0`, async (page) => {
    const heading = page.getByRole("heading", { name: "v1.4.0", exact: true });
    await heading.waitFor();
    expect((await page.reload())?.status()).toBe(200);
    await heading.waitFor();
  });
});
