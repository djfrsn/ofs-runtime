/**
 * How the control room's frame moves, read frame by frame in a real browser: the sidebar and the
 * toast take the motion tokens, slow down towards their end, never pass it and are there within
 * their duration; under reduced motion each is one frame; and the page area stays where it is,
 * whatever arrives around it.
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { boxOf, servedShell } from "./shell-support.js";
import { colour, computed, settled, style } from "./support.js";

const { on, factory } = servedShell();

interface Frame {
  /** Milliseconds since the transition started; null in a frame in which none runs or has run. */
  at: number | null;
  value: number;
}

interface Sampled {
  frames: Frame[];
  duration: number | null;
  easing: string | null;
}

/**
 * Runs `act` (a script) and reads `value` (a script, of `e`) of the element `part` in every frame
 * from the first in which it is there, until its transition of `property` is over, or for 30 frames.
 */
const sampled = (
  page: Page,
  how: { act: string; part: string; property: string; value: string },
) =>
  page.evaluate<Sampled>(`new Promise((resolve) => {
    const result = { frames: [], duration: null, easing: null };
    let moving = null;
    const frame = () => {
      const e = document.querySelector('${how.part}');
      if (e !== null) {
        const running = e.getAnimations().find((a) => a.transitionProperty === '${how.property}');
        if (moving === null && running !== undefined) {
          moving = running;
          result.duration = running.effect.getTiming().duration;
          result.easing = running.effect.getTiming().easing;
        }
        const started = moving?.startTime ?? null;
        result.frames.push({
          at: started === null ? null : document.timeline.currentTime - started,
          value: ${how.value},
        });
        const last = result.frames.at(-1).at;
        if (last !== null && last > result.duration + 50) return resolve(result);
        if (moving === null && result.frames.length > 30) return resolve(result);
      }
      requestAnimationFrame(frame);
    };
    ${how.act};
    requestAnimationFrame(frame);
  })`);

/** Goes one way from `from` to `to`, fast first, is there within its duration, and never past it. */
async function expectSettles(
  page: Page,
  { frames, duration, easing }: Sampled,
  [from, to]: [from: number, to: number],
): Promise<void> {
  expect(duration).toBe(180);
  expect(easing).toBe(
    await computed(page, "transition-timing-function", "ease"),
  );
  const way = Math.sign(to - from);
  const done = frames.map(({ value }) => (value - from) * way);
  const whole = Math.abs(to - from);
  for (const [at, part] of done.entries()) {
    expect(part).toBeGreaterThanOrEqual(at === 0 ? 0 : (done[at - 1] ?? 0));
    expect(part).toBeLessThanOrEqual(whole);
  }
  const moving = frames.filter(({ at }) => at !== null && at > 0 && at < 180);
  expect(moving.length).toBeGreaterThan(2);
  for (const { at, value } of frames) {
    if (at === null) continue;
    if (at >= 180) expect(value).toBe(to);
    // Slowing down: at any time more of the way is done than of the time.
    else if (at > 0)
      expect((value - from) * way).toBeGreaterThan((whole * at) / 180);
  }
}

const COLLAPSE = {
  act: "[...document.querySelectorAll('.shell-sidebar button')].find((b) => /the sidebar/.test(b.getAttribute('aria-label') ?? b.textContent)).click()",
  part: ".shell-sidebar",
  property: "width",
  value: "e.getBoundingClientRect().width",
};

const GATE = {
  act: "[...document.querySelectorAll('.seeded-bar button')][0].click()",
  part: ".kit-toast",
};
const FADE = {
  ...GATE,
  property: "opacity",
  value: "Number(getComputedStyle(e).opacity)",
};
const RISE = {
  ...GATE,
  property: "translate",
  value:
    "Number.parseFloat((getComputedStyle(e).translate + ' 0').split(' ')[1]) || 0",
};

/**
 * The made-up frame has no answer for what the page inside it asks, and the page asks a second
 * time a second later: here the frame is what is read, and that read is not waited for.
 */
const FRAME_ALONE = { reading: true } as const;

const SEEDED = "/workbench/shell?state=live";

/** The frame has everything the server says, and nothing moves. */
async function arrived(page: Page): Promise<void> {
  await page.locator(".shell-tile-dot").first().waitFor();
  await settled(page, FRAME_ALONE);
}

describe("the sidebar", () => {
  it("collapses and expands: one way, slowing down, within its duration", async () => {
    await on(SEEDED, async (page) => {
      await arrived(page);
      await expectSettles(page, await sampled(page, COLLAPSE), [272, 56]);
      await settled(page, FRAME_ALONE);
      await expectSettles(page, await sampled(page, COLLAPSE), [56, 272]);
    });
  });

  it("is a rail in one frame under reduced motion", async () => {
    await on(
      SEEDED,
      async (page) => {
        await arrived(page);
        const { frames, duration } = await sampled(page, COLLAPSE);
        expect(duration).toBeNull();
        expect(new Set(frames.map(({ value }) => value))).toEqual(
          new Set([56]),
        );
      },
      { reducedMotion: "reduce" },
    );
  });

  it("as a rail has a tooltip with the words of every row, and no words beside the icons", async () => {
    await on("/workbench/shell?state=rail", async (page) => {
      await arrived(page);
      const icons = await page
        .locator(".shell-sidebar .kit-nav-row")
        .evaluateAll((rows) =>
          rows.map((row) => ({
            label: row.textContent ?? "",
            width: row.getBoundingClientRect().width,
            // Its words are for who does not see: they take no room in the row.
            shown: row.querySelector(".kit-nav-label") !== null,
          })),
        );
      expect(icons.map(({ label }) => label)).toEqual([
        "Expand the sidebar",
        "Dashboard",
        // The number on its icon, and the words for who does not see it.
        "storefront2, 2 waiting on you",
        "docs-site",
        "release-train",
        "billing",
        "support-desk",
        "scratch",
      ]);
      expect(icons.filter(({ shown, width }) => shown || width !== 36)).toEqual(
        [],
      );
      const command = await page.evaluate<string>(
        "/Mac/.test(navigator.userAgent) ? '⌘' : 'Ctrl+'",
      );
      // After the words, the keys that lead there.
      const said = [
        "Expand the sidebar",
        `Dashboard (${command}D)`,
        `storefront, 2 waiting on you (${command}1)`,
        `docs-site, Can't run here (${command}2)`,
        `release-train, 2 errors (${command}3)`,
        `billing, 1 error (${command}4)`,
        `support-desk, Can't be shown (${command}5)`,
        `scratch (${command}6)`,
      ];
      // Past the link that skips to the page.
      await page.keyboard.press("Tab");
      for (const words of said) {
        await page.keyboard.press("Tab");
        await expect
          .poll(() => page.locator(".kit-tooltip").allInnerTexts())
          .toEqual([words]);
      }
    });
  });

  it("as a rail has the number of tasks that wait on the upper right of a factory's icon, in the attention colour, and moves no icon", async () => {
    await on("/workbench/shell?state=rail", async (page) => {
      await arrived(page);
      const marks = page.locator(".kit-nav-mark");
      expect(await marks.count()).toBe(1);
      const waiting = page.getByRole("link", { name: /^storefront/ });
      const mark = await waiting.locator(".kit-nav-mark").boundingBox();
      const row = await waiting.boundingBox();
      const icon = await waiting.locator(".shell-tile").boundingBox();
      const plain = await page
        .getByRole("link", { name: /^docs-site/ })
        .locator(".shell-tile")
        .boundingBox();
      if (mark === null || icon === null || row === null)
        throw new Error("not drawn");
      expect(await marks.innerText()).toBe("2");
      expect([mark.width, mark.height]).toEqual([16, 16]);
      // A little over the corner of the row.
      expect([mark.x + 16, mark.y]).toEqual([row.x + row.width + 3, row.y - 3]);
      expect(icon.x).toBe(plain?.x);
      expect(await style(marks.first(), "background-color")).toBe(
        await colour(page, "status-warn"),
      );
      expect(await style(marks.first(), "color")).toBe(
        await colour(page, "status-warn-on"),
      );
      await page.getByRole("button", { name: "Expand the sidebar" }).click();
      expect(await marks.count()).toBe(0);
    });
  });

  it("a row answers the press in the frame of it", async () => {
    await on(SEEDED, async (page) => {
      await arrived(page);
      const row = page
        .getByRole("navigation", { name: "storefront" })
        .getByRole("link", { name: "Blueprint" });
      await row.hover();
      await settled(page, FRAME_ALONE);
      await page.mouse.down();
      expect(await style(row, "background-color")).toBe(
        await colour(page, "surface-active"),
      );
      await page.mouse.up();
    });
  });
});

describe("the rows of the sidebar", () => {
  it("a click on a page of a second factory moves and resizes nothing: only the fill of the row the reader is at changes", async () => {
    // The count that arrives is of proposals, which an experimental page has.
    await on("/workbench/shell?state=experimental", async (page) => {
      await arrived(page);
      await page.locator(".shell-head", { hasText: "docs-site" }).click();
      const pages = page.getByRole("navigation", { name: "docs-site" });
      await pages.locator(".shell-count").waitFor({ state: "detached" });
      await settled(page, FRAME_ALONE);
      /** Every row and button of the sidebar: where it is, how large, and in what type. */
      const rows = () =>
        page.evaluate<string[]>(
          `[...document.querySelectorAll('.shell-sidebar :is(a, button, .shell-branch, h2, p)')].map((one) => { const { x, y, width, height } = one.getBoundingClientRect(); return [x, y, width, height, getComputedStyle(one).font].join(' '); })`,
        );
      const before = await rows();
      expect(before.length).toBeGreaterThan(20);
      const row = pages.getByRole("link", { name: "Metrics" });
      await row.click();
      await page.locator(".shell-where", { hasText: "docs-site" }).waitFor();
      // The count of its proposals arrives with it, at the end of a row that keeps its box.
      await pages.locator(".shell-count").waitFor();
      await page.mouse.move(800, 500);
      await settled(page, FRAME_ALONE);
      expect(await row.getAttribute("aria-current")).toBe("page");
      expect(await rows()).toEqual(before);
      expect(await style(row, "background-color")).toBe(
        await colour(page, "surface-active"),
      );
    });
  });

  it("the pointer says what can be pressed: a hand on a head, a row, a button and a recent task, and none on what is not built", async () => {
    await on(SEEDED, async (page) => {
      await arrived(page);
      const cursor = (part: string) =>
        style(page.locator(part).first(), "cursor");
      expect({
        head: await cursor(".shell-head"),
        dashboard: await cursor(".shell-side-top a"),
        page: await cursor(".shell-pages a"),
        collapse: await cursor("[aria-label='Collapse the sidebar']"),
        recent: await cursor(".shell-recent"),
        runner: await cursor(".shell-runner"),
        // Every page of a factory is built: the search is what is still drawn off.
        search: await cursor("[aria-label='Search']"),
      }).toEqual({
        head: "pointer",
        dashboard: "pointer",
        page: "pointer",
        collapse: "pointer",
        recent: "pointer",
        runner: "pointer",
        search: "default",
      });
      await page.getByRole("button", { name: "Collapse the sidebar" }).click();
      expect(await cursor(".shell-rail a")).toBe("pointer");
      expect(await cursor(".shell-sidebar button")).toBe("pointer");
    });
  });
});

describe("the toast of a gate", () => {
  it("fades in and rises: one way, slowing down, within its duration", async () => {
    await on(SEEDED, async (page) => {
      await arrived(page);
      await expectSettles(page, await sampled(page, FADE), [0, 1]);
    });
    await on(SEEDED, async (page) => {
      await arrived(page);
      const rise = await sampled(page, RISE);
      await expectSettles(page, rise, [8, 0]);
    });
  });

  it("is there in one frame under reduced motion", async () => {
    await on(
      SEEDED,
      async (page) => {
        await arrived(page);
        const { frames, duration } = await sampled(page, FADE);
        expect(duration).toBeNull();
        expect(new Set(frames.map(({ value }) => value))).toEqual(new Set([1]));
      },
      { reducedMotion: "reduce" },
    );
  });
});

/** Keeps every place the page area has in any frame from now on. */
const WATCH = `(() => {
  window.__places = new Set();
  const look = () => {
    const main = document.querySelector('main')?.getBoundingClientRect();
    if (main !== undefined) window.__places.add(JSON.stringify(main));
    requestAnimationFrame(look);
  };
  look();
})()`;

const places = (page: Page) => page.evaluate<number>("window.__places.size");

describe("the page area stays where it is", () => {
  it("when the counts, the runner and the stream arrive after the first draw, and the frame's own reads come after the overview", async () => {
    const asked: string[] = [];
    let answer: (() => void) | undefined;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    await on(
      `/${factory("storefront")}/inbox`,
      async (page) => {
        await page.locator(".shell-runner").waitFor();
        // The overview is held until the frame was measured.
        await settled(page, { reading: true });
        expect(await page.locator(".shell-head").count()).toBe(0);
        // The frame is drawn, and nothing but the overview has been asked for it.
        expect(asked).toEqual([]);
        const before = await boxOf(page, "main");
        answer?.();
        await page.locator(".shell-version").waitFor();
        expect(asked).toContain("/api/frame");
        expect(asked).toContain("/api/frame/factories");
        await page
          .locator(".shell-pages .shell-work[data-kind=waiting]")
          .waitFor();
        await page.locator(".shell-tile-dot").first().waitFor();
        expect(await boxOf(page, "main")).toEqual(before);
        expect(await places(page)).toBe(1);
      },
      {
        before: async (page) => {
          await page.addInitScript(WATCH);
          page.on("request", (request) => {
            const { pathname } = new URL(request.url());
            if (pathname.startsWith("/api/frame")) asked.push(pathname);
          });
          await page.route("**/api/overview", async (route) => {
            await held;
            await route.continue();
          });
        },
      },
    );
  });

  it("when a gate opens and when the stream breaks and returns, which the top bar says beside a runner that stays", async () => {
    await on(SEEDED, async (page) => {
      await arrived(page);
      await page.evaluate(WATCH);
      const runner = await boxOf(page, ".shell-runner");
      const version = await boxOf(page, ".shell-version");
      const says = (words: RegExp) =>
        expect
          .poll(() => page.locator(".shell-live").innerText())
          .toMatch(words);
      await says(/^$/);
      await page.getByRole("button", { name: "Three gates open" }).click();
      await page.locator(".kit-toast").waitFor();
      await page.getByRole("button", { name: "The stream breaks" }).click();
      await says(/Paused since 10:42 · retrying/);
      expect(await boxOf(page, ".shell-runner")).toEqual(runner);
      expect(await boxOf(page, ".shell-version")).toEqual(version);
      await page.getByRole("button", { name: "The stream returns" }).click();
      await says(/^$/);
      expect(await boxOf(page, ".shell-runner")).toEqual(runner);
      expect(await places(page)).toBe(1);
    });
  });
});
