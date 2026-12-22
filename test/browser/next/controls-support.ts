/**
 * Shared by the browser tests of the new control room's controls (`app/src/kit/`): the server over
 * the fixture home, a section of the workbench on a strict page, and what is read from it.
 */
import type { Locator, Page } from "playwright";
import { afterAll, beforeAll, expect } from "vitest";
import { expectClean } from "../app/support.js";
import { setup, watchedPage, type Setup } from "../helpers.js";

interface Opened {
  colorScheme?: "light" | "dark";
  reducedMotion?: "reduce";
  clipboard?: boolean;
}

/**
 * Serves the control room for the tests of a file. What it gives opens a section, runs `body` on
 * it, and checks that nothing broke the policy.
 */
export function servedSections() {
  let s: Setup;
  beforeAll(async () => {
    s = await setup({ next: true });
  }, 120_000);
  afterAll(async () => {
    await s?.close();
  });
  return async (
    id: string,
    body: (page: Page) => Promise<void>,
    { reducedMotion, ...options }: Opened = {},
  ): Promise<void> => {
    const w = await watchedPage(s, options);
    try {
      if (reducedMotion !== undefined)
        await w.page.emulateMedia({ reducedMotion });
      await w.page.goto(`${s.base}/workbench?section=${id}`);
      await w.page.locator(".bench-component h2").first().waitFor();
      await body(w.page);
      await expectClean(w);
    } finally {
      await w.context.close();
    }
  };
}

/** One state of a section, on the first surface it is drawn on. */
export const state = (page: Page, name: string) =>
  page.getByRole("group", { name, exact: true }).first();

/** The first element of a state of the section, as a script. */
export const inState = (name: string, part: string) =>
  `document.querySelector('[aria-label="${name}"] ${part}')`;

/** What a token comes to as the value of a property, as the page computes it. */
export const computed = (page: Page, property: string, token: string) =>
  page.evaluate<string>(
    `(() => { const e = document.body.appendChild(document.createElement('i')); e.style.${property} = 'var(--ofs-${token})'; const v = getComputedStyle(e).${property}; e.remove(); return v; })()`,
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

/** Lets what is shown with the page come to rest, so only what a test does moves. */
export const settled = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate<number>(
        "document.getAnimations().filter((a) => a.effect.getComputedTiming().iterations !== Infinity).length",
      ),
    )
    .toBe(0);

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
          part: a.effect.target.className.split(' ').at(-1) + (a.effect.pseudoElement ?? ''),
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

const touched = (of: string) =>
  ["rest", "hover", "focus-visible", "pressed"].map((how) => `${of}, ${how}`);

/** Every state of each section, by its label, and on how many surfaces it is drawn. */
export const SECTIONS = [
  {
    id: "button",
    surfaces: 4,
    states: [
      ...["primary", "secondary", "ghost"].flatMap((look) => [
        ...touched(look),
        `${look}, disabled`,
        `${look}, loading`,
      ]),
      ...touched("icon"),
      "icon, disabled",
      "dense",
      "turns to loading and back",
      "long text",
    ],
  },
  {
    id: "field",
    surfaces: 2,
    states: ["field", "textarea"].flatMap((of) => [
      ...touched(of),
      `${of}, empty`,
      `${of}, disabled`,
      `${of}, error`,
      `${of}, long text`,
    ]),
  },
  {
    id: "select",
    surfaces: 2,
    states: [
      ...touched("select"),
      "nothing chosen",
      "disabled",
      "error",
      "long text",
      "empty",
    ],
  },
  {
    id: "choice",
    surfaces: 4,
    states: [
      ...touched("switch on"),
      ...touched("switch off"),
      "switch, disabled",
      "switch, long text",
      ...touched("checkbox selected"),
      ...touched("checkbox"),
      "checkbox, disabled",
      "checkbox, long text",
      ...["radio", "option card"].flatMap((of) => [
        ...touched(`${of}, one selected`),
        `${of}, nothing selected`,
        `${of}, disabled`,
        `${of}, long text`,
      ]),
    ],
  },
  {
    id: "tabs",
    surfaces: 4,
    states: ["underline", "pill"].flatMap((look) => [
      ...touched(`${look}, one selected`),
      `${look}, disabled`,
      `${look}, long text`,
    ]),
  },
  {
    id: "pill",
    surfaces: 4,
    states: [
      "ok",
      "fail",
      "run",
      "warn",
      "merge",
      "run, live",
      "with its own word",
      "with no word",
      "turns from run to fail",
      "badge",
      "count",
      "count, large",
      "source",
      "long text",
    ],
  },
  {
    id: "tooltip",
    surfaces: 4,
    states: ["closed", "open", "open, long text", "no text"],
  },
  {
    id: "popover",
    surfaces: 2,
    states: ["closed", "open", "open, long text"],
  },
  {
    id: "dialog",
    surfaces: 1,
    states: [
      "closed",
      "open",
      "open, with a field in error",
      "open, long text",
    ],
  },
  {
    id: "toast",
    surfaces: 1,
    states: [
      "ok, fail, run, warn, merge (five, the most shown at once)",
      "no description, long text",
      "arrives",
    ],
  },
  {
    id: "card",
    surfaces: 4,
    states: [
      "card",
      "card, long text",
      "card, empty",
      "section",
      "section, with a control",
      "section, long text",
      "divider",
    ],
  },
  {
    id: "data-state",
    surfaces: 2,
    states: ["loading", "empty", "stale", "unavailable", "error", "long text"],
  },
  {
    id: "command",
    surfaces: 4,
    states: [...touched("command"), "copied", "not copied", "long text"],
  },
];
