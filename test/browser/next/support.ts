/**
 * Shared by the browser tests of the new control room's kit (`app/src/kit/`): the server over the
 * fixture home, a section of the workbench on a strict page, and what is read from it.
 */
import type { Locator, Page } from "playwright";
import { afterAll, beforeAll, expect } from "vitest";
import {
  expectClean,
  setup,
  watchedPage,
  type Setup,
  type Watched,
} from "../helpers.js";
import { SECTIONS } from "./sections.js";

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
  colorScheme?: "light" | "dark";
  reducedMotion?: "reduce";
  clipboard?: boolean;
  /** Keeps what moves from the first frame on, for `moved`. */
  recorded?: boolean;
}

/**
 * What keeps the page from being at rest, read in the page; "" when nothing does. In order: a font
 * that is still loading (text is laid out again when it comes); a read the page waits for (the
 * root has `data-reading` while one is under way, `app/src/data/reading.ts`); an animation or a
 * transition that ends; and a box that is not where it was a frame before.
 */
const unrest = (awaitsReads: boolean) => `(async () => {
  await document.fonts.ready;
  const held = () => {
    if (document.fonts.status !== 'loaded') return 'a font is loading';
    if (${awaitsReads} && document.documentElement.hasAttribute('data-reading')) return 'a read is under way';
    const moving = document.getAnimations().filter((a) => a.effect?.getComputedTiming().iterations !== Infinity).length;
    return moving === 0 ? '' : moving + ' animations run';
  };
  const boxes = () => {
    let all = '';
    for (const part of document.body.querySelectorAll('*')) {
      // What is not drawn is not laid out for this: to measure inside a closed part would give
      // it its style early, and what opens it would then find nothing to begin from.
      if (!part.checkVisibility()) continue;
      const { x, y, width, height } = part.getBoundingClientRect();
      all += x + ',' + y + ',' + width + ',' + height + ';';
    }
    return all;
  };
  const first = held();
  if (first !== '') return first;
  const before = boxes();
  await new Promise((frame) => requestAnimationFrame(() => requestAnimationFrame(frame)));
  return held() || (boxes() === before ? '' : 'a box moved between two frames');
})()`;

interface Rest {
  /**
   * For a state that is shown while a read is under way and never ends (a page that is loading,
   * by design): the read is not waited for. Everything else is.
   */
  reading?: boolean;
}

/**
 * Waits until the page is at rest: the state a test of sizes, of a picture or of what moves claims
 * to read. The one way of the suite to do so; every such test goes through it before it measures.
 * It waits as long as a locator waits for its element, and then says what was not at rest.
 */
export const settled = (page: Page, { reading = false }: Rest = {}) =>
  expect
    .poll(() => page.evaluate<string>(unrest(!reading)), {
      message: "the page is at rest",
      timeout: 30_000,
    })
    .toBe("");

/**
 * Runs `read` on a page that was opened in light, and once more with the system in dark: the
 * colours change in place, so a state is loaded once for both. `read` waits with `settled` before
 * it reads colours (they change over a transition) and leaves the page as it found it. A failure
 * names the scheme it was read in.
 */
export async function inEachScheme(
  page: Page,
  read: (colorScheme: "light" | "dark") => Promise<void>,
): Promise<void> {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    try {
      await read(colorScheme);
    } catch (cause) {
      throw new Error(`in the ${colorScheme} scheme`, { cause });
    }
  }
}

/**
 * Runs `read` in the three looks a state is checked in, on one visit: 1332 wide in light and in
 * dark, and 390 wide in light. The page is left wide and in light.
 */
export async function inEachLook(
  page: Page,
  read: (look: "light" | "dark" | "narrow", width: number) => Promise<void>,
): Promise<void> {
  const height = page.viewportSize()?.height ?? 1100;
  const wide = () => page.setViewportSize({ width: 1332, height });
  await wide();
  await inEachScheme(page, async (colorScheme) => {
    await settled(page);
    await read(colorScheme, 1332);
  });
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 390, height });
  await settled(page);
  try {
    await read("narrow", 390);
  } catch (cause) {
    throw new Error("in the narrow window", { cause });
  }
  await wide();
  await settled(page);
}

/** Waits for what a section mounts after the page itself: a popup held open, a chart's values. */
async function allMounted(page: Page, id: string): Promise<void> {
  const late = SECTIONS.find((section) => section.id === id)?.late;
  if (late !== undefined)
    await expect
      .poll(() => page.locator(late.part).count(), { message: late.part })
      .toBe(late.count);
}

/** A strict page for the sections, with what it was opened for. */
async function sectionPage(
  s: Setup,
  { reducedMotion, recorded = false, ...options }: Opened,
): Promise<Watched> {
  const w = await watchedPage(s, options);
  if (reducedMotion !== undefined) await w.page.emulateMedia({ reducedMotion });
  if (recorded) await w.page.addInitScript(RECORD);
  // What the samples link to names no factory of the fixture home: a plain page in its place.
  await w.page.route(/\/tasks\b/, (route) =>
    route.fulfill({
      contentType: "text/html",
      body: "<title>Tasks</title>",
    }),
  );
  return w;
}

/**
 * Serves the control room for the tests of a file. What it gives opens a section, runs `body` on
 * it once all of it is mounted, and checks that nothing broke the policy.
 *
 * With `onePage` the tests of the file that open a section with the same options load it in one
 * page after another, not each in a new browser context: for a file whose tests only read. The
 * document is new for each, and what the browser keeps is cleared; a page that a test failed on
 * is not used again.
 */
export function servedSections({ onePage = false } = {}) {
  let s: Setup;
  const kept = new Map<string, Watched>();
  beforeAll(async () => {
    s = await setup();
  }, 120_000);
  afterAll(async () => {
    await s?.close();
  });
  return async (
    id: string,
    body: (page: Page) => Promise<void>,
    options: Opened = {},
  ): Promise<void> => {
    const key = JSON.stringify(options);
    const w = kept.get(key) ?? (await sectionPage(s, options));
    kept.delete(key);
    let clean = false;
    try {
      await w.page.goto(`${s.base}/workbench?section=${id}`);
      await w.page.locator(".bench-component h2").first().waitFor();
      await w.page.evaluate("document.fonts.ready.then(() => 0)");
      await allMounted(w.page, id);
      await body(w.page);
      await expectClean(w);
      if (onePage)
        await w.page.evaluate("localStorage.clear(); sessionStorage.clear()");
      clean = true;
    } finally {
      if (onePage && clean) kept.set(key, w);
      else await w.context.close();
    }
  };
}

/** One state of a section, on the first surface it is drawn on unless one is named. */
export const state = (page: Page, name: string, surface?: string) =>
  page
    .locator(
      surface === undefined ? "[data-surface]" : `[data-surface="${surface}"]`,
    )
    .locator(`> [aria-label="${name}"]`)
    .first();

/** The first element of a state of the section, as a script. */
export const inState = (name: string, part: string) =>
  `document.querySelector('[aria-label="${name}"] ${part}')`;

/** What a token comes to as the value of a property (`background-color`), as the page computes it. */
export const computed = (page: Page, property: string, token: string) =>
  page.evaluate<string>(
    `(() => { const e = document.body.appendChild(document.createElement('i')); e.style.setProperty('${property}', 'var(--ofs-${token})'); const v = getComputedStyle(e).getPropertyValue('${property}'); e.remove(); return v; })()`,
  );

export const colour = (page: Page, token: string) =>
  computed(page, "color", token);

/** One computed property of an element, or of its pseudo-element. */
export const style = (part: Locator, property: string, pseudo?: string) =>
  part.evaluate(
    (element, read): string =>
      element.ownerDocument.defaultView
        .getComputedStyle(element, read.pseudo)
        .getPropertyValue(read.property),
    { property, pseudo },
  );

/** The focus ring of the tokens is drawn around the element, or its pseudo-element. */
export async function expectRing(
  part: Locator,
  page: Page,
  pseudo?: string,
): Promise<void> {
  expect(await style(part, "outline-style", pseudo)).toBe("solid");
  expect(await style(part, "outline-width", pseudo)).toBe("2px");
  expect(await style(part, "outline-color", pseudo)).toBe(
    await colour(page, "accent"),
  );
}

export interface Move {
  /** The class of the part, with the pseudo-element if it is one. */
  part: string;
  /** The property of a transition, or the name of an animation. */
  what: string;
  duration: number;
  easing: string;
  endless: boolean;
  /** At the first frame after its duration it was finished. */
  ended: boolean | null;
}

/**
 * Runs `act` (a script) in the page and gives everything that moves because of it. The animations
 * are read in the same task as each change of the document, so a slow machine misses none.
 */
export const movesOf = (page: Page, act: string) =>
  page.evaluate<Move[]>(`new Promise((resolve) => {
    const before = new Set(document.getAnimations());
    const seen = new Map();
    const look = () => {
      for (const a of document.getAnimations()) {
        if (before.has(a) || seen.has(a)) continue;
        const { duration, iterations } = a.effect.getComputedTiming();
        seen.set(a, {
          part: (a.effect.target.getAttribute('class') ?? '').split(' ').at(-1) + (a.effect.pseudoElement ?? ''),
          what: a.transitionProperty ?? a.animationName,
          duration,
          easing: a.transitionProperty ? a.effect.getTiming().easing : a.effect.getKeyframes()[0].easing,
          endless: iterations === Infinity,
          ended: null,
        });
      }
    };
    new MutationObserver(look).observe(document, { subtree: true, childList: true, attributes: true });
    ${act};
    look();
    let frames = 0;
    const frame = () => {
      look();
      let waiting = false;
      for (const [a, move] of seen) {
        if (move.endless || move.ended !== null) continue;
        const now = document.timeline.currentTime;
        if (a.playState === 'idle') move.ended = false;
        else if (a.startTime === null || now - a.startTime < move.duration) waiting = true;
        else move.ended = a.playState === 'finished';
      }
      frames += 1;
      if (!waiting && frames > 20) resolve([...seen.values()]);
      else requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  })`);
