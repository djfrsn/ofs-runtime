/**
 * A tab that stays open while its server is stopped and started again on the same port: on a newer
 * build, whose files have other names, and on the same one after it was away. The person clicks a
 * page of the sidebar that this tab has not opened yet, and ends on it. The parts by themselves are
 * tested in `app/src/shell/page-missing.test.tsx`.
 */
import {
  cpSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import type { Page } from "playwright";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from "vitest";
import { startAppServer } from "../../../src/app/server/server.js";
import type { UiServer } from "../../../src/ui/server/server.js";
import { FIXTURE_NOW } from "../../../src/ui/fixture/make-fixture-home.js";
import { setup, TEMP_BASE, watchedPage, type Setup } from "../helpers.js";
import { framed, pathOf } from "./shell-support.js";

const BUILT = resolve("dist/app/page");

/** The files a build names by what is in them. */
const NAMED = /\b(app|c|file)-(?=[a-z0-9]+\.(?:js|css|woff2)\b)/g;

/** The page as a newer build has it: it does the same, and each of those files has another name. */
function buildAnew(from: string, to: string): void {
  cpSync(from, to, { recursive: true });
  const assets = join(to, "assets");
  for (const file of [
    join(to, "index.html"),
    ...readdirSync(assets).map((name) => join(assets, name)),
  ])
    if (/\.(?:html|js|css)$/.test(file))
      writeFileSync(
        file,
        readFileSync(file, "utf8").replaceAll(NAMED, "$1-newer"),
      );
  for (const name of readdirSync(assets))
    renameSync(
      join(assets, name),
      join(assets, name.replace(NAMED, "$1-newer")),
    );
}

let s: Setup;
let folder = "";
let newer = "";
beforeAll(async () => {
  s = await setup();
  folder = mkdtempSync(join(TEMP_BASE, "ofs-new-build-"));
  newer = join(folder, "newer");
  buildAnew(BUILT, newer);
}, 120_000);
afterAll(async () => {
  await s?.close();
  if (folder !== "") rmSync(folder, { recursive: true, force: true });
});

let server: UiServer | undefined;
let port = 0;
async function start(webRoot: string): Promise<void> {
  server = await startAppServer({
    home: s.home,
    port,
    webRoot,
    now: () => FIXTURE_NOW,
    offsetMinutes: () => 0,
    pollMs: 100,
  });
  port = server.port;
}
async function stop(): Promise<void> {
  await server?.close();
  server = undefined;
}
beforeEach(async () => {
  port = 0;
  await start(BUILT);
});
afterEach(stop);

const title = (page: Page) => page.getByRole("heading", { level: 1 });
const inSidebar = (page: Page, name: string) =>
  page
    .getByRole("navigation", { name: "storefront", exact: true })
    .getByRole("link", { name, exact: true });

/** The build whose script the tab runs. */
const running = (page: Page) =>
  page.evaluate<string>(
    "document.querySelector('script[type=module]').getAttribute('src')",
  );

interface Tab {
  readonly page: Page;
  /** What the page area said in an alert, at any time and over every load of the tab. */
  readonly alerts: readonly string[];
  /** How often the tab was loaded. */
  readonly loads: () => number;
}

/** A tab at a page of storefront. A file that is not there is an error of its console, and is meant. */
async function inTab(
  at: string,
  body: (tab: Tab) => Promise<void>,
): Promise<void> {
  const base = `http://127.0.0.1:${port}`;
  const shop = s.home.factories().find(({ name }) => name === "storefront");
  const w = await watchedPage({ ...s, base });
  try {
    const alerts: string[] = [];
    let loads = 0;
    await w.page.exposeFunction("heard", (text: string) => alerts.push(text));
    await w.page.addInitScript(
      "new MutationObserver(() => { const said = document.querySelector('main [role=alert]'); if (said !== null) window.heard(said.textContent); }).observe(document, { subtree: true, childList: true });",
    );
    w.page.on("domcontentloaded", () => (loads += 1));
    await w.page.goto(`${base}/${shop?.id}/${at}`);
    await framed(w.page);
    await body({ page: w.page, alerts, loads: () => loads });
    expect(w.outside).toEqual([]);
    expect(w.dialogs).toEqual([]);
    expect(await w.csp()).toEqual([]);
  } finally {
    await w.context.close();
  }
}

it("a server on a newer build: the page that is clicked appears, and nothing is asked on the way", async () => {
  await inTab("tasks", async ({ page, alerts, loads }) => {
    await title(page).filter({ hasText: "Tasks" }).waitFor();
    // The links need the server's first answer: stopped before it, the page may say so in an alert.
    await inSidebar(page, "Factory definition").waitFor();
    const before = await running(page);
    await stop();
    await start(newer);
    await inSidebar(page, "Factory definition").click();
    await page.locator("main").getByText("factory.yaml").first().waitFor();
    expect(await title(page).textContent()).toBe("Factory definition");
    expect(pathOf(page)).toMatch(/\/definition$/);
    expect(await running(page)).not.toBe(before);
    expect(loads()).toBe(2);
    // The tab is on the new build now: the next page opens as any other.
    await inSidebar(page, "Factory settings").click();
    await title(page).filter({ hasText: "Factory settings" }).waitFor();
    await page.locator("main").getByRole("tab").first().waitFor();
    expect(loads()).toBe(2);
    expect(alerts).toEqual([]);
  });
});

it("words that were typed and not sent are there again after the tab loaded itself", async () => {
  await inTab("new-task", async ({ page, loads }) => {
    const request = page.locator("main textarea").first();
    await stop();
    await start(newer);
    // At once after the last key, before the draft is written by time.
    await request.fill("Show the delivery estimate in the cart");
    await inSidebar(page, "Factory definition").click();
    await page.locator("main").getByText("factory.yaml").first().waitFor();
    expect(loads()).toBe(2);
    await inSidebar(page, "New task").click();
    await expect
      .poll(() => request.inputValue())
      .toBe("Show the delivery estimate in the cart");
  });
});

it("a file that is missing from the server's build too: one reload, then the screen with one button", async () => {
  await inTab("tasks", async ({ page, loads }) => {
    await title(page).filter({ hasText: "Tasks" }).waitFor();
    const files = new Set(
      await page.evaluate<string[]>(
        "performance.getEntriesByType('resource').map((one) => new URL(one.name).pathname)",
      ),
    );
    // Every file of the page's own that Tasks did not need.
    await page.route("**/assets/*.js", (route) =>
      files.has(new URL(route.request().url()).pathname)
        ? route.fallback()
        : route.fulfill({ status: 404, body: "" }),
    );
    await inSidebar(page, "Factory definition").click();
    const area = page.locator("main");
    await area.getByRole("button", { name: "Reload" }).waitFor();
    expect(loads()).toBe(2);
    // Longer than the time after which the server is asked again.
    await page.waitForResponse(
      (reply) => new URL(reply.url()).pathname === "/",
    );
    await page.waitForResponse(
      (reply) => new URL(reply.url()).pathname === "/",
    );
    expect(loads()).toBe(2);
    expect(await area.innerText()).toMatch(
      /^Factory definition\s+This page could not be loaded, and loading it again did not help\.\s+Reload$/,
    );
  });
});

it("a server that was away: the page that was clicked appears once it answers", async () => {
  await inTab("tasks", async ({ page }) => {
    await title(page).filter({ hasText: "Tasks" }).waitFor();
    // The title is drawn from the address; the links need the server's first answer.
    await inSidebar(page, "Factory definition").waitFor();
    await stop();
    await inSidebar(page, "Factory definition").click();
    const area = page.locator("main");
    await area.getByRole("alert").waitFor();
    expect(await area.innerText()).toMatch(
      /^Factory definition\s+The control room does not answer right now, and this page opens by itself as soon as it does\.\s+Reload$/,
    );
    await start(BUILT);
    await area.getByText("factory.yaml").first().waitFor();
    expect(await title(page).textContent()).toBe("Factory definition");
  });
});
