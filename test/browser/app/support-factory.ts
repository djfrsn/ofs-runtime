/**
 * Support of the browser tests of the new page's map, numbers, measure, improve, accessibility
 * and load files: the fixture's ids by role, a fixture home of a test's own (broken or large) on a
 * server of the new page, waiting with a timeout that holds on a loaded machine, and finding a
 * stage box or a focused element by what a person or a screen reader is given.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "playwright";
import { ReadHome } from "../../../src/runtime/read.js";
import {
  FIXTURE_NOW,
  makeFixtureHome,
} from "../../../src/ui/fixture/make-fixture-home.js";
import { startUiServer } from "../../../src/ui/server/server.js";
import { TEMP_BASE, type Setup } from "../helpers.js";

/** The new page as built; `helpers.ts` exports only the old page's folder. */
const APP_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../dist/ui/app",
);

/** The fixture's clock, for a server of a test's own. */
const now = () => FIXTURE_NOW;

/** For `expect.poll`: vitest's own second is too short on a machine under load. */
export const WAIT = { timeout: 15_000 } as const;

export type FactoryRole = "storefront" | "docs" | "release";

/** A factory's id by its role in the fixture. */
export function factoryId(s: Setup, role: FactoryRole): string {
  return s.manifest.factories[role].id;
}

/** A task's id by its role in the fixture. */
export function taskId(s: Setup, role: string): string {
  const id = s.manifest.tasks[role];
  if (id === undefined) throw new Error(`no task ${role} in the fixture`);
  return id;
}

/**
 * A fixture home of the test's own, served with the new page and driven by the browser of the
 * shared setup (`browser`): for a home that is changed before the server reads it, or the large
 * one. `close` stops the server and removes the folder, and leaves the browser to its owner.
 */
export async function ownHome(
  shared: Setup,
  options: {
    readonly large?: boolean;
    readonly before?: (home: ReadHome) => void;
  } = {},
): Promise<Setup> {
  const root = mkdtempSync(join(TEMP_BASE, "ofs-control-room-own-"));
  try {
    const dir = join(root, "fixture");
    const manifest = await makeFixtureHome(
      dir,
      options.large === true ? { large: true } : {},
    );
    const env = { ...process.env, OFS_HOME: manifest.home };
    const home = new ReadHome({ env, now });
    options.before?.(home);
    const server = await startUiServer({
      home,
      port: 0,
      webRoot: APP_ROOT,
      now,
      offsetMinutes: () => 0,
      pollMs: 100,
    });
    return {
      dir,
      manifest,
      env,
      home,
      server,
      base: `http://127.0.0.1:${server.port}`,
      browser: shared.browser,
      close: async () => {
        await server.close();
        home.close();
        rmSync(root, { recursive: true, force: true });
      },
    };
  } catch (error) {
    rmSync(root, { recursive: true, force: true });
    throw error;
  }
}

function escaped(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The drawing of a factory's blueprint: an SVG group named for the factory. */
export function drawing(page: Page, factory: string): Locator {
  return page.getByRole("group", {
    name: new RegExp(`^Blueprint of ${escaped(factory)}: `),
  });
}

/**
 * A stage's box in the drawing: a button whose name says `stage <name>` followed by its display
 * name or the rest of its description.
 */
export function stageBox(scope: Locator, stage: string): Locator {
  return scope.getByRole("button", {
    name: new RegExp(`\\bstage ${escaped(stage)}[ ,]`),
  });
}

/**
 * Presses Tab until `test` (an expression over `document.activeElement`, as `a`) holds, at most
 * `max` times. True when it held.
 */
export async function tabUntil(
  page: Page,
  test: string,
  max: number,
): Promise<boolean> {
  for (let i = 0; i < max; i += 1) {
    await page.keyboard.press("Tab");
    const found = await page.evaluate<boolean>(
      `(() => { const a = document.activeElement; return !!a && a !== document.body && Boolean(${test}); })()`,
    );
    if (found) return true;
  }
  return false;
}

/** The focused element's own outline style, `none` when it draws none. */
export function focusOutline(page: Page): Promise<string> {
  return page.evaluate<string>(
    "getComputedStyle(document.activeElement).outlineStyle",
  );
}

/** How far the page scrolls sideways, in pixels. */
export function sidewaysScroll(page: Page): Promise<number> {
  return page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );
}
