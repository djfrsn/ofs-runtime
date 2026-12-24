/**
 * What the runtime makes of a task, among its artifacts, in a real browser: each state over the
 * made-up server (`/workbench/shell?state=task/<id>`), in light, in dark and on a narrow window,
 * where axe finds nothing and nothing is wider than it is seen; the design's sizes of a picture's
 * place and the colours of the two tiles; a picture that is switched off; and, over the fixture
 * home, that the page of a task's reviews and its evidence sheet each stand in a frame with an
 * empty `sandbox`, from an address the server answers under the sheet's policy.
 * Every test ends by checking that the policy was not violated and that every request was a GET
 * (`shell-support.ts`).
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { SHOTS } from "../helpers.js";
import { taskId } from "./fixture.js";
import { servedShell } from "./shell-support.js";
import { settled, style } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served } = servedShell();

const TaskOf = z.object({
  task: z.object({ factory: z.object({ id: z.string() }) }),
});

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  [
    "made",
    /approved, 2 notes[\s\S]*4 proofs passed · 3 screenshots[\s\S]*Phone[\s\S]*Tablet[\s\S]*Desktop[\s\S]*Not built yet: a picture by itself/,
  ],
  ["made-rounds", /HTML · from review · approved, 3 findings · 2 rounds/],
  ["made-off", /This task has no evidence sheet[\s\S]*Screenshots\s*2/],
  ["made-none", /This task has no review\./],
];

const opened = async (page: Page, words: RegExp, width = 1332) => {
  await page.setViewportSize({ width, height: 2600 });
  await expect
    .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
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

/** How far the page, the list and each picture's place are wider than they are seen. */
const wider = (page: Page) =>
  page.evaluate<number[]>(
    "[document.documentElement, ...document.querySelectorAll('main, .ofs-documents, .ofs-artifacts, .ofs-artifact, .ofs-artifact-shots, .ofs-artifact-shot')].map((e) => e.scrollWidth - e.clientWidth).filter((width) => width > 0)",
  );

describe("every state of what the runtime made of a task", () => {
  for (const [look, colorScheme, width] of [
    ["light", "light", 1332],
    ["dark", "dark", 1332],
    ["narrow", "light", 390],
  ] as const)
    it.each(STATES)(
      `%s (${look}): it says so, axe finds nothing, and nothing is wider than it is seen`,
      async (state, words) => {
        await on(
          `/workbench/shell?state=task/${state}`,
          async (page) => {
            await opened(page, words, width);
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `next-task-${state}-${look}.png`),
            });
            expect(await axeFinds(page)).toEqual([]);
            expect(await wider(page)).toEqual([]);
          },
          { colorScheme },
        );
      },
    );
});

describe("the two pages and the pictures in the list", () => {
  it("the design's sizes and colours: the two tiles, a picture's place and the line under it", async () => {
    await on("/workbench/shell?state=task/made", async (page) => {
      await opened(page, /3 screenshots/);
      const tile = (look: string) =>
        page.locator(`.ofs-artifact-tile[data-look="${look}"]`);
      expect(await style(tile("review"), "background-color")).toBe(
        "rgb(253, 240, 228)",
      );
      expect(await style(tile("review"), "color")).toBe("rgb(180, 83, 9)");
      expect(await style(tile("sheet"), "background-color")).toBe(
        "rgb(233, 247, 238)",
      );
      expect(await style(tile("sheet"), "color")).toBe("rgb(21, 128, 61)");
      const places = page.locator(".ofs-artifact-shot-frame");
      expect(await places.count()).toBe(3);
      const sizes = await places.evaluateAll((all) =>
        all.map((one) => {
          const { width, height } = one.getBoundingClientRect();
          return [width, height];
        }),
      );
      expect(sizes).toEqual(Array.from({ length: 3 }, () => [72, 48]));
      expect(await style(places.first(), "border-radius")).toBe("6px");
      const shot = page.locator(".ofs-artifact-shot").first();
      expect(await style(shot, "font-size")).toBe("11px");
      // Side by side in one row, 8px apart.
      const lefts = await page
        .locator(".ofs-artifact-shot")
        .evaluateAll((all) => all.map((one) => one.getBoundingClientRect().x));
      expect(lefts.slice(1).map((x, at) => x - (lefts[at] ?? 0))).toEqual([
        80, 80,
      ]);
    });
  });

  it("a picture of a task without a sheet takes the focus, says that it is not built, and opens nothing", async () => {
    await on("/workbench/shell?state=task/made-off", async (page) => {
      await opened(page, /Screenshots\s*2/);
      const off = page.getByRole("button", { name: /^Desktop\s*: AC2\// });
      expect(await off.getAttribute("aria-disabled")).toBe("true");
      await off.focus();
      await expect
        .poll(() => page.getByRole("tooltip").innerText(), { timeout: 5000 })
        .toBe("Not built yet");
      const before = page.url();
      await page.keyboard.press("Enter");
      await settled(page);
      expect(page.url()).toBe(before);
      expect(await page.locator("iframe").count()).toBe(0);
    });
  });
});

describe("over the fixture home", () => {
  it("the reviews and the evidence sheet open from the list, each in a frame with an empty sandbox, under the sheet's policy", async () => {
    const s = served();
    const id = taskId(s, "proof");
    // The task's own factory, as the server names it.
    const answer = await fetch(`${s.base}/api/task/${id}`);
    const { task } = TaskOf.parse(await answer.json());
    await on(`/${task.factory.id}/tasks/${id}`, async (page, w) => {
      await page.setViewportSize({ width: 1332, height: 1600 });
      await page.getByRole("tab", { name: "Artifacts" }).click();
      const entry = (view: string) =>
        page.locator(`a.ofs-artifact[href$='view=${view}']`);
      const frame = page.locator("iframe.ofs-documents-frame");
      const inside = page.frameLocator("iframe.ofs-documents-frame");
      for (const [view, title] of [
        ["review", `Reviews of task ${id}`],
        ["sheet", `Evidence for task ${id}`],
      ] as const) {
        const answered = page.waitForResponse((one) =>
          one.url().endsWith(`/api/task/${id}/${view}`),
        );
        await entry(view).click();
        await frame.waitFor();
        // Empty, and not absent: no script, no origin of the page, no form, no way out.
        expect(await frame.getAttribute("sandbox")).toBe("");
        expect(await frame.getAttribute("src")).toBe(`/api/task/${id}/${view}`);
        const policy =
          (await answered).headers()["content-security-policy"] ?? "";
        expect(policy).toContain("default-src 'none'");
        expect(policy).toContain("script-src 'none'");
        expect(policy).toContain("frame-ancestors 'self'");
        // The page is drawn, in a frame whose origin is not the control room's.
        await expect
          .poll(() => inside.locator("h1").innerText(), { timeout: 10_000 })
          .toBe(title);
        const origin = await page.evaluate<string>(
          "(() => { try { return String(document.querySelector('iframe.ofs-documents-frame').contentWindow.location.href); } catch { return 'refused'; } })()",
        );
        expect(origin).toBe("refused");
        await expect
          .poll(() => entry(view).getAttribute("aria-current"))
          .toBe("true");
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-task-made-${view}-fixture.png`),
        });
      }
      expect(await entry("review").getAttribute("aria-current")).toBeNull();
      expect(w.consoleErrors).toEqual([]);
      await page.getByRole("button", { name: "Back to task" }).click();
      await page.getByRole("tab", { name: "Timeline" }).waitFor();
      expect(await frame.count()).toBe(0);
    });
  });
});
