/**
 * How the controls of the new control room move, in a real browser: what moves takes the motion
 * tokens and has ended within its duration, only what is live moves by itself, a change of state and
 * a press are drawn at once, and under reduced motion nothing moves and nothing is lost. How what is
 * open closes is in `controls-closing.test.ts`.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import {
  colour,
  computed,
  inState,
  type Move,
  movesOf,
  SECTIONS,
  servedSections,
  settled,
  state,
  style,
} from "./controls-support.js";

const onSection = servedSections();

const forced = (name: string, how: string) =>
  `document.querySelector('[aria-label="${name}"]').setAttribute('data-force', '${how}')`;

interface AnimatedPart {
  name: string;
  section: string;
  act: string;
  /** The token of its duration. */
  duration: "duration-hover" | "duration-popup" | "duration-panel";
  /** Each part and property that must move. */
  moves: string[];
}

const ANIMATED: AnimatedPart[] = [
  {
    name: "a button under the pointer",
    section: "button",
    act: forced("primary, rest", "hover"),
    duration: "duration-hover",
    moves: ["kit-button background-color"],
  },
  {
    name: "a ghost button under the pointer",
    section: "button",
    act: forced("ghost, rest", "hover"),
    duration: "duration-hover",
    moves: ["kit-button color"],
  },
  {
    name: "an icon button under the pointer",
    section: "button",
    act: forced("icon, rest", "hover"),
    duration: "duration-hover",
    moves: ["kit-button background-color"],
  },
  {
    name: "a field under the pointer",
    section: "field",
    act: forced("field, rest", "hover"),
    duration: "duration-hover",
    moves: ["kit-input border-top-color"],
  },
  {
    name: "a select under the pointer",
    section: "select",
    act: forced("select, rest", "hover"),
    duration: "duration-hover",
    moves: ["kit-select border-top-color"],
  },
  {
    name: "a switch that is turned",
    section: "choice",
    act: `${inState("switch off, rest", "input")}.click()`,
    duration: "duration-hover",
    moves: [
      "kit-switch background-color",
      "kit-switch::before background-color",
      "kit-switch::before translate",
    ],
  },
  {
    name: "a checkbox that is ticked",
    section: "choice",
    act: `${inState("checkbox, rest", "input")}.click()`,
    duration: "duration-hover",
    moves: ["kit-check background-color", "kit-check::before opacity"],
  },
  {
    name: "a radio button that is chosen",
    section: "choice",
    act: `${inState("radio, one selected, rest", "input:not(:checked)")}.click()`,
    duration: "duration-hover",
    moves: ["kit-radio::before opacity"],
  },
  {
    name: "an option card under the pointer",
    section: "choice",
    act: forced("option card, one selected, rest", "hover"),
    duration: "duration-hover",
    moves: ["kit-card background-color"],
  },
  {
    name: "a tab that is chosen",
    section: "tabs",
    act: `${inState("underline, one selected, rest", "[role=tab]:nth-of-type(2)")}.click()`,
    duration: "duration-hover",
    moves: ["kit-tab::after background-color", "kit-tab color"],
  },
  {
    name: "a pill segment that is chosen",
    section: "tabs",
    act: `${inState("pill, one selected, rest", "[role=tab]:nth-of-type(2)")}.click()`,
    duration: "duration-hover",
    moves: ["kit-tab background-color", "kit-tab color"],
  },
  {
    name: "a tooltip",
    section: "tooltip",
    act: `${inState("closed", "button")}.focus()`,
    duration: "duration-popup",
    moves: ["kit-tooltip opacity"],
  },
  {
    name: "a popover",
    section: "popover",
    act: `${inState("closed", "button")}.click()`,
    duration: "duration-popup",
    moves: ["kit-popover opacity"],
  },
  {
    name: "the list of a select",
    section: "select",
    act: `${inState("select, rest", "button")}.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))`,
    duration: "duration-popup",
    moves: ["kit-select-list opacity"],
  },
  {
    name: "a dialog",
    section: "dialog",
    act: `${inState("closed", "button")}.click()`,
    duration: "duration-panel",
    moves: [
      "kit-backdrop opacity",
      "kit-dialog opacity",
      "kit-dialog translate",
    ],
  },
  {
    name: "a toast",
    section: "toast",
    act: `${inState("arrives", "button")}.click()`,
    duration: "duration-panel",
    moves: ["kit-toast opacity", "kit-toast translate"],
  },
];

/** The easing tokens, as an animation reports them. */
const EASE = "cubic-bezier(0.2, 0.7, 0.2, 1)";
const EASE_PULSE = "cubic-bezier(0.45, 0, 0.55, 1)";
const tokenMs = async (page: Page, token: string) =>
  Math.round(
    Number.parseFloat(await computed(page, "transitionDuration", token)) * 1000,
  );
const tokenCurve = (page: Page, token: string) =>
  computed(page, "transitionTimingFunction", token);

describe("what an act moves", () => {
  it.each(ANIMATED)(
    "$name takes $duration and the one easing, and has ended by then",
    async ({ section, act, duration, moves }) => {
      await onSection(section, async (page) => {
        // The list the workbench holds open would close, and so move, when another opens.
        if (section === "select") await page.keyboard.press("Escape");
        await expect.poll(() => page.getByRole("listbox").count()).toBe(0);
        await settled(page);
        const seen = await movesOf(page, act);
        expect([...new Set(seen.map((m) => `${m.part} ${m.what}`))]).toEqual(
          expect.arrayContaining(moves),
        );
        const ms = await tokenMs(page, duration);
        const hover = await tokenMs(page, "duration-hover");
        expect([hover, ms].every((value) => value > 0)).toBe(true);
        expect(await tokenCurve(page, "ease")).toBe(EASE);
        for (const move of seen)
          expect(move).toMatchObject({
            // The button that opens something is filled meanwhile, at a fill's own speed.
            duration: move.part === "kit-button" ? hover : ms,
            easing: EASE,
            endless: false,
            ended: true,
          });
      });
    },
  );

  it.each(ANIMATED)(
    "$name does not move under reduced motion",
    async ({ section, act }) => {
      await onSection(
        section,
        async (page) => {
          expect(await movesOf(page, act)).toEqual([]);
        },
        { reducedMotion: "reduce" },
      );
    },
  );
});

/** Each place with the pulse: only something live has one. */
const LIVE = [
  { section: "button", name: "primary, loading" },
  { section: "pill", name: "run, live" },
  { section: "data-state", name: "loading" },
  {
    section: "toast",
    name: "ok, fail, run, warn, merge (five, the most shown at once)",
  },
];
const pulses = (page: Page, name: string) =>
  page.evaluate<Pick<Move, "what" | "duration" | "easing" | "endless">[]>(
    `${inState(name, ".kit-live")}.getAnimations().map((a) => ({
      what: a.animationName,
      duration: a.effect.getComputedTiming().duration,
      easing: a.effect.getKeyframes()[0].easing,
      endless: a.effect.getComputedTiming().iterations === Infinity,
    }))`,
  );

describe("what is live", () => {
  it.each(LIVE)(
    "$name ($section) beats with the pulse, and stands still under reduced motion",
    async ({ section, name }) => {
      await onSection(section, async (page) => {
        expect(await tokenCurve(page, "ease-pulse")).toBe(EASE_PULSE);
        expect(await pulses(page, name)).toEqual([
          {
            what: "ofs-pulse",
            duration: await tokenMs(page, "duration-pulse"),
            easing: EASE_PULSE,
            endless: true,
          },
        ]);
      });
      await onSection(
        section,
        async (page) => {
          expect(await pulses(page, name)).toEqual([]);
          // Nothing is lost: the word and the mark are there.
          const mark = state(page, name).locator(".kit-live").first();
          expect((await mark.boundingBox())?.width).toBe(8);
          expect(await style(mark, "opacity")).toBe("1");
        },
        { reducedMotion: "reduce" },
      );
    },
  );

  it("nothing else moves by itself", async () => {
    for (const { id } of SECTIONS)
      await onSection(id, async (page) => {
        await settled(page);
        const others = await page.evaluate<number>(
          "document.getAnimations().filter((a) => !a.effect.target.classList.contains('kit-live')).length",
        );
        expect(others, id).toBe(0);
      });
  });
});

describe("what is drawn at once", () => {
  it("a run that fails has its word and its colour in one frame", async () => {
    await onSection("pill", async (page) => {
      const mark = state(page, "run, live").locator(".kit-live");
      expect(await style(mark, "background-color")).toBe(
        await colour(page, "status-run"),
      );
      const change = "turns from run to fail";
      const moves = await movesOf(page, `${inState(change, "button")}.click()`);
      expect(moves).toEqual([]);
      const pill = state(page, change).locator(".kit-pill");
      expect(await pill.textContent()).toBe("Failed");
      expect(await style(pill, "color")).toBe(
        await colour(page, "status-fail"),
      );
    });
  });

  it("a press, also on what opens a dialog that was closed as it came in", async () => {
    await onSection("button", async (page) => {
      await state(page, "secondary, rest").getByRole("button").hover();
      await page.mouse.down();
      const fill = await page.evaluate<string>(
        `getComputedStyle(${inState("secondary, rest", "button")}).backgroundColor`,
      );
      expect(fill).toBe(await colour(page, "surface-active"));
      await page.mouse.up();
    });
    await onSection("dialog", async (page) => {
      await settled(page);
      // Closed while it still comes in, and the page answers the next click.
      const opener = state(page, "closed").getByRole("button");
      const dialog = page.getByRole("dialog", { name: "Cancel this task?" });
      for (const _ of [1, 2]) {
        await opener.click();
        await dialog.waitFor();
        await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "detached" });
      }
      const moves = await movesOf(page, "0");
      expect(moves).toEqual([]);
    });
  });
});
