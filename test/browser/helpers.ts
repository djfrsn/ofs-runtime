/**
 * Shared setup of the browser tests: the fixture home at a neutral path (so screenshots show no
 * personal path), the server over it with the fixture's clock, and a browser.
 *
 * The browser is chosen by OFS_UI_BROWSER: `chrome` (default: the installed Google Chrome, no
 * download), `msedge`, or `chromium` (Playwright's own build, which CI installs with
 * `npx playwright install --with-deps chromium`).
 */
import { existsSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { ReadHome } from '../../src/runtime/read.js';
import { FIXTURE_NOW, makeFixtureHome, type FixtureManifest } from '../../src/ui/fixture/make-fixture-home.js';
import { startUiServer, type UiServer } from '../../src/ui/server/server.js';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
/** The built page (`npm run test:browser` builds first). */
export const WEB_ROOT = join(ROOT, 'dist/ui/web');
/** Git-ignored: one screenshot per view and colour scheme. */
export const SHOTS = join(ROOT, 'test-output/ui-screenshots');
/** Committed screenshots, written only when OFS_UI_DOCS_SCREENSHOTS=1. */
export const DOC_SHOTS = join(ROOT, 'docs/images/ui');

/** A fixed, neutral folder for the fixture (on macOS and Linux `/tmp/ofs-control-room-demo`). */
export function neutralDir(): string {
  return process.platform === 'win32' ? join(tmpdir(), 'ofs-control-room-demo') : '/tmp/ofs-control-room-demo';
}

export interface Setup {
  manifest: FixtureManifest;
  env: NodeJS.ProcessEnv;
  home: ReadHome;
  server: UiServer;
  base: string;
  browser: Browser;
  close(): Promise<void>;
}

/**
 * Everything `makeFixtureHome` puts in the fixture folder. A folder holding only these was made by
 * it; a run that was interrupted before it wrote `fixture.json` leaves a subset of them.
 */
const FIXTURE_ENTRIES = new Set(['fixture.json', 'home', 'factories', 'repos', 'components', 'labels.yaml']);

/** True when `dir` is a fixture folder this script made, finished or not. */
function isFixtureFolder(dir: string): boolean {
  const entries = readdirSync(dir);
  return entries.length > 0 && entries.every((name) => FIXTURE_ENTRIES.has(name)) && existsSync(join(dir, 'home'));
}

export async function setup(): Promise<Setup> {
  const dir = neutralDir();
  // Only ever remove a folder this script made before; anything else is a person's and stays.
  if (existsSync(dir)) {
    if (!isFixtureFolder(dir)) throw new Error(`${dir} exists and is not a fixture folder; remove it by hand`);
    rmSync(dir, { recursive: true, force: true });
  }
  const manifest = await makeFixtureHome(dir);
  const env = { ...process.env, OFS_HOME: manifest.home };
  const now = () => FIXTURE_NOW;
  const home = new ReadHome({ env, now });
  const server = await startUiServer({ home, port: 0, webRoot: WEB_ROOT, now, offsetMinutes: () => 0, pollMs: 100 });
  const channel = process.env.OFS_UI_BROWSER ?? 'chrome';
  const browser = await chromium.launch(channel === 'chromium' ? {} : { channel });
  return {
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
      rmSync(dir, { recursive: true, force: true });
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
export async function watchedPage(s: Setup, options: { colorScheme?: 'light' | 'dark'; clipboard?: boolean } = {}): Promise<Watched> {
  const context = await s.browser.newContext({
    viewport: { width: 1360, height: 900 },
    colorScheme: options.colorScheme ?? 'light',
    timezoneId: 'UTC',
    locale: 'en-US',
    ...(options.clipboard ? { permissions: ['clipboard-read', 'clipboard-write'] } : {}),
  });
  const outside: string[] = [];
  const consoleErrors: string[] = [];
  const dialogs: string[] = [];
  await context.route('**/*', (route) => {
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
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('dialog', (d) => {
    dialogs.push(`${d.type()}: ${d.message()}`);
    void d.dismiss();
  });
  return { context, page, outside, consoleErrors, dialogs, csp: () => page.evaluate('window.__csp') as Promise<string[]> };
}
