// @module-tag ordinary
/**
 * Pausing a task and resuming it by clicks on its page, in a real browser on the real server over a
 * scratch home. What was written is read from the task's log.
 */
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { TASK_ACT_PATH } from "../../../src/app/act.js";
import { PERSON, room } from "../../app/act-helpers.js";
import { scratchTask, type Scratch } from "../../app/act-task-helpers.js";
import { logOf } from "../../review/helpers.js";
import { SHOTS } from "../helpers.js";

/** The page as built (`npm run test:browser` builds first). */
const PAGE = join(import.meta.dirname, "../../../dist/app/page");
const SAM = { kind: "person", name: "sam", via: "control-room" };

let browser: Browser;
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
});
afterAll(() => browser?.close());

const shot = (page: Page, name: string) =>
  page.screenshot({
    path: join(SHOTS, `next-act-pause-${name}.png`),
    animations: "disabled",
  });
const logged = async (s: Scratch, type: string) =>
  (await logOf(s.home, s.taskId))
    .filter((event) => event.type === type)
    .map((event) => event.payload);

it("a task is paused with a note, says so, and is resumed by one click", async () => {
  const s = await scratchTask("click-pause", "gate");
  const r = await room(s.home, PERSON, { webRoot: PAGE });
  const context = await browser.newContext({
    viewport: { width: 1332, height: 1100 },
  });
  try {
    const page = await context.newPage();
    const changing: string[] = [];
    const errors: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET")
        changing.push(`${request.method()} ${new URL(request.url()).pathname}`);
    });
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    await page.goto(`${r.origin}/#/task/${s.taskId}`);
    const head = page.locator("main header");
    await head.getByRole("button", { name: "Pause" }).click();
    const asked = page.getByRole("dialog", { name: "Pause this task?" });
    await asked.getByRole("textbox", { name: /^Note/ }).fill("not tonight");
    await shot(page, "pause-asked");
    await asked.getByRole("button", { name: "Pause" }).click();
    const card = page.getByRole("group", { name: "Paused" });
    await card.waitFor();
    expect(await card.innerText()).toContain("Paused by sam");
    expect(await card.innerText()).toContain("not tonight");
    // The open gate can be answered all the same.
    await page.getByRole("button", { name: /approve/i }).waitFor();
    await shot(page, "paused");
    await head.getByRole("button", { name: "Resume" }).click();
    await card.waitFor({ state: "detached" });
    await head.getByRole("button", { name: "Pause" }).waitFor();
    expect(changing).toEqual([
      `POST ${TASK_ACT_PATH}/pause`,
      `POST ${TASK_ACT_PATH}/resume`,
    ]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
  for (const [type, more] of [
    ["task.paused", { how: "pause", note: "not tonight" }],
    ["task.resumed", {}],
  ] as const)
    expect(await logged(s, type)).toEqual([
      expect.objectContaining({
        ...more,
        channel: "control-room",
        actor: SAM,
      }),
    ]);
});
