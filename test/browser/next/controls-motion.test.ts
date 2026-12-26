/**
 * How the controls of the new control room move, in a real browser: what moves takes the motion
 * tokens and has ended within its duration, and a change of state and a press are drawn at once.
 * How what is open closes is in `controls-closing.test.ts`; that nothing else moves by itself, and
 * what is live beats with the pulse, is in `every-state.ts`; that nothing moves under reduced motion
 * is held by `app/src/styles/motion-rules.test.ts`.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import {
  colour,
  computed,
  inState,
  movesOf,
  servedSections,
  settled,
  state,
  style,
} from "./support.js";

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
    name: "a switch that is turned",
    section: "choice",
    act: `${inState("switch off, rest", "input")}.click()`,
    duration: "duration-hover",
    moves: ["kit-switch background-color", "kit-switch::before translate"],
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

const tokenMs = async (page: Page, token: string) =>
  Math.round(
    Number.parseFloat(await computed(page, "transition-duration", token)) *
      1000,
  );
const tokenCurve = (page: Page, token: string) =>
  computed(page, "transition-timing-function", token);

describe("what an act moves", () => {
  it.each(ANIMATED)(
    "$name takes $duration and the one easing, and has ended by then",
    async ({ section, act, duration, moves }) => {
      await onSection(section, async (page) => {
        await settled(page);
        const seen = await movesOf(page, act);
        expect([...new Set(seen.map((m) => `${m.part} ${m.what}`))]).toEqual(
          expect.arrayContaining(moves),
        );
        const ms = await tokenMs(page, duration);
        const hover = await tokenMs(page, "duration-hover");
        expect([hover, ms].every((value) => value > 0)).toBe(true);
        const ease = await tokenCurve(page, "ease");
        for (const move of seen)
          expect(move).toMatchObject({
            // The button that opens something is filled meanwhile, at a fill's own speed.
            duration: move.part === "kit-button" ? hover : ms,
            easing: ease,
            endless: false,
            ended: true,
          });
      });
    },
  );
});

describe("what is drawn at once", () => {
  it("a run that fails has its word and its colour in one frame", async () => {
    await onSection("pill", async (page) => {
      const change = "turns from run to fail";
      const moves = await movesOf(page, `${inState(change, "button")}.click()`);
      expect(moves).toEqual([]);
      const pill = state(page, change).locator(".kit-pill");
      expect(await pill.textContent()).toBe("Failed");
      expect(await style(pill, "color")).toBe(
        await colour(page, "status-fail-ink"),
      );
    });
  });

  it("a press", async () => {
    await onSection("button", async (page) => {
      await state(page, "secondary, rest").getByRole("button").hover();
      await page.mouse.down();
      const fill = await page.evaluate<string>(
        `getComputedStyle(${inState("secondary, rest", "button")}).backgroundColor`,
      );
      expect(fill).toBe(await colour(page, "surface-active"));
      await page.mouse.up();
    });
  });
});
