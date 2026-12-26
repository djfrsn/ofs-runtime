/**
 * The workbench of `ofs ui` (`/workbench`) in a real browser: the design's tokens as drawn,
 * in light and in dark, under the server's policy, with axe; reduced motion; and a person's theme.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectClean, setup, watchedPage, type Setup } from "../helpers.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

/** The groups of tokens the workbench draws; what is in each is the page's own unit test. */
const GROUPS = [
  "Colours",
  "Type",
  "Space",
  "Radius",
  "Shadow",
  "Size",
  "Motion",
];

let s: Setup;
beforeAll(async () => {
  s = await setup();
}, 120_000);
afterAll(async () => {
  await s?.close();
});

interface Opened {
  colorScheme?: "light" | "dark";
  reducedMotion?: "reduce";
}

/**
 * Waits until the page is drawn with the colours' values, which it reads after its first drawing:
 * on a slow runner a load takes longer than the second `expectShown` polls for.
 */
const loaded = (page: Page) =>
  page
    .locator('[data-token="accent"] > .bench-value')
    .filter({ hasText: /./ })
    .waitFor();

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
    await loaded(w.page);
    await body(w.page);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

/** What the page shows beside a token. */
const shown = (page: Page, token: string) =>
  page.locator(`[data-token="${token}"] > .bench-value`).textContent();

/** Waits until the page shows `value` beside a token; it reads the value after it has drawn it. */
const expectShown = (page: Page, token: string, value: string | null) =>
  expect.poll(() => shown(page, token)).toBe(value);

const play = (page: Page, token: string) =>
  page.getByRole("button", { name: `Play ${token}` }).click();

/** How long each animation of the page runs, in ms; one that was played stays until the next. */
const animations = (page: Page) =>
  page.evaluate<number[]>(
    "document.getAnimations().map((a) => a.effect.getComputedTiming().duration)",
  );

interface Pulse {
  name: string;
  endless: boolean;
  /** At each quarter of a beat. */
  opacity: number[];
}

/** What runs on the box of the pulse; it is stopped to read its opacity at each quarter. */
const pulseOf = (page: Page) =>
  page.evaluate<Pulse[]>(`(() => {
    const box = document.querySelector('[data-token="animation-pulse"] .bench-runner');
    return box.getAnimations().map((a) => {
      a.pause();
      const { duration, iterations } = a.effect.getComputedTiming();
      const opacity = [0, 1, 2, 3, 4].map((quarter) => {
        a.currentTime = (quarter * duration) / 4;
        return Number(Number(getComputedStyle(box).opacity).toFixed(3));
      });
      return { name: a.animationName, endless: iterations === Infinity, opacity };
    });
  })()`);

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
          for (const region of GROUPS) {
            const drawn = page
              .getByRole("region", { name: region })
              .locator("[data-token]");
            expect(await drawn.last().isVisible(), region).toBe(true);
          }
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
      expect(`${(await bar.boundingBox())?.width}px`).toBe(
        await computed(page, "width", "var(--ofs-size-inspector)"),
      );
      const rem = await page.evaluate<number>(
        "parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ofs-text-body-size'))",
      );
      expect(
        await computed(page, "font-size", "var(--ofs-text-body-size)"),
      ).toBe(`${rem * 16}px`);
    });
  });

  it("the mode chosen here wins over the system's and is kept in the browser", async () => {
    await onWorkbench(async (page) => {
      const light = await shown(page, "accent");
      await page.getByRole("button", { name: "dark" }).click();
      await expect.poll(() => shown(page, "accent")).not.toBe(light);
      const dark = await shown(page, "accent");
      await page.reload();
      await loaded(page);
      await expectShown(page, "accent", dark);
      await page.getByRole("button", { name: "system" }).click();
      await expectShown(page, "accent", light);
      await page.emulateMedia({ colorScheme: "dark" });
      await expectShown(page, "accent", dark);
    });
  });
});

describe("what the server sends the page", () => {
  it("the strict policy, with no exception", async () => {
    const reply = await fetch(s.base);
    const policy = reply.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("script-src 'self'; style-src 'self';");
    expect(policy).not.toContain("unsafe");
    expect(policy).not.toContain("nonce");
    await reply.text();
  });

  it("both fonts, which are the package's own", async () => {
    await onWorkbench(async (page) => {
      const families = await page.evaluate<string[]>(
        "document.fonts.ready.then((fonts) => [...fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll('\"', '')))",
      );
      // The first face of each of the tokens' two.
      const faces = await page.evaluate<string[]>(
        "['inter', 'jetbrains-mono'].map((face) => getComputedStyle(document.documentElement).getPropertyValue('--ofs-face-' + face).split(',')[0].trim().replaceAll('\"', ''))",
      );
      expect([...new Set(families)].toSorted()).toEqual(faces.toSorted());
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
      const durations = [];
      for (const token of [...DURATIONS, "duration-pulse"])
        durations.push(
          Number.parseFloat(
            await computed(page, "transition-duration", `var(--ofs-${token})`),
          ) * 1000,
        );
      const pulse = durations.at(-1);
      for (const token of DURATIONS) await play(page, token);
      await play(page, "animation-pulse");
      expect((await animations(page)).toSorted((a, b) => a - b)).toEqual(
        durations.toSorted((a, b) => a - b),
      );
      await play(page, "animation-pulse");
      expect(await animations(page)).not.toContain(pulse);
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
        expect(await pulseOf(page)).toEqual([]);
      },
      { reducedMotion: "reduce" },
    );
  });

  it("the pulse dims and comes back evenly, for as long as it is on", async () => {
    await onWorkbench(async (page) => {
      await play(page, "animation-pulse");
      const [pulse, ...others] = await pulseOf(page);
      expect(others).toEqual([]);
      expect(pulse).toMatchObject({ name: "ofs-pulse", endless: true });
      const [full, falling, low, rising, again] = pulse?.opacity ?? [];
      expect([again, rising]).toEqual([full, falling]);
      expect(falling).toBeLessThan(full ?? 0);
      expect(low).toBeLessThan(falling ?? 0);
    });
  });
});

describe("a person's theme", () => {
  it("gives the page its colours in both modes, and leaves the others", async () => {
    // What a colour the theme does not name is without it, in each mode.
    const ink: (string | null)[] = [];
    await onWorkbench(async (page) => {
      ink.push(await shown(page, "ink-900"));
      await page.getByRole("button", { name: "dark" }).click();
      await expect.poll(() => shown(page, "ink-900")).not.toBe(ink[0]);
      ink.push(await shown(page, "ink-900"));
    });
    const [light = null, dark = null] = ink;
    const dir = mkdtempSync(join(tmpdir(), "ofs-next-theme-"));
    const themeFile = join(dir, "teal.css");
    writeFileSync(
      themeFile,
      ':root[data-theme="custom"] { --ofs-accent: light-dark(#0f766e, #2dd4bf); }\n',
    );
    const themed = await setup({ themeFile });
    try {
      const w = await watchedPage(themed);
      await w.page.goto(`${themed.base}/workbench`);
      await loaded(w.page);
      await expectShown(w.page, "accent", "#0f766e");
      await expectShown(w.page, "ink-900", light);
      await w.page.getByRole("button", { name: "dark" }).click();
      await expectShown(w.page, "accent", "#2dd4bf");
      await expectShown(w.page, "ink-900", dark);
      await expectClean(w);
    } finally {
      await themed.close();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
