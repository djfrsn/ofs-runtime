/** What the browser tests of the control room's components share: the sections and how one is opened. */
import type { Locator, Page } from "playwright";
import { afterAll, beforeAll, expect } from "vitest";
import { expectClean } from "../app/support.js";
import { setup, watchedPage, type Setup } from "../helpers.js";

const GAPS = ["Gap none", "Gap small", "Gap medium", "Gap large"];
const FORCED = ["Hover", "Focus", "Pressed"];
const NO_DATA = ["Loading", "Empty", "Error"];

/** Each section with every state it draws, by the state's label. */
export const SECTIONS = {
  stack: [...GAPS, "Long text", "Empty"],
  row: [...GAPS, "Sizes", "Long text", "Empty"],
  grid: ["Column spans", ...GAPS, "Long text", "Empty"],
  split: [
    ...["small", "medium", "large", "fill"].map((size) => `First ${size}`),
    "Long text",
    "Empty",
  ],
  heading: [
    ...["display", "page", "section", "card", "overline"].map(
      (look) => `Look ${look}`,
    ),
    "Long text",
    "No text",
  ],
  text: ["Plain", "Code", "Long text", "Long code", "No text"],
  "key-value": ["Every type", "Long text", "No text", "Empty"],
  progress: [
    "Bar",
    "Segments",
    "Nothing done",
    "All done",
    "Total not known",
    "Long text",
  ],
  link: ["Rest", ...FORCED, "Not followed", "Long text", "No text"],
  stat: [
    "Up",
    "Down",
    "Unchanged",
    "Value alone",
    ...FORCED,
    ...NO_DATA,
    "Long text",
  ],
  table: [
    "Rest",
    ...FORCED,
    "Sorted",
    ...NO_DATA,
    "Long text",
    "Long text in full",
    "No text",
  ],
  timeline: [
    "Rest",
    "Focus",
    "Hover",
    "Pressed",
    "5,000 rows",
    ...NO_DATA,
    "Long text",
    "No text",
  ],
  chart: [
    "Bars",
    "All series",
    "Stacked bars",
    "Line",
    "Distribution",
    "Focus",
    "Hover",
    "Hover on bars",
    "Pressed",
    "Table open",
    "More than five series",
    ...NO_DATA,
    "Long text",
  ],
  filter: [
    "In a view",
    "Selected",
    ...FORCED,
    "Disabled",
    "Not a range",
    "Loading",
    "Error",
    "Empty",
    "Long text",
  ],
} satisfies Record<string, string[]>;

/** What a transition or an animation of the page was, from its start to the frame after its end. */
export interface Moved {
  /** The class of the element it ran on. */
  on: string;
  name: string;
  duration: number;
  easing: string;
  endless: boolean;
  /** Nothing of it runs in the first frame at or after its duration. */
  ended: boolean;
}

/**
 * Before the page's own script: keeps every animation that starts, as `getAnimations` gives it.
 * An animation of no length starts and is over at once, so it gives nothing here.
 */
const RECORD = `(() => {
  window.__moved = [];
  const record = (event) => {
    const element = event.target;
    for (const a of element.getAnimations()) {
      const name = a.transitionProperty ?? a.animationName;
      if (name !== (event.propertyName ?? event.animationName)) continue;
      const { duration, iterations, easing } = a.effect.getComputedTiming();
      const frame = a.effect.getKeyframes()[0]?.easing;
      const moved = {
        on: element.getAttribute('class') ?? element.tagName,
        name, duration, easing: easing === 'linear' ? frame : easing,
        endless: iterations === Infinity, ended: false,
      };
      window.__moved.push(moved);
      if (moved.endless) continue;
      const look = () => {
        const now = document.timeline.currentTime;
        if (a.startTime === null || now - a.startTime < duration) return requestAnimationFrame(look);
        moved.ended = a.playState !== 'running' && !element.getAnimations().some((b) => b === a && b.playState === 'running');
      };
      requestAnimationFrame(look);
    }
  };
  document.addEventListener('transitionrun', record, true);
  document.addEventListener('animationstart', record, true);
})()`;

export const moved = (page: Page) => page.evaluate<Moved[]>("window.__moved");

interface Opened {
  scheme?: "light" | "dark";
  still?: boolean;
}

/**
 * Starts a server for the test file that calls this. What it returns opens one section, runs
 * `body` on it, and checks that nothing broke the policy.
 */
export function serveParts() {
  let s: Setup;
  beforeAll(async () => {
    s = await setup({ next: true });
  }, 120_000);
  afterAll(async () => {
    await s?.close();
  });
  return async function onPart(
    part: string,
    body: (page: Page) => Promise<void>,
    { scheme = "light", still = false }: Opened = {},
  ): Promise<void> {
    const w = await watchedPage(s, { colorScheme: scheme });
    try {
      if (still) await w.page.emulateMedia({ reducedMotion: "reduce" });
      await w.page.addInitScript(RECORD);
      // The pages the samples link to are not built yet, so the server has none of them.
      await w.page.route(/\/tasks\b/, (route) =>
        route.fulfill({
          contentType: "text/html",
          body: "<title>Tasks</title>",
        }),
      );
      await w.page.goto(`${s.base}/workbench?part=${part}`);
      await w.page.locator("[data-state]").first().waitFor();
      await w.page.evaluate("document.fonts.ready.then(() => 0)");
      await body(w.page);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  };
}

/** A state of the section, on the card unless said. */
export const state = (page: Page, name: string, surface = "card") =>
  page.locator(`[data-surface="${surface}"] > [data-state="${name}"]`);

export const cssOf = (at: Locator, property: string) =>
  at.evaluate(
    (e, p): string =>
      e.ownerDocument.defaultView.getComputedStyle(e).getPropertyValue(p),
    property,
  );

/** A token as the page computes it for `property`. */
export const token = (page: Page, property: string, name: string) =>
  page.evaluate<string>(
    `(() => { const e = document.body.appendChild(document.createElement('i')); e.style.setProperty('${property}', 'var(--ofs-${name})'); const v = getComputedStyle(e).getPropertyValue('${property}'); e.remove(); return v; })()`,
  );

/** The focus ring of the tokens is drawn around the element. */
export async function expectRing(at: Locator, page: Page): Promise<void> {
  expect(await cssOf(at, "outline-style")).toBe("solid");
  expect(await cssOf(at, "outline-width")).toBe("2px");
  expect(await cssOf(at, "outline-color")).toBe(
    await token(page, "color", "accent"),
  );
}
