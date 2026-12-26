/**
 * A file named on the page of a task, in a real browser on the real server: the link of a changed
 * file, what the server hands to the machine when it is clicked, and that the page
 * stays where it is. The server writes the address down: no test opens an editor. How the states of
 * the name look is in the workbench (`task-changes.test.ts`), and the link of a finding is in
 * `app/src/pages/task/editor.test.tsx`.
 */
import { mkdirSync, realpathSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { changed, prepared, useEditorHome } from "../../ui/editor-home.js";
import { SHOTS } from "../helpers.js";

/** The page as built (`npm run test:browser` builds first). */
const PAGE = join(import.meta.dirname, "../../../dist/app/page");

const editorHome = useEditorHome();

let browser: Browser;
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
});
afterAll(() => browser?.close());

const FILE = "src/search/index.ts";

const taskHome = () =>
  editorHome([prepared("storefront"), changed([FILE])], {
    files: [`storefront/${FILE}`],
    server: { webRoot: PAGE },
  });

/** The page of the task; every request that was not a GET, and every error of the page, fails. */
async function onTask(
  home: Awaited<ReturnType<typeof taskHome>>,
  body: (page: Page) => Promise<void>,
) {
  const context = await browser.newContext({
    viewport: { width: 1332, height: 1100 },
  });
  try {
    const page = await context.newPage();
    const wrong: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET") wrong.push(request.url());
    });
    page.on("pageerror", (error) => wrong.push(error.message));
    await page.goto(
      `http://127.0.0.1:${home.port}/${home.factory}/tasks/${home.task}`,
    );
    await body(page);
    expect(wrong).toEqual([]);
  } finally {
    await context.close();
  }
}

/** Opens the list of the files the task changed. */
async function openFiles(page: Page) {
  await page.goto(`${page.url().split("?")[0]}?view=files`);
  await page.getByRole("button", { name: "Files changed" }).click();
}

it("a click on a changed file, and Enter on it, hand it to the editor, and the page stays", async () => {
  const home = await taskHome();
  const asks = `/api/task/${home.task}/editor/open?file=src%2Fsearch%2Findex.ts`;
  const path = realpathSync(join(home.workspace, "storefront", FILE));
  await onTask(home, async (page) => {
    await openFiles(page);
    const file = page.getByRole("link", { name: FILE, exact: true });
    await file.waitFor();
    expect(await file.getAttribute("href")).toBe(asks);
    const at = page.url();
    await file.click();
    await expect.poll(() => home.opened).toEqual([`vscode://file${path}`]);
    expect(page.url()).toBe(at);
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: join(SHOTS, "next-task-editor.png") });
    await file.focus();
    await page.keyboard.press("Enter");
    await expect.poll(() => home.opened.at(1)).toBe(`vscode://file${path}`);
    expect(await page.content()).not.toContain(home.workspace);
  });
});

it("a file whose workspace is removed while the page is open is said not to be opened, and is text after that", async () => {
  const home = await taskHome();
  await onTask(home, async (page) => {
    await openFiles(page);
    const file = page.getByRole("link", { name: FILE, exact: true });
    await file.waitFor();
    rmSync(home.workspace, { recursive: true });
    await file.click();
    await page.getByText("The task's workspace was removed.").waitFor();
    expect(home.opened).toEqual([]);
    await page.reload();
    await page.getByRole("button", { name: "Files changed" }).click();
    const name = page
      .getByRole("region", { name: "Files changed" })
      .locator("[tabindex='0']", { hasText: "index.ts" })
      .first();
    await name.waitFor();
    expect(await file.count()).toBe(0);
    // By the keyboard: after a press of the pointer a focus alone says nothing.
    await page.getByRole("button", { name: /^Show the lines of/ }).focus();
    await page.keyboard.press("Tab");
    await expect
      .poll(() => page.getByRole("tooltip").innerText())
      .toContain("The task's workspace was removed.");
  });
});
