/**
 * The Inbox in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=inbox/<id>`), in light and in dark, where axe finds nothing; that the
 * cards' parts lie where they belong; and what a long answer and the keyboard do. Every test ends by checking that the
 * policy was not violated and that every request was a GET (`shell-support.ts`). Each state is also
 * written as a picture to `test-output/ui-screenshots`, for a person to look at. What the live
 * stream changes: `inbox-live.test.ts`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";
import { boxesOf } from "./tasks-support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["waiting", /waiting 12m/],
  ["nothing-waiting", /Nothing waiting on you/],
  ["answered", /Showing 20 of 44 answered gates of storefront/],
  ["none-ever", /No gate of this factory has been answered yet\./],
  ["no-match", /No answered gate matches the filters\./],
  ["long-text", /\*\*not bold\*\*/],
  ["long-text-open", /waiting 5m/],
  ["fields-absent", /Who answered is not available/],
  ["loading", /Loading the gates/],
  ["unavailable", /The control room's server does not answer/],
];

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

describe("every state of the Inbox", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (state, words) => {
      await on(`/workbench/shell?state=inbox/${state}`, (page) =>
        inEachScheme(page, async (colorScheme) => {
          // High enough to see the whole page in the picture.
          await page.setViewportSize({ width: 1280, height: 2200 });
          await expect
            .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
            .toMatch(words);
          // A state that is loading keeps its read open, by design.
          await settled(page, { reading: state.endsWith("loading") });
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: join(SHOTS, `next-inbox-${state}-${colorScheme}.png`),
          });
          expect(await axeFinds(page)).toEqual([]);
          // The window, the page area and the lists are no wider than they are seen.
          const wider = await page.evaluate<number[]>(
            "[document.documentElement, ...document.querySelectorAll('main, .ofs-answers, .ofs-waits, .ofs-waits-one')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(wider.filter((width) => width > 0)).toEqual([]);
        }),
      );
    },
  );
});

const ANSWERED = "/workbench/shell?state=inbox/answered";

describe("the answered gates", () => {
  it("the answers that sent a task on, that sent it back and the others have grounds of their own", async () => {
    await on(ANSWERED, async (page) => {
      await page.locator(".ofs-answers-row").first().waitFor();
      await settled(page);
      const tones = await page.evaluate<string[]>(
        "[...document.querySelectorAll('.ofs-answers-given')].map((pill) => pill.getAttribute('data-sent') + ' ' + getComputedStyle(pill).backgroundColor)",
      );
      const distinct = [...new Set(tones)].map((tone) => tone.split(/ (.*)/));
      expect(distinct.map(([sent]) => sent).toSorted()).toEqual([
        "back",
        "null",
        "on",
      ]);
      expect(new Set(distinct.map(([, ground]) => ground)).size).toBe(3);
    });
  });

  it("a long answer is cut, and a button of its own shows all of it; what looks like markup is text", async () => {
    await on("/workbench/shell?state=inbox/long-text", async (page) => {
      const rows = page.locator(".ofs-answers-row");
      await rows.first().waitFor();
      expect(await page.locator("main img, main script").count()).toBe(0);
      const note = rows.first().locator("blockquote");
      const cut = await note.innerText();
      expect(cut.endsWith("…”")).toBe(true);
      const all = rows.first().getByRole("button", { name: "Show all of it" });
      await all.focus();
      await page.keyboard.press("Enter");
      await rows.first().getByRole("button", { name: "Show less" }).waitFor();
      expect((await note.innerText()).length).toBeGreaterThan(cut.length);
      // The card is no wider for it.
      const wider = await page.evaluate<number>(
        "(() => { const e = document.querySelector('.ofs-answers'); return e.scrollWidth - e.clientWidth; })()",
      );
      expect(wider).toBe(0);
    });
  });
});

describe("the gates that wait", () => {
  it("are cards under each other, each with its button beside its link", async () => {
    await on("/workbench/shell?state=inbox/waiting", async (page) => {
      await page.locator(".ofs-waits-card").first().waitFor();
      await settled(page);
      const [first, second] = await boxesOf(page, ".ofs-waits-card");
      const [go] = await boxesOf(page, ".ofs-waits-go");
      const [answer] = await boxesOf(page, ".ofs-waits-row > .kit-button");
      if (!first || !second || !go || !answer)
        throw new Error("a card is not drawn");
      expect(second.y).toBeGreaterThanOrEqual(first.y + first.height);
      expect(answer.x).toBeGreaterThanOrEqual(go.x + go.width);
      expect(answer.x + answer.width).toBeLessThanOrEqual(
        first.x + first.width,
      );
    });
  });

  it("the form of a gate opens inside its card, under its line and as wide as the card", async () => {
    await on("/workbench/shell?state=inbox/answer", async (page) => {
      await page.locator(".ofs-waits-form").waitFor();
      await settled(page);
      const [card] = await boxesOf(page, ".ofs-waits-card");
      const [row] = await boxesOf(page, ".ofs-waits-row");
      const [form] = await boxesOf(page, ".ofs-waits-form");
      if (!card || !row || !form) throw new Error("the form is not drawn");
      expect(form.y).toBeGreaterThanOrEqual(row.y + row.height);
      expect(form.x).toBeGreaterThanOrEqual(card.x);
      expect(form.x + form.width).toBeLessThanOrEqual(card.x + card.width);
      // All of the card but its border.
      expect(form.width).toBeGreaterThan(card.width * 0.95);
      expect(form.y + form.height).toBeLessThanOrEqual(card.y + card.height);
      expect(await page.locator(".ofs-waits-form").count()).toBe(1);
    });
  });
});
