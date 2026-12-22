/**
 * Accessibility and screenshots of the page in a real browser: axe on every view, under each
 * built-in theme in light and in dark, with a screenshot of each; and a narrow window that never
 * scrolls the page sideways.
 *
 * axe is injected, so its contexts bypass the page's policy; every other test keeps it strict.
 * Screenshots go to `test-output/ui-screenshots/app/<theme>/` (git-ignored). With
 * OFS_UI_DOCS_SCREENSHOTS=1, the views the docs show are also written to `docs/images/ui/`, in the
 * Default theme and light, as the viewport a reader first sees. Set OFS_UI_ACCESS_TIMING=1
 * and use Vitest's default reporter to log accumulated stage times for each case.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DOC_SHOTS, SHOTS, watchedPage, type Setup } from "../helpers.js";
import { expectClean, setupApp } from "./support.js";
import {
  WAIT,
  factoryId,
  sidewaysScroll,
  taskId,
  type FactoryRole,
} from "./support-factory.js";

let s: Setup;
const f = (role: FactoryRole) => factoryId(s, role);
const t = (role: string) => taskId(s, role);

beforeAll(async () => {
  s = await setupApp();
}, 120_000);
afterAll(async () => {
  await s?.close();
});

const THEMES = ["default", "terminal", "soft"] as const;
const SCHEMES = ["light", "dark"] as const;
const READY_TIMEOUT = 20_000;

interface View {
  readonly name: string;
  readonly route: () => string;
  readonly ready: string;
  readonly scope?: (page: Page) => Locator;
  readonly settle?: (page: Page) => Promise<void>;
}

/** The evidence sheet is a frame of its own: wait until it has rendered and bring it into view. */
async function evidenceInView(page: Page): Promise<void> {
  const frame = page.getByTitle(/^Evidence sheet of task /).first();
  await frame.scrollIntoViewIfNeeded();
  await page
    .frameLocator('iframe[title^="Evidence sheet of task "]')
    .first()
    .locator("h1")
    .waitFor({ timeout: 20_000 });
  // A little above it, so the heading that names it is in the picture too.
  await page.evaluate("window.scrollBy(0, -140)");
}

const VIEWS: readonly View[] = [
  { name: "overview", route: () => "#/", ready: "Needs you" },
  {
    name: "tasks",
    route: () => "#/tasks",
    ready: "Translate the footer into German",
  },
  {
    name: "board",
    route: () => "#/tasks?view=board",
    ready: "Translate the footer into German",
    // The list contains the same task title while the hash change is taking effect.
    scope: (page) => page.getByRole("list", { name: "Tasks by stage" }),
  },
  {
    name: "inbox",
    route: () => "#/inbox",
    ready: "Open gates",
    settle: evidenceInView,
  },
  {
    name: "map",
    route: () => `#/factory/${f("storefront")}`,
    ready: "This machine can run this factory",
  },
  // A stage open, with its permission rules: the panel beside the diagram from 1101 px up.
  {
    name: "map-stage",
    route: () => `#/factory/${f("storefront")}?stage=implement`,
    ready: "in order",
  },
  {
    name: "map-scopes",
    route: () => `#/factory/${f("release")}?stage=verify`,
    ready: "A criterion failed and nobody waived it",
  },
  // A review stage: who reviews is a list of candidates, not one model.
  {
    name: "map-review",
    route: () => `#/factory/${f("docs")}?stage=review`,
    ready: "Who reviews",
  },
  { name: "numbers", route: () => "#/numbers", ready: "Tasks that finished" },
  { name: "measure", route: () => "#/measure", ready: "Docs quality" },
  {
    name: "improve",
    route: () => `#/improve?factory=${f("docs")}`,
    ready: "Candidates",
  },
  {
    name: "task-gate",
    route: () => `#/task/${t("waiting")}`,
    ready: "Gate ship opened",
  },
  {
    name: "task-kickback",
    route: () => `#/task/${t("kickback")}`,
    ready: "Kickback",
  },
  {
    name: "task-proof",
    route: () => `#/task/${t("proofSecond")}`,
    ready: "Score Clarity",
  },
];

/** The views `docs/ui.md` and the README show, as `docs/images/ui/<name>-light.png`. */
const DOC_VIEWS: ReadonlySet<string> = new Set([
  "overview",
  "inbox",
  "map",
  "map-scopes",
  "map-review",
  "numbers",
  "measure",
  "improve",
]);

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

class Timing {
  private readonly durations = new Map<string, number>();
  private last = performance.now();

  mark(stage: string): void {
    const now = performance.now();
    this.durations.set(
      stage,
      (this.durations.get(stage) ?? 0) + now - this.last,
    );
    this.last = now;
  }

  report(label: string): void {
    const stages = Array.from(
      this.durations,
      ([stage, time]) => `${stage}=${Math.round(time)}ms`,
    );
    console.log(`access timing (${label}): ${stages.join(" ")}`);
  }
}

interface Violation {
  readonly id: string;
  readonly impact: string | null;
  readonly nodes: readonly string[];
}

function readyLocator(page: Page, view: View): Locator {
  const scope = view.scope?.(page) ?? page;
  return scope.getByText(view.ready).first();
}

/** Waits until the view has rendered and nothing on it still says it is loading. */
async function settled(
  page: Page,
  view: View,
  check: typeof expect,
): Promise<void> {
  await readyLocator(page, view).waitFor({ timeout: READY_TIMEOUT });
  await check
    .poll(
      () =>
        page
          .locator("main")
          .getByText(/^Loading/)
          .count(),
      WAIT,
    )
    .toBe(0);
  await view.settle?.(page);
}

async function axeViolations(page: Page): Promise<Violation[]> {
  return page.evaluate<Violation[]>(
    "axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] } }).then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, nodes: v.nodes.slice(0, 3).map((n) => n.target.join(' ') + ' ' + (n.failureSummary || '').split('\\n').slice(0, 2).join(' ')) })))",
  );
}

async function screenshot(
  page: Page,
  theme: string,
  view: string,
  scheme: string,
): Promise<void> {
  const name = `${view}-${scheme}`;
  await page.screenshot({
    path: join(SHOTS, "app", theme, `${name}.png`),
    fullPage: true,
  });
  if (
    process.env["OFS_UI_DOCS_SCREENSHOTS"] === "1" &&
    theme === "default" &&
    scheme === "light" &&
    DOC_VIEWS.has(view)
  )
    await page.screenshot({ path: join(DOC_SHOTS, `${name}.png`) });
}

async function axeEveryView(
  theme: (typeof THEMES)[number],
  scheme: (typeof SCHEMES)[number],
  check: typeof expect,
): Promise<void> {
  const context = await s.browser.newContext({
    viewport: { width: 1360, height: 900 },
    colorScheme: scheme,
    timezoneId: "UTC",
    locale: "en-US",
    bypassCSP: true,
  });
  mkdirSync(join(SHOTS, "app", theme), { recursive: true });
  if (process.env["OFS_UI_DOCS_SCREENSHOTS"] === "1")
    mkdirSync(DOC_SHOTS, { recursive: true });
  try {
    const page = await context.newPage();
    const problems: string[] = [];
    const timing =
      process.env["OFS_UI_ACCESS_TIMING"] === "1" ? new Timing() : undefined;
    for (const view of VIEWS) {
      // A new document needs axe and the screenshot style. Hash navigation keeps both.
      const response = await page.goto(
        `${s.base}/?theme=${theme}${view.route()}`,
      );
      timing?.mark("navigation");
      await settled(page, view, check);
      timing?.mark("readiness");
      check(await page.locator("html").getAttribute("data-theme")).toBe(theme);
      if (response !== null) await page.addScriptTag({ content: AXE });
      timing?.mark("themeAndAxeSetup");
      for (const v of await axeViolations(page))
        if (v.impact === "serious" || v.impact === "critical")
          problems.push(
            `${view.name}: ${v.id} (${v.impact}) ${v.nodes.join(" | ")}`,
          );
      timing?.mark("axe");
      // Force off-screen timeline groups to render for the full-page capture.
      if (response !== null)
        await page.addStyleTag({
          content: '[data-slot="event-group"] { content-visibility: visible; }',
        });
      await screenshot(page, theme, view.name, scheme);
      timing?.mark("screenshots");
    }
    timing?.report(`${theme}, ${scheme}`);
    check(problems).toEqual([]);
  } finally {
    await context.close();
  }
}

/**
 * The widths a window is measured at: both sides of each width where the layout changes (1101,
 * from which a view may put a panel beside its content; 976, where the navigation's labels
 * appear, so the header is at its fullest; 761; 560, under which the header has two rows), the
 * width of the other tests, 1360, and two phones, 390 and 320. A layout is tightest at the narrow
 * end of its range, so that is where a part that is too wide shows first.
 */
const NARROW_WIDTHS = [
  1360, 1101, 1100, 1024, 976, 975, 761, 760, 560, 559, 390, 320,
] as const;

async function narrowWindow(theme: (typeof THEMES)[number]): Promise<void> {
  const w = await watchedPage(s);
  try {
    // Every view at every width is measured before the verdict, so a failure names them all.
    const wide: string[] = [];
    const timing =
      process.env["OFS_UI_ACCESS_TIMING"] === "1" ? new Timing() : undefined;
    for (const width of NARROW_WIDTHS) {
      await w.page.setViewportSize({ width, height: 800 });
      timing?.mark("viewport");
      for (const view of VIEWS) {
        await w.page.goto(`${s.base}/?theme=${theme}${view.route()}`);
        timing?.mark("navigation");
        const ready = readyLocator(w.page, view);
        // With 168 visits per theme, short retries save time as each hash route renders.
        await expect
          .poll(() => ready.isVisible(), {
            interval: 10,
            timeout: READY_TIMEOUT,
            message: `${view.name} at ${width}px did not show "${view.ready}"`,
          })
          .toBe(true);
        timing?.mark("readiness");
        const overflow = await sidewaysScroll(w.page);
        timing?.mark("overflow");
        if (overflow > 1)
          wide.push(`${view.name} at ${width}px: ${overflow}px too wide`);
      }
    }
    timing?.report(`${theme}, narrow`);
    await expectClean(w);
    expect(wide).toEqual([]);
  } finally {
    await w.context.close();
  }
}

describe("accessibility and screenshots", () => {
  for (const theme of THEMES)
    for (const scheme of SCHEMES)
      it.concurrent(
        `axe finds no serious or critical violation on any view (${theme}, ${scheme}); screenshots`,
        ({ expect: check }) => axeEveryView(theme, scheme, check),
        240_000,
      );

  for (const theme of THEMES)
    it(
      `a window from 1360 px down to 320 px wide keeps every view usable: no horizontal page scroll (${theme})`,
      () => narrowWindow(theme),
      240_000,
    );
});
