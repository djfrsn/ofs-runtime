/**
 * Checkpoints on the pages, in a real browser on the real server over a scratch home: a task that
 * was sent to one stops there, its page says what ran and what is ahead, the answer that approved a
 * gate ahead is one press away, and it is sent on from its card; the blueprint shows where the
 * factory's file has them. What was written is read from the task's log.
 */
import { rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { ANSWER_PATH } from "../../../src/app/act.js";
import { PERSON, room } from "../../app/act-helpers.js";
import { taskAtShip, withCheckpoints } from "../../ui/checkpoint-helpers.js";
import { SHOTS } from "../helpers.js";
import { openEarlier } from "./shell-support.js";
import { settled } from "./support.js";

/** The page as built (`npm run test:browser` builds first). */
const PAGE = join(import.meta.dirname, "../../../dist/app/page");

let browser: Browser;
const roots: string[] = [];
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
});
afterAll(async () => {
  await browser?.close();
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const shot = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `next-checkpoints-${name}.png`) });

it("a person sends a task on from the checkpoint it stopped at, opens the answer that approved a gate ahead, and sees the checkpoints on the blueprint", async () => {
  const t = await taskAtShip(withCheckpoints);
  roots.push(t.root);
  await t.run(["answer", t.ship, "approve", "--to", "polished"]);
  const r = await room(t.home, PERSON, { webRoot: PAGE });
  const context = await browser.newContext({
    viewport: { width: 1332, height: 1500 },
  });
  try {
    const page = await context.newPage();
    const sent: unknown[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET")
        sent.push([new URL(request.url()).pathname, request.postDataJSON()]);
    });
    const task = `${r.origin}/#/task/${t.id}`;
    await page.goto(task);
    const card = page.getByRole("region", {
      name: "Reached checkpoint: polished",
    });
    await card.waitFor();
    await settled(page);
    for (const name of ["Ran", "Still ahead"])
      await card.getByRole("button", { name, exact: true }).click();
    const said = (await card.innerText()).replace(/\s+/g, " ");
    expect(said).toContain("Docs and Polish ran.");
    expect(said).toContain("1 of 1 passed");
    expect(said).toMatch(/Still ahead.*Report.*sent/i);
    await shot(page, "stopped");

    // The line of the gate that did not stop, in a stage before, leads to the answer that approved it.
    await openEarlier(page);
    await page
      .getByRole("link", { name: "Show the answer that approved docs-ok" })
      .click();
    const answered = page.locator('main [aria-current="true"]');
    await answered.waitFor();
    await settled(page);
    await shot(page, "answer");
    expect(await answered.innerText()).toContain("Gate answered: approve");

    await page.goto(task);
    await card.getByRole("button", { name: "Continue", exact: true }).click();
    await card.waitFor({ state: "detached" });
    expect(sent).toHaveLength(1);
    expect(sent[0]).toEqual([
      ANSWER_PATH,
      expect.objectContaining({ choice: "continue" }),
    ]);

    await page.goto(`${r.origin}/${t.factory}/blueprint`);
    await page.locator(".kit-diagram-checkpoint").first().waitFor();
    await settled(page);
    expect(await page.locator(".kit-diagram-checkpoint").count()).toBe(2);
    const panel = page.getByRole("complementary", {
      name: "About the blueprint",
    });
    expect((await panel.innerText()).replace(/\s+/g, " ")).toMatch(
      /docs-done after Docs and its gate docs-ok · before Polish 0 tasks polished after Polish · before Report 1 task/,
    );
    await shot(page, "blueprint");
  } finally {
    await context.close();
  }
});
