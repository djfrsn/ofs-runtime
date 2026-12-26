// @walks pages
/**
 * No page of the control room draws a focus ring when it is loaded: nobody has pressed a key or a
 * button, so a ring then is the browser's guess and says nothing (1005). Every page
 * the app has an address for (its own list of pages) and every one the sidebar leads to is loaded
 * fresh, of every factory of the fixture home, and so is a task in each state and a worker: a page
 * that is added is in that list, so it is in this test without a line here. The focus is nowhere, or in the page area, which draws no ring for it; it is never put on
 * a control, least of all one that is off. New task alone, which is there to be typed in, puts it in
 * its request, whose box draws a line and no ring (670).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { json } from "../../ui/helpers.js";
import { framed, servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const { on, served } = servedShell();

/** What has the focus, and every element that draws an outline. */
const READ = `(() => {
  const at = document.activeElement;
  const ringed = [...document.querySelectorAll("*")]
    .filter((one) => getComputedStyle(one).outlineStyle !== "none")
    .map((one) => one.tagName.toLowerCase() + "." + one.className + " " + (one.textContent ?? "").slice(0, 40));
  return {
    focus: at === null || at === document.body ? "nowhere" : at.id === "page" ? "page area" : at.matches(".kit-request-text") ? "request" : at.outerHTML.slice(0, 120),
    ringed,
  };
})()`;

interface Read {
  readonly focus: string;
  readonly ringed: readonly string[];
}

/**
 * The pages the app has an address for (`PAGES` in `app/src/shell/address.ts`), read from the
 * source: the app's modules are not built for this side, and the list is one plain array.
 */
function registeredPages(): string[] {
  const source = readFileSync(
    fileURLToPath(
      new URL("../../../app/src/shell/address.ts", import.meta.url),
    ),
    "utf8",
  );
  const list = /export const PAGES = \[([^\]]*)\] as const/.exec(source)?.[1];
  const pages = [...(list ?? "").matchAll(/"([^"]+)"/g)].map(
    ([, id]) => id ?? "",
  );
  // The list was found: a dozen pages, not none.
  expect(pages.length).toBeGreaterThan(10);
  return pages;
}

/** The page is drawn with what it reads, and what it does when it appears is done. */
async function drawn(page: Page): Promise<void> {
  await framed(page);
  await page.locator("main :is(h1, h2)").first().waitFor();
  await settled(page);
}

describe("a page that was just loaded", () => {
  it("draws no focus ring and has put the focus on no control but the request of New task, whichever page it is", async () => {
    const { home, base } = served();
    const port = Number(new URL(base).port);
    const addresses = new Set<string>(["/"]);
    // Every page of every factory, as the sidebar lists them.
    await on("/", async (page) => {
      await drawn(page);
      for (const factory of home.factories()) {
        const group = page.getByRole("button", { name: factory.name });
        if ((await group.getAttribute("aria-expanded")) === "false")
          await group.click();
      }
      const links = await page.evaluate<string[]>(
        "[...document.querySelectorAll('nav a[href]')].map((a) => new URL(a.href)).filter((to) => to.origin === location.origin).map((to) => to.pathname)",
      );
      for (const link of links) addresses.add(link);
    });
    for (const factory of home.factories()) {
      const at = encodeURIComponent(factory.id);
      // And every page the app has an address for, in the sidebar or not.
      for (const id of registeredPages()) addresses.add(`/${factory.id}/${id}`);
      const { tasks } = await json<{
        tasks: { id: string; status: string }[];
      }>(port, `/api/tasks?factory=${at}`);
      // The page of a task is one page: a task in each state it draws, not every task.
      const states = new Map(tasks.map((task) => [task.status, task.id]));
      for (const id of states.values())
        addresses.add(`/${factory.id}/tasks/${id}`);
      const { workers } = await json<{ workers: { id: string }[] }>(
        port,
        `/api/factory/${at}`,
      );
      const [worker] = workers;
      if (worker !== undefined)
        addresses.add(`/${factory.id}/workers/${worker.id}`);
    }
    expect(addresses.size).toBeGreaterThan(20);
    const found: Record<string, Read> = {};
    // One window in which nobody ever pressed a key or a button; each address is a new document.
    await on("/", async (page) => {
      for (const address of addresses) {
        await page.goto(base + address);
        await drawn(page);
        const read = await page.evaluate<Read>(READ);
        const at = address.endsWith("/new-task")
          ? ["request"]
          : ["nowhere", "page area"];
        if (read.ringed.length > 0 || !at.includes(read.focus))
          found[address] = read;
      }
    });
    expect(found).toEqual({});
  }, 120_000);
});
