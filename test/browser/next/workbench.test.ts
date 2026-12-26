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
import { COLOUR_TOKENS } from "../../../src/app/server/colour-tokens.js";
import { expectClean, setup, watchedPage, type Setup } from "../helpers.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

/**
 * How many tokens each group draws; which ones is the page's own unit test. The colours are counted
 * from the list the server knows them by, which a test holds to the token files
 * (`app/src/styles/tokens.test.ts`): a colour that is added is expected here by itself.
 */
const GROUPS = [
  { region: "Colours", tokens: COLOUR_TOKENS.length },
  { region: "Type", tokens: 26 },
  { region: "Space", tokens: 6 },
  { region: "Radius", tokens: 6 },
  { region: "Shadow", tokens: 6 },
  { region: "Size", tokens: 8 },
  { region: "Motion", tokens: 6 },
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

interface Pulse {
  name: string;
  beat: number;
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
      return { name: a.animationName, beat: duration, endless: iterations === Infinity, opacity };
    });
  })()`);

interface Move {
  start: number;
  end: number;
  duration: number;
  /** One for each frame the browser drew, up to three after the duration has passed. */
  frames: { time: number; left: number; state: string }[];
}

/** Plays a token's move and reads where its box is in each frame. */
const framesOf = (page: Page, token: string) =>
  page.evaluate<Move>(`new Promise((resolve) => {
    const track = document.querySelector('[data-token="${token}"] .bench-track');
    const place = () => parseFloat(getComputedStyle(track.firstElementChild).left);
    const start = place();
    const frames = [];
    let late = 0;
    const read = () => {
      const [move] = track.firstElementChild.getAnimations();
      if (move && move.startTime !== null) {
        const { duration } = move.effect.getComputedTiming();
        const time = document.timeline.currentTime - move.startTime;
        frames.push({ time, left: place(), state: move.playState });
        if (time >= duration) late += 1;
        if (late === 3) return resolve({ start, end: track.clientWidth - 32, duration, frames });
      }
      requestAnimationFrame(read);
    };
    track.click();
    requestAnimationFrame(read);
  })`);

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
      expect(`${(await bar.boundingBox())?.width}px`).toBe(
        await computed(page, "width", "var(--ofs-size-inspector)"),
      );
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
      await loaded(page);
      await expectShown(page, "accent", "#6ea1ff");
      await page.getByRole("button", { name: "system" }).click();
      await expectShown(page, "accent", "#1c68f7");
      await page.emulateMedia({ colorScheme: "dark" });
      await expectShown(page, "accent", "#6ea1ff");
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
      expect([...new Set(families)].toSorted()).toEqual([
        "Inter Variable",
        "JetBrains Mono Variable",
      ]);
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
        expect(await pulseOf(page)).toEqual([]);
      },
      { reducedMotion: "reduce" },
    );
  });

  it("the pulse dims evenly to 0.4 and back, for as long as it is on", async () => {
    await onWorkbench(async (page) => {
      await play(page, "animation-pulse");
      expect(await pulseOf(page)).toEqual([
        {
          name: "ofs-pulse",
          beat: 1200,
          endless: true,
          opacity: [1, 0.7, 0.4, 0.7, 1],
        },
      ]);
    });
  });

  // The curve at the length of a pulse has many frames; a change of view is a move as it is used.
  it.each(["duration-view", "ease"])(
    "a move never passes its end and has ended within its duration (%s)",
    async (token) => {
      await onWorkbench(async (page) => {
        const { start, end, duration, frames } = await framesOf(page, token);
        expect(duration).toBe(token === "ease" ? 1200 : 240);
        expect(end).toBeGreaterThan(start);
        const places = frames.map(({ left }) => left);
        // Never past its end, and never back.
        expect(Math.max(...places)).toBeLessThanOrEqual(end);
        expect(places).toEqual(places.toSorted((a, b) => a - b));
        const late = frames.filter(({ time }) => time >= duration);
        expect(late.length).toBeGreaterThan(0);
        for (const frame of late)
          expect(frame).toMatchObject({ left: end, state: "finished" });
        if (token === "ease")
          expect(
            places.filter((left) => left > start && left < end).length,
          ).toBeGreaterThan(2);
      });
    },
  );
});

describe("a person's theme", () => {
  it("gives the page its colours in both modes, and leaves the others", async () => {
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
