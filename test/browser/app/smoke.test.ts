/**
 * The new page in a real browser: every view renders under every built-in theme and under a
 * person's own theme file, with no request leaving the origin, no console error and no policy
 * violation. The tests of each view's content are in the other files of this folder.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { TEMP_BASE, watchedPage, type Setup } from "../helpers.js";
import { expectClean, mainText, open, setupApp } from "./support.js";

const VIEWS = [
  { route: "#/", title: "Overview" },
  { route: "#/tasks", title: "Tasks" },
  { route: "#/inbox", title: "Inbox" },
  { route: "#/factory", title: "Factory map" },
  { route: "#/numbers", title: "Numbers" },
  { route: "#/measure", title: "Measure" },
  { route: "#/improve", title: "Improve" },
] as const;

/** A theme that also points at other origins: the page's policy must stop each of them. */
const THEME = `/* theme: Square teal */
@import url("https://example.com/remote.css");
:root[data-theme="custom"] {
  --ofs-radius-sm: 0;
  --ofs-radius-md: 0;
  --ofs-radius-lg: 0;
  --ofs-accent: light-dark(#0f766e, #2dd4bf);
  background-image: url("https://example.com/a.png");
}
`;

describe("the new page with its built-in themes", () => {
  let s: Setup;
  beforeAll(async () => {
    s = await setupApp();
  }, 120_000);
  afterAll(async () => {
    await s?.close();
  });

  for (const theme of ["default", "terminal", "soft"] as const) {
    it(`every view renders under the ${theme} theme, cleanly`, async () => {
      const w = await watchedPage(s);
      try {
        for (const view of VIEWS) {
          await w.page.goto(`${s.base}/?theme=${theme}${view.route}`);
          await w.page
            .getByRole("heading", { level: 1, name: view.title })
            .waitFor({ timeout: 20_000 });
          expect(await w.page.locator("html").getAttribute("data-theme")).toBe(
            theme,
          );
          // The title is there before the view's data; wait for the content under it.
          await expect
            .poll(async () => (await mainText(w)).length, { timeout: 20_000 })
            .toBeGreaterThan(80);
          expect(await mainText(w)).not.toMatch(/could not be loaded/);
        }
        await expectClean(w);
      } finally {
        await w.context.close();
      }
    });
  }
});

describe("the new page with a person's own theme", () => {
  let s: Setup;
  let dir: string;
  beforeAll(async () => {
    dir = mkdtempSync(join(TEMP_BASE, "ofs-control-room-theme-"));
    const themeFile = join(dir, "theme.css");
    writeFileSync(themeFile, THEME);
    s = await setupApp({ themeFile });
  }, 120_000);
  afterAll(async () => {
    await s?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("is the default, is named in the switcher, and loads nothing from another origin", async () => {
    const w = await watchedPage(s);
    try {
      await open(s, w, "#/", "Overview");
      expect(await w.page.locator("html").getAttribute("data-theme")).toBe(
        "custom",
      );
      await expect
        .poll(() =>
          w.page.getByRole("combobox", { name: "Theme" }).inputValue(),
        )
        .toBe("custom");
      expect(
        await w.page
          .getByRole("combobox", { name: "Theme" })
          .locator("option:checked")
          .textContent(),
      ).toBe("Square teal");
      // The browser refuses both addresses before any request is made, and says so.
      expect(w.outside).toEqual([]);
      await expect
        .poll(async () => (await w.csp()).toSorted())
        .toEqual([
          "img-src https://example.com/a.png",
          "style-src-elem https://example.com/remote.css",
        ]);
    } finally {
      await w.context.close();
    }
  });
});
