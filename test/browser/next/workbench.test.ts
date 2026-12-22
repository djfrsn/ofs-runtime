/**
 * The workbench of `ofs ui --next` (`/workbench`) in a real browser: the design's tokens as drawn,
 * in light and in dark, under the server's policy, with axe; reduced motion; and a person's theme.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectClean } from "../app/support.js";
import { setup, watchedPage, type Setup } from "../helpers.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

/** How many tokens each group draws; which ones is the page's own unit test. */
const GROUPS = [
  { region: "Colours", tokens: 69 },
  { region: "Type", tokens: 15 },
  { region: "Space", tokens: 6 },
  { region: "Radius", tokens: 5 },
  { region: "Shadow", tokens: 4 },
  { region: "Size", tokens: 7 },
  { region: "Motion", tokens: 6 },
];

let s: Setup;
beforeAll(async () => {
  s = await setup({ next: true });
}, 120_000);
afterAll(async () => {
  await s?.close();
});

interface Opened {
  colorScheme?: "light" | "dark";
  reducedMotion?: "reduce";
}

/** Opens the workbench, runs `body` on it, and checks that nothing broke the policy. */
async function onWorkbench(
  body: (page: Page) => Promise<void>,
  { colorScheme = "light", reducedMotion }: Opened = {},
): Promise<void> {
  const w = await watchedPage(s, { colorScheme });
  try {
    if (reducedMotion !== undefined)
      await w.page.emulateMedia({ reducedMotion });
    await w.page.goto(`${s.base}/workbench`);
    await w.page.getByRole("heading", { name: "Motion" }).waitFor();
    await body(w.page);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

/** Waits until the page shows `value` beside a token; it reads the value after it has drawn it. */
const expectShown = (page: Page, token: string, value: string) =>
  expect
    .poll(() =>
      page.locator(`[data-token="${token}"] > .bench-value`).textContent(),
    )
    .toBe(value);

const play = (page: Page, token: string) =>
  page.getByRole("button", { name: `Play ${token}` }).click();

/** How long each animation of the page runs, in ms; one that was played stays until the next. */
const animations = (page: Page) =>
  page.evaluate<number[]>(
    "document.getAnimations().map((a) => a.effect.getComputedTiming().duration)",
  );

/** A token as an element of the page computes it. */
const computed = (page: Page, property: string, value: string) =>
  page.evaluate<string>(
    `(() => { const e = document.body.appendChild(document.createElement('i')); e.style.setProperty('${property}', '${value}'); const v = getComputedStyle(e).getPropertyValue('${property}'); e.remove(); return v; })()`,
  );

describe("the tokens as drawn", () => {
  for (const scheme of ["light", "dark"] as const)
    it(`every group is drawn, and axe finds nothing (${scheme})`, async () => {
      await onWorkbench(
        async (page) => {
          for (const { region, tokens } of GROUPS) {
            const drawn = page
              .getByRole("region", { name: region })
              .locator("[data-token]");
            expect(await drawn.count(), region).toBe(tokens);
            const box = await drawn.last().boundingBox();
            expect(box?.height, region).toBeGreaterThan(20);
          }
          await expectShown(
            page,
            "surface-window",
            scheme === "light" ? "#fdfdfd" : "#161517",
          );
          await page.evaluate(AXE);
          const found = await page.evaluate<string[]>(
            "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
          );
          expect(found).toEqual([]);
        },
        { colorScheme: scheme },
      );
    });

  it("the sizes are to scale, and the text is the browser's 16px times the token", async () => {
    await onWorkbench(async (page) => {
      const bar = page.locator('[data-token="size-inspector"] .bench-bar');
      expect((await bar.boundingBox())?.width).toBe(439);
      expect(
        await computed(page, "font-size", "var(--ofs-text-body-size)"),
      ).toBe("14px");
    });
  });

  it("the mode chosen here wins over the system's and is kept in the browser", async () => {
    await onWorkbench(async (page) => {
      await page.getByRole("button", { name: "dark" }).click();
      await expectShown(page, "accent", "#6ea1ff");
      await page.reload();
      await expectShown(page, "accent", "#6ea1ff");
      await page.getByRole("button", { name: "system" }).click();
      await expectShown(page, "accent", "#1c68f7");
      await page.emulateMedia({ colorScheme: "dark" });
      await expectShown(page, "accent", "#6ea1ff");
    });
  });
});

describe("motion", () => {
  const DURATIONS = [
    "duration-hover",
    "duration-popup",
    "duration-panel",
    "duration-view",
  ];

  it("a click plays each duration, and the pulse goes on until the next click", async () => {
    await onWorkbench(async (page) => {
      for (const token of DURATIONS) await play(page, token);
      await play(page, "animation-pulse");
      expect((await animations(page)).toSorted((a, b) => a - b)).toEqual([
        120, 160, 180, 240, 1200,
      ]);
      await play(page, "animation-pulse");
      expect(await animations(page)).not.toContain(1200);
    });
  });

  it("under reduced motion every duration is 0 and the pulse does not run", async () => {
    await onWorkbench(
      async (page) => {
        for (const token of [...DURATIONS, "duration-pulse"])
          expect(
            await computed(page, "transition-duration", `var(--ofs-${token})`),
            token,
          ).toBe("0s");
        for (const token of DURATIONS) await play(page, token);
        await play(page, "animation-pulse");
        expect(await animations(page)).toEqual([0, 0, 0, 0]);
        expect(
          await computed(page, "animation-name", "var(--ofs-animation-pulse)"),
        ).toBe("none");
      },
      { reducedMotion: "reduce" },
    );
  });
});

describe("a person's theme", () => {
  it("gives the page its colours in both modes, and leaves the others", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ofs-next-theme-"));
    const themeFile = join(dir, "teal.css");
    writeFileSync(
      themeFile,
      ':root[data-theme="custom"] { --ofs-accent: light-dark(#0f766e, #2dd4bf); }\n',
    );
    const themed = await setup({ next: true, themeFile });
    try {
      const w = await watchedPage(themed);
      await w.page.goto(`${themed.base}/workbench`);
      await expectShown(w.page, "accent", "#0f766e");
      await expectShown(w.page, "ink-900", "#000000");
      await w.page.getByRole("button", { name: "dark" }).click();
      await expectShown(w.page, "accent", "#2dd4bf");
      await expectShown(w.page, "ink-900", "#f7f6f8");
      await expectClean(w);
    } finally {
      await themed.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
