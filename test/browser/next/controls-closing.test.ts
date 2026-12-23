/**
 * How what floats over a page closes, in a real browser: it fades out over the hover duration where
 * it stands, is gone by then, and takes no click meanwhile; under reduced motion it is gone at once.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import {
  computed,
  inState,
  servedSections,
  settled,
  state,
} from "./support.js";

const onSection = servedSections();

const ESCAPE =
  "document.activeElement.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))";

/** The one a test opened, and not one the workbench holds open: as a script. */
const opened = (part: string, text = "") =>
  `[...document.querySelectorAll('${part}')].find((e) => e.closest('.bench-stage') === null && e.textContent.includes('${text}'))`;

const press = async (page: Page, name: string, role: "button" | "combobox") => {
  await state(page, name).getByRole(role).focus();
  await page.keyboard.press("Enter");
};

const TOAST = `document.querySelector('[aria-label="Toasts that arrive"] .kit-toast')`;

interface Closing {
  name: string;
  section: string;
  open: (page: Page) => Promise<void>;
  /** What fades, each a script that gives the element. */
  parts: string[];
  /** The script that closes it. */
  close: string;
}

const CLOSINGS: Closing[] = [
  {
    name: "a dialog and its backdrop",
    section: "dialog",
    open: (page) => press(page, "closed", "button"),
    parts: [opened(".kit-backdrop"), opened(".kit-dialog")],
    close: ESCAPE,
  },
  {
    name: "a popover",
    section: "popover",
    open: (page) => press(page, "closed", "button"),
    parts: [opened(".kit-popover", "Filter the tasks")],
    close: ESCAPE,
  },
  {
    name: "the list of a select",
    section: "select",
    open: (page) => press(page, "select, rest", "combobox"),
    parts: [inState("select, rest", ".kit-select-list")],
    close: ESCAPE,
  },
  {
    name: "a tooltip",
    section: "tooltip",
    open: async (page) => {
      await page.keyboard.press("Tab");
      await state(page, "closed").getByRole("button").focus();
    },
    parts: [inState("closed", ".kit-tooltip")],
    close: ESCAPE,
  },
  {
    name: "a toast",
    section: "toast",
    open: (page) => press(page, "arrives", "button"),
    parts: [TOAST],
    close: `${TOAST}.querySelector('button').click()`,
  },
];

/** Opens it and lets it come to rest. */
async function openFully(page: Page, { open, parts }: Closing) {
  await settled(page);
  await open(page);
  await expect
    .poll(() =>
      // Drawn, and past its first frame: before that nothing moves yet.
      page.evaluate<boolean>(
        `[${parts.join(", ")}].every((part) => part?.checkVisibility() && !part.hasAttribute('data-starting-style'))`,
      ),
    )
    .toBe(true);
  await settled(page);
}

interface Fade {
  /** One for each frame the part was still there. */
  frames: {
    opacity: number;
    top: number;
    hit: string;
    /** Milliseconds since its fade began; null before that. */
    time: number | null;
    moves: string[];
  }[];
  topBefore: number;
  gone: boolean;
}

/** Closes it and reads each part in every frame until all are gone. */
const fadesOf = (page: Page, { parts, close }: Closing) =>
  page.evaluate<Fade[]>(`new Promise((resolve) => {
    const parts = [${parts.join(", ")}];
    const top = (part) => part.getBoundingClientRect().top;
    const fades = parts.map((part) => ({ frames: [], topBefore: top(part), gone: false }));
    let left = 300;
    const read = () => {
      parts.forEach((part, at) => {
        // Base UI keeps the list of a select, hidden, for the next time.
        if (!part.isConnected || !part.checkVisibility()) return void (fades[at].gone = true);
        const { opacity, pointerEvents } = getComputedStyle(part);
        const moves = part.getAnimations();
        const start = moves[0]?.startTime ?? null;
        fades[at].frames.push({
          opacity: Number(opacity),
          top: top(part),
          hit: pointerEvents,
          time: start === null ? null : document.timeline.currentTime - start,
          moves: moves.map((a) => [a.transitionProperty, a.effect.getComputedTiming().duration, a.effect.getTiming().easing].join(' ')),
        });
      });
      left -= 1;
      if (left === 0 || fades.every((fade) => fade.gone)) resolve(fades);
      else requestAnimationFrame(read);
    };
    ${close};
    requestAnimationFrame(read);
  })`);

describe("what closes", () => {
  it.each(CLOSINGS)(
    "$name fades out where it stands and is gone within the hover duration",
    async (closing) => {
      await onSection(closing.section, async (page) => {
        await openFully(page, closing);
        const token = await computed(
          page,
          "transition-duration",
          "duration-hover",
        );
        const duration = Number.parseFloat(token) * 1000;
        const easing = await computed(
          page,
          "transition-timing-function",
          "ease",
        );
        for (const { frames, topBefore, gone } of await fadesOf(
          page,
          closing,
        )) {
          expect(gone).toBe(true);
          const opacities = frames.map((frame) => frame.opacity);
          expect(opacities).toEqual(opacities.toSorted((a, b) => b - a));
          expect(opacities.some((value) => value > 0)).toBe(true);
          // No click from the first frame, and no movement in any.
          expect(new Set(frames.map((frame) => frame.hit))).toEqual(
            new Set(["none"]),
          );
          expect(new Set(frames.map((frame) => frame.top))).toEqual(
            new Set([topBefore]),
          );
          expect(new Set(frames.flatMap((frame) => frame.moves))).toEqual(
            new Set([`opacity ${duration} ${easing}`]),
          );
          // A frame at the very end may still have it; the one after that does not.
          const late = frames.filter(({ time }) => (time ?? 0) >= duration);
          expect(late.length).toBeLessThanOrEqual(1);
        }
      });
    },
  );

  it.each(CLOSINGS)(
    "$name lets a click through to the page while it fades",
    async (closing) => {
      await onSection(closing.section, async (page) => {
        await openFully(page, closing);
        const part = closing.parts.at(-1);
        // The fade is held, so the click is made during it however slow the machine is.
        const middle = await page.evaluate<{ x: number; y: number }>(
          `new Promise((resolve) => {
            const part = window.closingPart = ${part};
            document.addEventListener('click', (e) => { window.landedOn = e.target; }, true);
            part.scrollIntoView({ block: 'nearest' });
            const box = part.getBoundingClientRect();
            ${closing.close};
            window.landedOn = undefined;
            const hold = () => {
              const fades = document.getAnimations().filter((a) => a.transitionProperty === 'opacity');
              if (fades.length === 0) return requestAnimationFrame(hold);
              for (const fade of fades) fade.pause();
              resolve({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
            };
            requestAnimationFrame(hold);
          })`,
        );
        await page.mouse.click(middle.x, middle.y);
        // Not on what closes, nor on the place or the backdrop Base UI lays around it. A backdrop
        // the workbench holds open in a stage is the page: which stage lies under the click
        // depends on how many rows the list of sections takes.
        expect(
          await page.evaluate(`(() => {
            const { closingPart: part, landedOn } = window;
            const around = part.closest('.kit-place, .kit-toasts') ?? part;
            return {
              fading: part.checkVisibility(),
              landed: landedOn instanceof Element && landedOn !== document.documentElement,
              onWhatCloses: around.contains(landedOn) || (landedOn?.getAttribute('role') === 'presentation' && landedOn.closest('.bench-stage') === null),
            };
          })()`),
        ).toEqual({ fading: true, landed: true, onWhatCloses: false });
        await page.evaluate(
          "for (const a of document.getAnimations()) if (a.playState === 'paused') a.play()",
        );
        await expect
          .poll(() => page.evaluate("window.closingPart.checkVisibility()"))
          .toBe(false);
      });
    },
  );

  it("the button under a dialog that fades opens it again", async () => {
    await onSection("dialog", async (page) => {
      const opener = state(page, "closed").getByRole("button");
      const box = await opener.boundingBox();
      if (box === null) throw new Error("the button is not drawn");
      const dialog = page.getByRole("dialog", { name: "Cancel this task?" });
      for (const _ of [1, 2, 3]) {
        // By the mouse and with no wait for the button to be free: that is what is tested.
        await page.mouse.click(box.x + 5, box.y + 5);
        await dialog.waitFor();
        await page.keyboard.press("Escape");
      }
      await dialog.waitFor({ state: "detached" });
    });
  });

  it.each(CLOSINGS)(
    "$name is gone at once under reduced motion",
    async (closing) => {
      await onSection(
        closing.section,
        async (page) => {
          await openFully(page, closing);
          for (const { frames, gone } of await fadesOf(page, closing)) {
            expect(gone).toBe(true);
            expect(frames.flatMap((frame) => frame.moves)).toEqual([]);
            expect(frames.every((frame) => frame.opacity === 0)).toBe(true);
          }
        },
        { reducedMotion: "reduce" },
      );
    },
  );
});
