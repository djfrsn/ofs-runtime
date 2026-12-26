/**
 * Shared setup of the browser tests: the fixture home in a temporary folder of its own, the
 * server over it with the fixture's clock, and a browser.
 *
 * The folder is made fresh for each run (`mkdtemp`, under a temporary folder that carries no
 * personal name) and removed again, so two runs at the same time never share it and nothing of a
 * previous run is left to confuse one.
 *
 * The browser is chosen by OFS_UI_BROWSER: `chrome` (default: the installed Google Chrome, no
 * download), `msedge`, or `chromium` (Playwright's own build, which CI installs with
 * `npx playwright install --with-deps chromium`).
 */
import { accessSync, constants, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright";
import { copyFixture } from "../ui/fixture-template.js";
import { ReadHome } from "../../src/runtime/read.js";
import {
  FIXTURE_NOW,
  type FixtureManifest,
  type FixtureOptions,
} from "../../src/ui/fixture/make-fixture-home.js";
import { startAppServer } from "../../src/app/server/server.js";
import type { UiServer, UiServerOptions } from "../../src/ui/server/server.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
/** The page (`app/`) as built (`npm run test:browser` builds first). */
const PAGE_ROOT = join(ROOT, "dist/app/page");
/** Git-ignored: one screenshot per view and colour scheme. */
export const SHOTS = join(ROOT, "test-output/ui-screenshots");

/**
 * Where a run's fixture folder is made: `/tmp` when the machine has a writable one, else the
 * system temporary folder. The folder inside it is still this run's own; `/tmp` is only preferred
 * because it carries no user name, and the fixture's paths are in the screenshots.
 */
export const TEMP_BASE = ((): string => {
  try {
    accessSync("/tmp", constants.W_OK);
    return "/tmp";
  } catch {
    return tmpdir();
  }
})();

export interface Setup {
  /** The fixture folder of this run; removed by `close`. */
  dir: string;
  manifest: FixtureManifest;
  env: NodeJS.ProcessEnv;
  home: ReadHome;
  server: UiServer;
  base: string;
  browser: Browser;
  close(): Promise<void>;
}

export interface SetupOptions {
  /** A person's own theme file (`--theme`). */
  themeFile?: string;
  /** The home with a factory of 500 tasks and a task of 5,000 events. */
  large?: boolean;
}

/** Keep screenshot paths anonymous. Each browser file gets a private, writable copy. */
export async function browserFixture(options: FixtureOptions = {}) {
  return copyFixture(options, {
    base: TEMP_BASE,
    prefix: "ofs-control-room-",
    folder: "fixture",
  });
}

export async function setup(options: SetupOptions = {}): Promise<Setup> {
  // A folder of this run's own: two runs at the same time never share one, and nothing outside it
  // is ever removed.
  const { dir: root, manifest } = await browserFixture({
    large: options.large === true,
  });
  const dir = join(root, "fixture");
  const env = { ...process.env, OFS_HOME: manifest.home };
  const now = () => FIXTURE_NOW;
  const home = new ReadHome({ env, now });
  const serverOptions: UiServerOptions = {
    home,
    port: 0,
    webRoot: PAGE_ROOT,
    now,
    offsetMinutes: () => 0,
    pollMs: 100,
  };
  if (options.themeFile !== undefined)
    serverOptions.themeFile = options.themeFile;
  const server = await startAppServer(serverOptions);
  const channel = process.env.OFS_UI_BROWSER ?? "chrome";
  const browser = await chromium.launch(
    channel === "chromium" ? {} : { channel },
  );
  return {
    dir,
    manifest,
    env,
    home,
    server,
    base: `http://127.0.0.1:${server.port}`,
    browser,
    close: async () => {
      await browser.close();
      await server.close();
      home.close();
      rmSync(root, { recursive: true, force: true });
    },
  };
}

export interface Watched {
  context: BrowserContext;
  page: Page;
  /** Requests to any other origin (each is aborted). */
  outside: string[];
  consoleErrors: string[];
  dialogs: string[];
  /** CSP violations the page reported (`securitypolicyviolation`). */
  csp(): Promise<string[]>;
}

/**
 * A strict page: the server's CSP applies, every request that leaves the origin is recorded and
 * aborted, and console errors, page errors, dialogs and CSP violations are recorded.
 */
export async function watchedPage(
  s: Setup,
  options: { colorScheme?: "light" | "dark"; clipboard?: boolean } = {},
): Promise<Watched> {
  const context = await s.browser.newContext({
    viewport: { width: 1360, height: 900 },
    colorScheme: options.colorScheme ?? "light",
    timezoneId: "UTC",
    locale: "en-US",
    ...(options.clipboard
      ? { permissions: ["clipboard-read", "clipboard-write"] }
      : {}),
  });
  const outside: string[] = [];
  const consoleErrors: string[] = [];
  const dialogs: string[] = [];
  await context.route("**/*", (route) => {
    const url = route.request().url();
    if (new URL(url).origin !== s.base) {
      outside.push(url);
      return route.abort();
    }
    return route.continue();
  });
  await context.addInitScript(
    "window.__csp = []; document.addEventListener('securitypolicyviolation', (e) => window.__csp.push(e.violatedDirective + ' ' + e.blockedURI));",
  );
  const page = await context.newPage();
  page.on("console", (m) => {
    if (m.type() === "error") consoleErrors.push(m.text());
  });
  page.on("pageerror", (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on("dialog", (d) => {
    dialogs.push(`${d.type()}: ${d.message()}`);
    void d.dismiss();
  });
  return {
    context,
    page,
    outside,
    consoleErrors,
    dialogs,
    csp: () => page.evaluate("window.__csp") as Promise<string[]>,
  };
}

/**
 * Has the page's browser show the experimental features (`app/src/shell/experimental.ts`), as a
 * person does with the switch in Settings, App. To be called before the page is opened.
 */
export const withExperimental = (page: Page) =>
  page.addInitScript(
    // A document in a frame of its own origin may keep nothing.
    "try { localStorage.setItem('ofs-app-experimental', 'on'); } catch {}",
  );

/** Nothing left the origin, nothing was logged as an error, no dialog opened, no policy broke. */
export async function expectClean(w: Watched): Promise<void> {
  expect(w.outside, "requests to another origin").toEqual([]);
  expect(w.consoleErrors, "console errors").toEqual([]);
  expect(w.dialogs, "dialogs").toEqual([]);
  expect(await w.csp(), "CSP violations").toEqual([]);
}
