/**
 * The Settings page in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=settings/<id>`), in light and in dark, where axe finds nothing; the
 * page over the fixture home; and the look of the page, which is the reader's own: chosen on the
 * page, shown before the page's own script runs, and kept in this browser. Every test ends by
 * checking that the policy was not violated and that every request was a GET
 * (`shell-support.ts`). Each state is also written as a picture to `test-output/ui-screenshots`.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { expectClean, setup, SHOTS, watchedPage } from "../helpers.js";
import { axeFinds, mainText } from "./measure-support.js";
import { framed, servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const { on, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["machine", /Online · pid 48213/],
  ["machine-source", /4be1f09c7d2a/],
  ["machine-refused", /fix-tests|Fix tests/],
  ["machine-delegate", /only a person changes a setting/],
  ["machine-runner-off", /Not running/],
  ["machine-branch", /Branch origin\/main/],
  ["machine-branch-unread", /cannot be read as it was last fetched/],
  ["agents", /CLAUDE_CODE_OAUTH_TOKEN; ANTHROPIC_API_KEY set and not passed/],
  ["agents-nothing", /Program not found/],
  ["gates", /release-desk-bot/],
  ["gates-experimental", /Unvalidated scorers/],
  ["gates-no-delegate", /this machine declares none/],
  ["landing", /factory\.yaml:42/],
  ["landing-own-check", /No other system checks a change/],
  ["landing-revert", /shop-task: t-/],
  ["landing-custom", /land\/on-red-main\.mjs/],
  ["landing-unwatched", /is switched off/],
  ["landing-unsaid", /This factory's file doesn't say/],
  ["landing-not-known", /away\.mjs/],
  ["landing-unread", /can't be read here/],
  ["landing-no-answer", /The server does not say/],
  ["one-tag", /How it reads on a commit/],
  ["long-text-landing", /When main turns red/],
  ["integrations", /Notifications/],
  ["integrations-plugins", /Disable on this factory/],
  ["integrations-no-plugin", /No plugin is enabled for this factory/],
  ["notices-on", /Desktop notification/],
  ["notices-denied", /Desktop notification/],
  ["notices-none", /gives this page no notifications/],
  ["app", /Follows the system/],
  ["app-experimental", /Scorers, benchmarks and self-improvement/],
  ["app-custom", /Harvest/],
  ["one-appearance", /Colour theme/],
  ["one-sessions", /claude plugin install ofs@ofs-runtime/],
  ["one-ci", /CI/],
  ["config-invalid", /The machine config cannot be read/],
  ["config-invalid-agents", /The machine config cannot be used/],
  ["long-text", /Local machine/],
  ["long-text-agents", /Agents and sign-in/],
  ["long-text-gates", /Answering in this app/],
  ["no-such-part", /The settings have no such part/],
  ["cannot-be-read", /answer about this machine cannot be read/],
  ["loading", /Loading the settings/],
  ["unavailable", /server does not answer/],
];

/** What a person can press in the page that is not off, and the cursor over each that is no hand. */
const NOT_A_HAND = `[...document.querySelectorAll('main a[href], main button:not(:disabled):not([aria-disabled="true"]), main [role="tab"]:not([aria-disabled="true"]), main label.ofs-theme:not([data-off])')]
  .filter((e) => getComputedStyle(e).cursor !== 'pointer')
  .map((e) => e.tagName + ' ' + e.textContent.trim().slice(0, 40))`;

/** A folder of a machine, in any spelling of one. */
const A_FOLDER = /~\/|[A-Za-z]:\\|\/(?:Users|home|private|var|tmp|root)\//;

describe("every state of the Settings page", () => {
  it.each(STATES)(
    "settings/%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (state, words) => {
      await on(`/workbench/shell?state=settings/${state}`, (page) =>
        inEachScheme(page, async (colorScheme) => {
          // High enough to see the whole page in the picture.
          await page.setViewportSize({ width: 1332, height: 2400 });
          await expect
            .poll(() => mainText(page), { timeout: 20_000 })
            .toMatch(words);
          // A state that is loading keeps its read open, by design.
          await settled(page, { reading: state.endsWith("loading") });
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: join(SHOTS, `next-settings-${state}-${colorScheme}.png`),
          });
          expect(await axeFinds(page)).toEqual([]);
          // The window and the page area are no wider than they are seen.
          const wider = await page.evaluate<number[]>(
            "[document.documentElement, document.querySelector('main')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(wider.filter((width) => width > 0)).toEqual([]);
          expect(await page.evaluate<string[]>(NOT_A_HAND)).toEqual([]);
        }),
      );
    },
  );

  it.each([
    "machine",
    "agents",
    "long-text-gates",
    "landing-custom",
    "long-text-landing",
  ])(
    "settings/%s in a narrow window: nothing is wider than the window",
    async (state) => {
      await on(`/workbench/shell?state=settings/${state}`, async (page) => {
        await page.setViewportSize({ width: 720, height: 1200 });
        await expect.poll(() => mainText(page)).toMatch(/Factory settings/);
        await settled(page);
        const wider = await page.evaluate<number[]>(
          "[document.documentElement, document.querySelector('main')].map((e) => e.scrollWidth - e.clientWidth)",
        );
        expect(wider.filter((width) => width > 0)).toEqual([]);
        expect(await axeFinds(page)).toEqual([]);
      });
    },
  );
});

describe("over the fixture home", () => {
  it("each group says what the server knows, and names no folder of the machine", async () => {
    const said: string[] = [];
    await on(`/${factory("storefront")}/settings`, async (page) => {
      for (const group of [
        "Machine",
        "Agents",
        "Gates and autonomy",
        "Landing",
        "Integrations",
        "App",
      ]) {
        await page.getByRole("tab", { name: group, exact: true }).click();
        await expect
          .poll(() => page.locator("main h2").count())
          .toBeGreaterThan(1);
        said.push(await mainText(page));
        expect(await axeFinds(page), group).toEqual([]);
      }
    });
    const all = said.join("\n");
    expect(all).toContain("The runtime's home");
    expect(all).toMatch(/implementer/);
    expect(all).toMatch(/ofs \d+\.\d+\.\d+/);
    expect(all).not.toMatch(A_FOLDER);
  });

  it("a section has its own address, and the sidebar leads to the page", async () => {
    const base = `/${factory("storefront")}`;
    await on(`${base}/dashboard`, async (page) => {
      await page
        .locator(".shell-sidebar")
        .getByRole("link", { name: "Factory settings" })
        .first()
        .click();
      await expect
        .poll(() => new URL(page.url()).pathname)
        .toBe(`${base}/settings`);
      await page.getByRole("tab", { name: "App", exact: true }).click();
      await page
        .getByRole("navigation", { name: "In App" })
        .getByRole("link", { name: "About" })
        .click();
      await expect
        .poll(() => new URL(page.url()).pathname)
        .toBe(`${base}/settings/app/about`);
      await expect
        .poll(() => page.locator("main h2").allInnerTexts())
        .toEqual(["About"]);
      await page.goBack();
      await expect
        .poll(() => page.locator("main h2").allInnerTexts())
        .toEqual(["Appearance", "Tour", "Experimental", "About"]);
    });
  });
});

/** The experimental pages the sidebar has, and every page it has. */
const EXPERIMENTAL = ["Scorers", "Self-improvement", "Benchmarks"];
const labels = (page: Page) =>
  page
    .getByRole("navigation", { name: "storefront", exact: true })
    .locator(".kit-nav-label")
    .allInnerTexts();
const shown = async (page: Page) =>
  (await labels(page)).filter((label) => EXPERIMENTAL.includes(label));

describe("the experimental features, in a browser that has never opened the page", () => {
  it("an address of one leads to the switch, which shows them at once, also after a reload, and hides them again", async () => {
    const base = `/${factory("storefront")}`;
    await on(`${base}/benchmarks`, async (page) => {
      await page.getByText("Experimental, switched off").waitFor();
      await expect.poll(() => labels(page)).toContain("Metrics");
      expect(await shown(page)).toEqual([]);
      await page.getByRole("link", { name: "Experimental settings" }).click();
      const toggle = page.getByRole("switch", {
        name: "Scorers, benchmarks and self-improvement",
      });
      await toggle.click();
      await expect.poll(() => shown(page)).toEqual(EXPERIMENTAL);
      await page.reload();
      await expect.poll(() => shown(page)).toEqual(EXPERIMENTAL);
      await toggle.click();
      await expect.poll(() => shown(page)).toEqual([]);
    });
  });
});

/** The root's mode and theme, and the colour under the page. */
const LOOK = `({
  mode: document.documentElement.getAttribute('data-mode'),
  theme: document.documentElement.getAttribute('data-theme'),
  paper: document.body === null ? null : getComputedStyle(document.body).backgroundColor,
  drawn: document.querySelector('.shell-top') !== null,
})`;

interface Look {
  mode: string | null;
  theme: string | null;
  paper: string | null;
  drawn: boolean;
}

/** A colour that is painted: not the nothing of a page whose stylesheet is not read yet. */
const PAINTED = /^rgb\(/;

/**
 * Holds the page's own script until the look of the page was read: what is so then was so
 * without it, in the first frame a reader can see. The script is asked for from the head, before
 * there is a body and before the stylesheet is read, so the look is the one read in which the
 * body had its colour, and no later one.
 */
async function beforeItsScript(page: Page): Promise<() => Look | undefined> {
  let look: Look | undefined;
  await page.route("**/assets/*.js", async (route) => {
    if (look === undefined) {
      let read: Look | undefined;
      await expect
        .poll(
          async () => {
            read = await page.evaluate<Look>(LOOK);
            return read.paper;
          },
          { message: "the stylesheet is read" },
        )
        .toMatch(PAINTED);
      look ??= read;
    }
    await route.continue();
  });
  return () => look;
}

const DARK_PAPER = /^rgb\((\d+), (\d+), (\d+)\)$/;
const isDark = (paper: string | null) => {
  const found = DARK_PAPER.exec(paper ?? "");
  return found !== null && found.slice(1).every((part) => Number(part) < 60);
};

/** The built-in themes after the default, by the names on their cards. */
const BUILT_IN = [
  "Harbor",
  "Solarized",
  "Dracula",
  "Nord",
  "Catppuccin",
  "Tokyo Night",
  "Gruvbox",
  "One",
  "GitHub",
  "Rosé Pine",
];

/**
 * A built-in theme: chosen, the page is in its colours (Nord's Snow Storm in light), its card is
 * drawn in them whatever is chosen, and a reload is painted in them from the first frame.
 */
async function nordIsChosenAndKept(page: Page): Promise<void> {
  const paper = async () => (await page.evaluate<Look>(LOOK)).paper;
  const half = () =>
    page.evaluate<string>(
      "getComputedStyle(document.querySelector('.ofs-theme-half[data-theme=\"nord\"]')).backgroundColor",
    );
  // The cards are drawn once the page has asked which themes the server has.
  await page.locator('.ofs-theme-half[data-theme="nord"]').first().waitFor();
  expect(await half()).toBe("rgb(229, 233, 240)");
  await page
    .getByRole("group", { name: "Colour theme" })
    .locator("label", { hasText: "Nord" })
    .click();
  await expect.poll(paper).toBe("rgb(236, 239, 244)");
  expect(await half()).toBe("rgb(229, 233, 240)");
  expect(await axeFinds(page)).toEqual([]);
  const again = await beforeItsScript(page);
  await page.reload();
  await framed(page);
  expect(again()).toMatchObject({
    theme: "nord",
    paper: "rgb(236, 239, 244)",
    drawn: false,
  });
}

describe("the look of the page is the reader's own", () => {
  it("a mode that is chosen is shown at once, kept, and there before the page's script on the next load", async () => {
    const looks: (() => Look | undefined)[] = [];
    const first = () => looks[0]?.();
    await on(
      `/${factory("storefront")}/settings/app/appearance`,
      async (page) => {
        // The system is light, nothing is kept: the first frame is light.
        expect(first()).toMatchObject({ mode: null, drawn: false });
        expect(isDark(first()?.paper ?? null)).toBe(false);
        const appearance = page.getByRole("region", { name: "Appearance" });
        await appearance.getByRole("button", { name: "Dark" }).click();
        await expect
          .poll(async () => (await page.evaluate<Look>(LOOK)).mode)
          .toBe("dark");
        expect(isDark((await page.evaluate<Look>(LOOK)).paper)).toBe(true);
        expect(await appearance.innerText()).toContain("Always dark.");
        expect(
          await page.evaluate<string | null>(
            "localStorage.getItem('ofs-app-mode')",
          ),
        ).toBe("dark");

        const again = await beforeItsScript(page);
        await page.reload();
        await framed(page);
        // Dark before the page's own script was even read, with the system still light.
        expect(again()).toMatchObject({ mode: "dark", drawn: false });
        expect(isDark(again()?.paper ?? null)).toBe(true);
        expect(
          await page
            .getByRole("region", { name: "Appearance" })
            .getByRole("button", { name: "Dark" })
            .getAttribute("aria-pressed"),
        ).toBe("true");
        await settled(page);
        expect(await axeFinds(page)).toEqual([]);

        // Back to the system's: nothing is forced, and the page follows it as it changes.
        await page
          .getByRole("region", { name: "Appearance" })
          .getByRole("button", { name: "System" })
          .click();
        await expect
          .poll(async () => (await page.evaluate<Look>(LOOK)).mode)
          .toBeNull();
        await page.emulateMedia({ colorScheme: "dark" });
        await expect
          .poll(async () => isDark((await page.evaluate<Look>(LOOK)).paper))
          .toBe(true);
        await expect
          .poll(() =>
            page.getByRole("region", { name: "Appearance" }).innerText(),
          )
          .toContain("Follows the system. Dark right now.");
      },
      {
        before: async (page) => {
          looks.push(await beforeItsScript(page));
        },
      },
    );
  });

  it("a theme of the person's can be left for the page's own, and that is kept", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ofs-next-settings-theme-"));
    const themeFile = join(dir, "teal.css");
    writeFileSync(
      themeFile,
      '/* theme: Teal */\n:root[data-theme="custom"] { --ofs-surface-window: light-dark(#e6fffa, #042f2e); }\n',
    );
    const themed = await setup({ themeFile });
    try {
      const w = await watchedPage(themed);
      const { page } = w;
      const changing: string[] = [];
      page.on("request", (request) => {
        if (request.method() !== "GET") changing.push(request.method());
      });
      const [one] = themed.home.factories();
      if (one === undefined) throw new Error("the fixture has no factory");
      const paper = async () => (await page.evaluate<Look>(LOOK)).paper;
      await page.goto(`${themed.base}/${one.id}/settings/app/appearance`);
      await framed(page);
      // The server starts with the person's file.
      await expect.poll(paper).toBe("rgb(230, 255, 250)");
      const cards = page.getByRole("group", { name: "Colour theme" });
      // The cards are drawn once the page has asked which themes the server has.
      await cards.locator("label", { hasText: "Teal" }).waitFor();
      const names = await page.evaluate<unknown[]>(
        `[...document.querySelectorAll('.ofs-theme')].map((card) => {
          const radio = card.querySelector('input');
          return [card.querySelector('.ofs-theme-name').textContent, radio.checked, radio.getAttribute('aria-disabled')];
        })`,
      );
      expect(names).toEqual([
        ["Default", false, null],
        ...BUILT_IN.map((name) => [name, false, null]),
        ["Teal", true, null],
      ]);
      expect(await axeFinds(page)).toEqual([]);
      // The card of the page's own theme keeps its own colours under the person's.
      const own = () =>
        page.evaluate<string>(
          "getComputedStyle(document.querySelector('.ofs-theme-half')).backgroundColor",
        );
      const ownUnderTheirs = await own();

      await cards.locator("label", { hasText: "Default" }).click();
      await expect.poll(paper).not.toBe("rgb(230, 255, 250)");
      const ownPaper = await paper();
      expect(await own()).toBe(ownUnderTheirs);
      expect(
        await page.evaluate<string | null>(
          "localStorage.getItem('ofs-app-theme')",
        ),
      ).toBe("default");

      const again = await beforeItsScript(page);
      await page.reload();
      await framed(page);
      expect(again()).toMatchObject({
        theme: "default",
        paper: ownPaper,
        drawn: false,
      });
      expect(await paper()).toBe(ownPaper);

      await nordIsChosenAndKept(page);

      await page
        .getByRole("group", { name: "Colour theme" })
        .locator("label", { hasText: "Teal" })
        .click();
      await expect.poll(paper).toBe("rgb(230, 255, 250)");
      expect(changing).toEqual([]);
      await expectClean(w);
      await w.context.close();
    } finally {
      await themed.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
