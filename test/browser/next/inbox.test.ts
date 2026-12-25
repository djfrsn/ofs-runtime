/**
 * The Inbox in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=inbox/<id>`), in light and in dark, where axe finds nothing; the sizes
 * of the design; and what a long answer and the keyboard do. Every test ends by checking that the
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
  ["waiting", /Is this the right scope for the change\? · waiting 12m/],
  ["nothing-waiting", /Nothing waiting on you/],
  ["answered", /Showing 20 of 44 answered gates of storefront/],
  [
    "none-answered",
    /No gate of this factory was answered in the last 90 days\./,
  ],
  ["none-ever", /No gate of this factory has been answered yet\./],
  ["no-match", /No answered gate matches the filters\./],
  ["no-match-open", /No gate that waits matches the filters\./],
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
  it("have the design's sizes in a window 1440 wide", async () => {
    await on(ANSWERED, async (page) => {
      await page.setViewportSize({ width: 1440, height: 1220 });
      await page.locator(".ofs-answers-row").first().waitFor();
      await settled(page);
      const one = async (selector: string) => {
        const [box] = await boxesOf(page, selector);
        if (box === undefined) throw new Error(`${selector} is not drawn`);
        return box;
      };
      const sidebar = await one(".shell-sidebar");
      const card = await one(".ofs-answers");
      const row = await one(".ofs-answers-row");
      const given = await one(".ofs-answers-given");
      const mark = await one(".ofs-answers-mark");
      const filter = await one(".ofs-filter-button");
      const tab = await one(".ofs-state-tab");
      // The card: 34 from the sidebar and from the window's edge, its rows 17 inside it.
      expect(Math.round(card.x - sidebar.width)).toBe(34);
      expect(Math.round(card.x + card.width)).toBe(1440 - 31);
      expect(Math.round(row.x - card.x)).toBe(17);
      // A row of two lines: 14 over and under, the gate's name with its line, 23 high, and the
      // answer and who gave it.
      expect(Math.round(row.height)).toBe(81);
      expect((await one(".ofs-gate-name")).height).toBe(23);
      expect(given.height).toBe(21);
      expect([mark.width, mark.height]).toEqual([20, 20]);
      expect(filter.height).toBe(32);
      expect(tab.height).toBe(28);
      const more = await one(".ofs-answers-foot .kit-button");
      expect(more.height).toBe(32);
      // The head: the title, the lead of three lines at its measure, the way back beside them; the
      // tabs begin where the title does, 16 under the lead, and the card 16 under the filters.
      const title = await one("main h1");
      const lead = await one(".kit-page-about");
      const back = await one(".kit-page-head-action .kit-button");
      expect(Math.round(tab.x)).toBe(Math.round(title.x));
      expect([lead.width, Math.round(lead.height)]).toEqual([620, 61]);
      expect([Math.round(back.width), back.height]).toEqual([89, 36]);
      expect(Math.round(back.x + back.width)).toBe(1440 - 31);
      expect(Math.round(filter.y - (lead.y + lead.height))).toBe(16);
      expect(Math.round(card.y - (filter.y + filter.height))).toBe(16);
      // An answer that sent the task on is green, one that sent it back orange.
      const tones = await page.evaluate<string[]>(
        "[...document.querySelectorAll('.ofs-answers-given')].map((pill) => pill.getAttribute('data-sent') + ' ' + getComputedStyle(pill).backgroundColor)",
      );
      expect([...new Set(tones)].toSorted()).toEqual([
        "back rgb(255, 241, 230)",
        "null rgb(242, 240, 241)",
        "on rgb(233, 247, 238)",
      ]);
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

  it("twenty more are brought by the button, and then the four that are left", async () => {
    await on(ANSWERED, async (page) => {
      const rows = page.locator(".ofs-answers-row");
      await rows.first().waitFor();
      expect(await rows.count()).toBe(20);
      await page.getByRole("button", { name: "Show 20 more" }).click();
      await expect.poll(() => rows.count()).toBe(40);
      await page.getByRole("button", { name: "Show 4 more" }).click();
      await expect.poll(() => rows.count()).toBe(44);
      await page.getByText("Showing 44 of 44 answered gates").waitFor();
      expect(
        await page.getByRole("button", { name: /^Show \d+ more/ }).count(),
      ).toBe(0);
      const ids = await rows
        .locator(".ofs-answers-name")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
      expect(new Set(ids).size).toBe(44);
    });
  });
});

describe("the gates that wait", () => {
  it("are cards of the design's sizes in a window 1440 wide, each with one link and a button beside it", async () => {
    await on("/workbench/shell?state=inbox/waiting", async (page) => {
      await page.setViewportSize({ width: 1440, height: 1220 });
      await page.locator(".ofs-waits-card").first().waitFor();
      await settled(page);
      const [first, second] = await boxesOf(page, ".ofs-waits-card");
      const [filter] = await boxesOf(page, ".ofs-filter-button");
      const [go] = await boxesOf(page, ".ofs-waits-go");
      const [answer] = await boxesOf(page, ".ofs-waits-row > .kit-button");
      const [mark] = await boxesOf(page, ".ofs-waits-mark");
      if (!first || !second || !filter || !go || !mark || !answer)
        throw new Error("a card is not drawn");
      // The first has a ticket under its title.
      expect(Math.round(first.height)).toBe(75 + 16);
      expect(Math.round(first.x + first.width)).toBe(1440 - 31);
      expect(Math.round(first.y - (filter.y + filter.height))).toBe(16);
      expect(Math.round(second.y - (first.y + first.height))).toBe(8);
      expect([mark.width, mark.height]).toEqual([14, 14]);
      expect(go.height).toBe(32);
      // The button that shows the form is where the design has the link's: 17 from the card's
      // edge; the link's own is 8 before it.
      expect(answer.height).toBe(32);
      expect(
        Math.round(first.x + first.width - (answer.x + answer.width)),
      ).toBe(17);
      expect(Math.round(answer.x - (go.x + go.width))).toBe(8);
    });
  });

  it("each leads to its task, and no form is shown until one is asked for", async () => {
    await on("/workbench/shell?state=inbox/waiting", async (page) => {
      const list = page.getByRole("list", { name: "What waits on you" });
      await list.waitFor();
      const addresses = await list
        .locator(".ofs-waits-one")
        .evaluateAll((links) => links.map((a) => a.getAttribute("href")));
      expect(addresses).toHaveLength(2);
      for (const address of addresses)
        expect(address).toMatch(/^\/[^/]+\/tasks\/t-[^/]+$/);
      expect(await page.locator("main form, main textarea").count()).toBe(0);
    });
  });

  it("the form of a gate opens inside its card, as wide as the card, and the card keeps its line", async () => {
    await on("/workbench/shell?state=inbox/answer", async (page) => {
      await page.setViewportSize({ width: 1440, height: 1220 });
      await page.locator(".ofs-waits-form").waitFor();
      await settled(page);
      const [card] = await boxesOf(page, ".ofs-waits-card");
      const [row] = await boxesOf(page, ".ofs-waits-row");
      const [form] = await boxesOf(page, ".ofs-waits-form");
      const [choice] = await boxesOf(page, ".ofs-answer");
      if (!card || !row || !form || !choice)
        throw new Error("the form is not drawn");
      // With the ticket under the title.
      expect(Math.round(row.height)).toBe(73 + 16);
      expect(Math.round(form.y - (row.y + row.height))).toBe(0);
      expect(form.width).toBe(card.width - 2);
      // The form's parts are 16 inside it, under the line that parts it from the card's own.
      expect(Math.round(choice.x - form.x)).toBe(16);
      expect(await page.locator(".ofs-waits-form").count()).toBe(1);
      expect(
        await page
          .locator(".ofs-waits-card")
          .first()
          .getByRole("link")
          .getAttribute("href"),
      ).toMatch(/\/tasks\/t-open0$/);
    });
  });
});
