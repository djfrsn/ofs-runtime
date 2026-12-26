// @module-tag ordinary
/**
 * The short browser test of each page, the one the implementer's checkpoint runs for a page a change
 * touches (`quality/checkpoint.ts`): the page opens at its address over the fixture home with its
 * heading, answers its first action, fits a wide window and a phone, and axe finds nothing in light
 * or in dark. One visit for all of it. What else a page does and shows is in the tests named after it,
 * which run after the merge.
 *
 * `OFS_BROWSER_PAGES`, a list with commas, keeps the rows of those pages; without it all are run.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "playwright";
import { expect, it } from "vitest";
import type { Setup } from "../helpers.js";
import { pathOf, servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, factory, served } = servedShell({ experimental: true });

interface Opens {
  heading: string | RegExp;
  /** Where the page is, after the factory's part of the address. The page's name unless said. */
  at?: (made: Setup["manifest"]) => string;
  /** The first thing a person does there, and what shows that it worked. */
  act: (page: Page) => Promise<void>;
}

const press = (page: Page, role: "button" | "tab", name: string | RegExp) =>
  page.locator("main").getByRole(role, { name }).first().click();

/** Follows a link of the page, and waits until the page is at `to`. */
const follow = async (page: Page, name: RegExp, to: RegExp) => {
  await page.locator("main").getByRole("link", { name }).first().click();
  await expect.poll(() => pathOf(page)).toMatch(to);
};

/** Chooses a tab, and waits until it is the one that is shown. */
const choose = async (page: Page, name: string | RegExp) => {
  await press(page, "tab", name);
  const tab = page.locator("main").getByRole("tab", { name }).first();
  await expect.poll(() => tab.getAttribute("aria-selected")).toBe("true");
};

/** Presses a button that opens something, and waits until it says that it is open. */
const open = async (page: Page, name: string | RegExp) => {
  const button = page.locator("main").getByRole("button", { name }).first();
  await button.click();
  await expect.poll(() => button.getAttribute("aria-expanded")).toBe("true");
};

/** A row for each folder of `app/src/pages`; `test/quality/checkpoint.test.ts` fails for one without. */
const PAGES = {
  "all-tasks": {
    heading: "Tasks",
    act: (page) => follow(page, /gift message/, /\/tasks\/t-/),
  },
  automations: {
    heading: "Automations",
    act: (page) => follow(page, /New automation/, /\/automations\/new\//),
  },
  benchmarks: { heading: "Benchmarks", act: (page) => open(page, /^Run/) },
  blueprint: {
    heading: "Blueprint",
    act: async (page) => {
      await press(page, "button", /^Stage Plan/);
      await page
        .locator("main")
        .getByRole("heading", { name: "Plan" })
        .first()
        .waitFor();
    },
  },
  dashboard: {
    heading: "Dashboard",
    act: (page) => follow(page, /gift message/, /\/tasks\/t-/),
  },
  definition: {
    heading: "Factory definition",
    act: async (page) => {
      await press(page, "button", "worker.md");
      await page
        .locator("main")
        .getByRole("heading", { name: "worker.md" })
        .waitFor();
    },
  },
  improvement: {
    heading: "Self-improvement",
    act: (page) => follow(page, /New loop/, /\/improvement\/new$/),
  },
  inbox: { heading: "Inbox", act: (page) => choose(page, /^Answered/) },
  metrics: { heading: "Metrics", act: (page) => choose(page, "Spend") },
  "new-task": {
    heading: "Start a new factory task",
    act: async (page) => {
      const request = page.locator("main textarea").first();
      await request.fill("Fix the footer");
      expect(await request.inputValue()).toBe("Fix the footer");
    },
  },
  scorers: {
    heading: "Scorers",
    act: (page) => follow(page, /New scorer/, /\/scorers\/new$/),
  },
  settings: {
    heading: "Factory settings",
    act: (page) => choose(page, "Agents"),
  },
  task: {
    heading: /gift message/,
    at: ({ tasks }) => `tasks/${tasks["waiting"]}`,
    act: (page) => choose(page, "Artifacts"),
  },
  tasks: { heading: "Tasks", act: (page) => choose(page, /^Failed/) },
  workers: {
    heading: "Workers",
    act: (page) => follow(page, /^Planner/, /\/workers\/planner$/),
  },
} satisfies Record<string, Opens>;

const FINDS =
  "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))";
/** How much wider than the window the page is. */
const WIDER =
  "[document.documentElement, document.querySelector('main')].map((e) => Math.max(0, e.scrollWidth - e.clientWidth))";

const asked = process.env["OFS_BROWSER_PAGES"]?.split(",").filter(Boolean);
const rows = Object.entries<Opens>(PAGES).filter(
  ([name]) => asked === undefined || asked.includes(name),
);

it.each(rows)(
  "%s opens, answers its first action, fits a wide window and a phone, and axe finds nothing",
  async (name, { heading, at, act }) => {
    const path = at?.(served().manifest) ?? name;
    await on(`/${factory("storefront")}/${path}`, async (page) => {
      await page
        .locator("main")
        .getByRole("heading", { name: heading })
        .first()
        .waitFor();
      await settled(page);
      await page.evaluate(AXE);
      await inEachScheme(page, async () => {
        await settled(page);
        expect(await page.evaluate<string[]>(FINDS)).toEqual([]);
      });
      await page.emulateMedia({ colorScheme: "light" });
      for (const width of [390, 1280]) {
        await page.setViewportSize({ width, height: 860 });
        await settled(page);
        expect(await page.evaluate(WIDER), `${width} wide`).toEqual([0, 0]);
      }
      await act(page);
      await settled(page);
    });
  },
);
