/**
 * The commits of a task and the files it changed, in a real browser: each state over the made-up
 * server (`/workbench/shell?state=task/<id>`), in light, in dark and on a narrow window, where axe
 * finds nothing and nothing is wider than it is seen; the same with the files and the
 * commits open; what the pointer does; and all of it from the keyboard.
 * Every test ends by checking that the policy was not violated and that every request was a GET
 * (`shell-support.ts`).
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { pointsOf } from "./arrow-support.js";
import { inEachLook, inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

const CARD = ".ofs-commits";
const MENU = ".ofs-commit-menu";

/** The files of the state with one of each kind that are opened: all of them. */
const KINDS = [
  "src/search/index.ts",
  "src/search/swap.ts",
  "src/search/weekly.ts",
  "docs/search.png",
  "src/search/words.ts",
  "src/search/night.ts",
  "data/names.json",
  "docs/search.md",
];

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, where: string, words: RegExp][] = [
  [
    "changes-commits",
    MENU,
    /Local[\s\S]*4a1c07b · Implement · 33m ago[\s\S]*3 commits/,
  ],
  ["changes-files-more", CARD, /1,320 files[\s\S]*and 1314 more/],
  ["changes-files-log", CARD, /53\+ files[\s\S]*counted when it is opened/],
  ["changes-none", MENU, /This task has no commit\./],
];

/** The card of the files comes as one closed line, and is opened here; the list of commits is open. */
const opened = async (
  page: Page,
  where: string,
  words: RegExp,
  width = 1332,
) => {
  await page.setViewportSize({ width, height: 2600 });
  await page.locator(where).waitFor();
  await page
    .getByText(/^Reading (?:the task|what)/)
    .waitFor({ state: "detached" });
  const line = page.locator(
    ".ofs-commits > .ofs-line-fold > .ofs-line-fold-line button",
  );
  if ((await line.count()) > 0) {
    expect(await line.getAttribute("aria-expanded")).toBe("false");
    // By its key and not by a press: what is focused after it is in sight, and says its words.
    await line.press("Enter");
  }
  await expect
    .poll(() => page.locator(where).innerText(), { timeout: 10_000 })
    .toMatch(words);
  await page.evaluate("document.fonts.ready.then(() => true)");
  await settled(page);
};

async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

/** How far each part of the card, the list beside it and the page are wider than they are seen. */
const wider = (page: Page) =>
  page.evaluate<number[]>(
    "[document.documentElement, ...document.querySelectorAll('main, .ofs-documents, .ofs-commits, .ofs-commits-row, .ofs-file-said, .ofs-file-load, .ofs-artifacts, .ofs-artifact-way, .ofs-commit-menu, .ofs-commit, .ofs-commit-details')].map((e) => e.scrollWidth - e.clientWidth).filter((width) => width > 0)",
  );

type Box = Record<"x" | "y" | "width" | "height", number>;

const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

/** Opens the row of a file and waits for what is under it. */
async function openFile(page: Page, path: string) {
  await page
    .getByRole("button", { name: `Show the lines of ${path}`, exact: true })
    .click();
  await page.locator(".ofs-commits-under").last().waitFor();
}

const menu = (page: Page) => page.getByRole("dialog", { name: "Commits" });
const button = (page: Page) => page.locator(".ofs-commit-chip");

const shoot = (page: Page, name: string) => {
  mkdirSync(SHOTS, { recursive: true });
  return page.screenshot({ path: join(SHOTS, `next-task-${name}.png`) });
};

describe("every state of what a task changed", () => {
  it.each(STATES)(
    "%s, in light, in dark and narrow: it says so, axe finds nothing, and nothing is wider than it is seen",
    async (state, where, words) => {
      await on(`/workbench/shell?state=task/${state}`, async (page) => {
        await opened(page, where, words);
        await inEachLook(page, async (look) => {
          // The page is drawn anew for a narrow window, with its card closed.
          if (look === "narrow") await opened(page, where, words, 390);
          await shoot(page, `${state}-${look}`);
          expect(await axeFinds(page)).toEqual([]);
          expect(await wider(page)).toEqual([]);
        });
      });
    },
  );

  it.each([1332, 390])(
    "%i wide, with every kind of file open and then the commits over them, in light and in dark",
    async (width) => {
      await on(
        "/workbench/shell?state=task/changes-files-kinds",
        async (page) => {
          await opened(page, CARD, /8 files/, width);
          for (const path of KINDS) await openFile(page, path);
          await page.locator('[data-token="comment"]').first().waitFor();
          await page
            .getByText("Reading the change")
            .waitFor({ state: "detached" });
          await page.mouse.move(0, 0);
          await inEachScheme(page, async (look) => {
            await settled(page);
            await shoot(page, `changes-open-${width}-${look}`);
            expect(await axeFinds(page)).toEqual([]);
            expect(await wider(page)).toEqual([]);
          });

          await button(page).click();
          await menu(page)
            .getByRole("button", { name: /^Keep the old/ })
            .click();
          await page.getByRole("button", { name: "See its files" }).click();
          await inEachScheme(page, async (look) => {
            await settled(page);
            await shoot(page, `changes-commits-open-${width}-${look}`);
            expect(await axeFinds(page)).toEqual([]);
            expect(await wider(page)).toEqual([]);
            const [box] = await boxesOf(page, ".ofs-commit-menu");
            expect(box?.x).toBeGreaterThanOrEqual(0);
            expect((box?.x ?? 0) + (box?.width ?? 0)).toBeLessThanOrEqual(
              width,
            );
          });
        },
      );
    },
  );
});

describe("the card of the files a task changed", () => {
  it("a click on the row beside the name opens it, its arrow turns down, and the lines scroll in their own box", async () => {
    await on(
      "/workbench/shell?state=task/changes-files-kinds",
      async (page) => {
        await opened(page, CARD, /8 files/, 390);
        const row = page.locator(".ofs-commits-row").first();
        const { width = 0, height = 0 } = (await row.boundingBox()) ?? {};
        const arrow = row.locator(".ofs-commits-turn > svg");
        expect(await pointsOf(arrow)).toBe("right");
        await row.click({ position: { x: width - 4, y: height / 2 } });
        const lines = page.getByRole("table");
        await lines.waitFor();
        await settled(page);
        expect(await pointsOf(arrow)).toBe("down");
        expect(
          await lines.evaluate((box) => box.scrollWidth > box.clientWidth),
        ).toBe(true);
        expect(
          await page.evaluate(
            "document.documentElement.scrollWidth <= document.documentElement.clientWidth",
          ),
        ).toBe(true);
      },
    );
  });
});

describe("only a keyboard", () => {
  it("opens a file, loads more, closes it from its end, opens Commits and leaves it with Escape", async () => {
    await on(
      "/workbench/shell?state=task/changes-files-kinds",
      async (page) => {
        await opened(page, CARD, /8 files/);
        const focused = () =>
          page.evaluate<string>("document.activeElement.textContent");
        const turn = page.getByRole("button", {
          name: "Show the lines of src/search/swap.ts",
          exact: true,
        });
        await turn.focus();
        await page.keyboard.press("Enter");
        const rows = page.getByRole("table").getByRole("row");
        await expect.poll(() => rows.count()).toBe(8);
        // The name, the lines, which scroll, and the button under them.
        for (const _ of ["name", "lines", "more"])
          await page.keyboard.press("Tab");
        expect(await focused()).toContain("Load 8 more");
        await page.keyboard.press("Enter");
        await expect.poll(() => rows.count()).toBe(50);
        expect(await focused()).toContain("Load 3 more");
        await page.keyboard.press("Enter");
        await expect.poll(() => rows.count()).toBe(53);
        await expect
          .poll(focused)
          .toBe("Close the lines of src/search/swap.ts");
        await page.keyboard.press("Enter");
        expect(await turn.getAttribute("aria-expanded")).toBe("false");
        expect(await turn.evaluate((part) => part.matches(":focus"))).toBe(
          true,
        );

        await button(page).focus();
        await page.keyboard.press("Enter");
        await menu(page).waitFor();
        await expect.poll(focused).toContain("Keep the old index");
        await page.keyboard.press("Enter");
        await page.getByText("Made in").waitFor();
        await page.keyboard.press("Escape");
        await menu(page).waitFor({ state: "detached" });
        expect(
          await button(page).evaluate((part) => part.matches(":focus")),
        ).toBe(true);
        // The task and its files stayed where they were.
        expect(await page.locator(CARD).innerText()).toContain("8 files");
      },
    );
  });
});

describe("the drop-down of a task's commits", () => {
  it("closes on a click outside, and the card under it stays", async () => {
    await on("/workbench/shell?state=task/changes-files", async (page) => {
      await opened(page, CARD, /5 files/);
      await button(page).click();
      await settled(page);
      await page.mouse.click(500, 600);
      await menu(page).waitFor({ state: "detached" });
      expect(await page.locator(CARD).innerText()).toContain("5 files");
    });
  });
});
