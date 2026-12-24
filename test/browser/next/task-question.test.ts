/**
 * The box of a reply on the page of a task that waits at a gate, in a real browser: the layer over
 * it moves nothing and leaves nothing under it to reach, its button leads into the question, its
 * colours can be read in every built-in theme, and it fades.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { contrast } from "../../../app/src/theme/contrast.js";
import { SHOTS } from "../helpers.js";
import { boxOf, servedShell } from "./shell-support.js";
import { movesOf, settled } from "./support.js";

const { on } = servedShell();

/** The built-in themes, as the sheet names them: the default is what holds without one. */
const THEMES = [
  "default",
  ...Array.from(
    readFileSync(
      join(import.meta.dirname, "../../../app/src/styles/tokens/themes.css"),
      "utf8",
    ).matchAll(/^\[data-theme="([\w-]+)"\] \{$/gm),
    ([, id = ""]) => id,
  ),
];

const BOX = ".ofs-reply";
const COVER = ".ofs-reply-cover";
const YOURS = "This task is waiting for your answer";
const way = (page: Page) =>
  page.getByRole("button", { name: "Go to the question" });

const at = (
  state: string,
  body: (page: Page) => Promise<void>,
  options: Parameters<typeof on>[2] = {},
) =>
  on(
    `/workbench/shell?state=task/${state}`,
    async (page) => {
      await page.locator(BOX).waitFor();
      await settled(page);
      await body(page);
    },
    options,
  );

/** What has the focus: the card or the box it is in, and what it is. */
const focused = (page: Page) =>
  page.evaluate<string>(
    `(() => {
      const e = document.activeElement;
      const of = e.closest('section')?.getAttribute('aria-label') ?? '';
      return of + ' > ' + (e.value || e.textContent || e.tagName);
    })()`,
  );

/** The name of everything the browser gives to a screen reader. */
async function readOut(page: Page): Promise<string[]> {
  const session = await page.context().newCDPSession(page);
  const { nodes } = await session.send("Accessibility.getFullAXTree");
  return nodes
    .filter(({ ignored }) => !ignored)
    .map(({ name }) => String(name?.value ?? ""));
}

describe("the box of a reply while a question is open", () => {
  it.each([1440, 390])(
    "in a window %i wide the layer is over all of the box, and the box is as large and where it is without it",
    async (width) => {
      await at("waiting", async (page) => {
        await page.setViewportSize({ width, height: 900 });
        await settled(page);
        const [box, cover] = [await boxOf(page, BOX), await boxOf(page, COVER)];
        expect(cover).toEqual(box);
        // Its words are inside it, whole.
        const [line, button] = [
          await boxOf(page, `${COVER} > p`),
          await boxOf(page, `${COVER} > button`),
        ];
        for (const part of [line, button]) {
          expect(part.y).toBeGreaterThan(box.y);
          expect(part.y + part.height).toBeLessThan(box.y + box.height);
          expect(part.x).toBeGreaterThan(box.x);
          expect(part.x + part.width).toBeLessThan(box.x + box.width);
        }
        await page.evaluate(`document.querySelector('${COVER}').remove()`);
        expect(await boxOf(page, BOX)).toEqual(box);
      });
    },
  );

  it("the button brings the question into view with the focus in its form, and comes after what is over the box, which Tab passes by", async () => {
    await at("waiting", async (page) => {
      // The layer came by itself and took nothing.
      expect(
        await page.evaluate(`document.activeElement.closest('${BOX}')`),
      ).toBeNull();
      await page.getByText(YOURS).waitFor();
      await way(page).focus();
      await page.keyboard.press("Enter");
      expect(await focused(page)).toBe(
        "Human gate: ship, after review > approve",
      );
      const gate = await boxOf(page, ".ofs-gate");
      const area = await boxOf(page, "main");
      expect(gate.y).toBeGreaterThanOrEqual(area.y);
      expect(gate.y).toBeLessThan(area.y + area.height / 2);

      // From the way to the question, Tab goes on past the box and Shift+Tab before it.
      const inBox = () =>
        page.evaluate<boolean>(
          `document.activeElement.closest('${BOX} [inert]') !== null`,
        );
      for (const key of ["Tab", "Shift+Tab"]) {
        await way(page).focus();
        await page.keyboard.press(key);
        expect(await focused(page)).not.toContain("Reply to");
        expect(await inBox()).toBe(false);
      }
      const read = await readOut(page);
      expect(read).toContain(YOURS);
      expect(read.filter((name) => name.startsWith("Message to"))).toEqual([]);
      const { x, y } = await boxOf(page, "textarea.ofs-reply-text");
      await page.mouse.click(x + 4, y + 4);
      expect(await inBox()).toBe(false);
    });
  });

  it("once the question is answered the layer fades and the box is there, as large as it was", async () => {
    await at("answer-taken", async (page) => {
      const { height } = await boxOf(page, BOX);
      await page.getByRole("button", { name: "Answer", exact: true }).click();
      await page.locator(COVER).waitFor({ state: "detached" });
      await settled(page);
      expect((await boxOf(page, BOX)).height).toBe(height);
      const words = page.getByRole("textbox", { name: /^Message to/ });
      await words.fill("Log how long the build took.");
      expect(await words.inputValue()).toBe("Log how long the build took.");
    });
  });

  it("comes in 160 ms and goes in 120 ms by fading alone, and at once when motion is reduced", async () => {
    // Played again as it comes and as it goes, on the layer as it is drawn.
    const played = (page: Page, act: string) =>
      movesOf(page, `document.querySelector('${COVER}').${act}`);
    const again =
      "replaceWith(document.querySelector('.ofs-reply-cover').cloneNode(true))";
    const goes = "setAttribute('data-leaving', 'true')";
    await at("waiting", async (page) => {
      const coming = await played(page, again);
      const going = await played(page, goes);
      expect(
        [...coming, ...going].map(({ part, what, duration, ended }) => [
          part,
          what,
          duration,
          ended,
        ]),
      ).toEqual([
        ["ofs-reply-cover", "ofs-reply-cover-in", 160, true],
        ["ofs-reply-cover", "ofs-reply-cover-out", 120, true],
      ]);
    });
    await at(
      "waiting",
      async (page) => {
        for (const act of [again, goes])
          for (const { duration } of await played(page, act))
            expect(duration).toBe(0);
      },
      { reducedMotion: "reduce" },
    );
  });

  it("its line, its mark and its button are read at 4.5:1 or more in every built-in theme, in light and in dark", async () => {
    await at("waiting", async (page) => {
      mkdirSync(SHOTS, { recursive: true });
      expect(THEMES.length).toBeGreaterThan(5);
      for (const theme of THEMES)
        for (const mode of ["light", "dark"]) {
          await page.evaluate(
            `Object.assign(document.documentElement.dataset, ${JSON.stringify({ theme, mode })})`,
          );
          await settled(page);
          const read = await page.evaluate<[on: string, ink: string][]>(
            `(() => {
              const hex = (colour) => '#' + colour.match(/\\d+/g).slice(0, 3).map((n) => Number(n).toString(16).padStart(2, '0')).join('');
              const of = (part, property) => hex(getComputedStyle(document.querySelector('${COVER}' + part))[property]);
              const fill = of('', 'backgroundColor');
              return [
                [fill, of(' > p', 'color')],
                [fill, of(' > p > svg', 'color')],
                [of(' > button', 'backgroundColor'), of(' > button', 'color')],
              ];
            })()`,
          );
          for (const [surface, ink] of read)
            expect(
              contrast(surface, ink),
              `${theme}, ${mode}: ${ink} on ${surface}`,
            ).toBeGreaterThanOrEqual(4.5);
          await page.locator(BOX).screenshot({
            path: join(SHOTS, `next-question-${theme}-${mode}.png`),
          });
        }
    });
  });
});
