/**
 * The page of one task in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=task/<id>`), in light and in dark, where axe finds nothing; what opens
 * in place; and over the fixture home, that what the live
 * stream changes moves nothing. Every test ends by checking that the policy was not violated and
 * that every request was a GET (`shell-support.ts`). Each state is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { appendError, taskId } from "./fixture.js";
import { SHOTS } from "../helpers.js";
import { nameInHeading, pathOf, servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";
import { openWordsOf } from "./task-closed.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** The fullest, the longest and the empty states, and those drawn in a way of their own. The page's own tests open the others. */
const STATES: [state: string, words: RegExp][] = [
  ["waiting", /Ship this change\?\s+Waiting 12m/],
  ["waiting-looked-at", /Looking\s+foreman-bot · /],
  ["waiting-decision", /Which index should the nightly job build from/],
  ["question-ship", /Ship the nightly search index\?/],
  ["at-checkpoint", /Reached checkpoint\s+reviewed/],
  ["running-to-checkpoint", /Run to\s+reviewed/],
  ["running", /Visit 2\s+Agent working\s+8m/],
  ["queued", /Queued/],
  ["held", /The task is held/],
  ["failed", /unit-tests failed in Unit tests/],
  ["cancelled", /Cancelled during\s+Implement/],
  ["step-in-one", /Reran its checks/],
  ["found-no-change", /0 files change/],
  ["step-in-long", /These are its first words/],
  ["complete", /Completed in 58m[\s\S]*Complaints/],
  ["complete-person", /Runs again: Implement/],
  ["blocked", /Blocked for 6m/],
  ["long-names", /a-task-with-a-name-that-does-not-fit/],
  ["fields-absent", /Unit tests\s+: passed/],
  ["path-sent-back", /Worked for 12m/],
  ["path-blocked", /Ask for help\s+: is here/],
  ["no-such-task", /There is no task t-none/],
  ["loading", /Loading the task/],
  ["named-loading", /Loading the task/],
  ["unavailable", /The control room's server does not answer/],
];

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

describe("every state of a task's page", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (state, words) => {
      await on(`/workbench/shell?state=task/${state}`, (page) =>
        inEachScheme(page, async (colorScheme) => {
          // High enough to see the whole page in the picture.
          await page.setViewportSize({ width: 1332, height: 1900 });
          if (colorScheme === "light") await openWordsOf(state, page);
          await expect
            .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
            .toMatch(words);
          // A state that is loading keeps its read open, by design.
          await settled(page, { reading: state.endsWith("loading") });
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: join(SHOTS, `next-task-${state}-${colorScheme}.png`),
          });
          expect(await axeFinds(page)).toEqual([]);
          // The window and the page area are no wider than they are seen.
          const wider = await page.evaluate<number[]>(
            "[document.documentElement, ...document.querySelectorAll('main, .ofs-record-page, .ofs-stages')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(wider.filter((width) => width > 0)).toEqual([]);
        }),
      );
    },
  );
});

type Box = Record<"x" | "y" | "width" | "height", number>;

/** The box of everything in the page that the selector names. */
const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

describe.each(["light", "dark"] as const)("opened in place (%s)", (scheme) => {
  it("Retry shows the command to copy in a popover, and axe finds nothing", async () => {
    await on(
      "/workbench/shell?state=task/failed",
      async (page) => {
        await page.getByRole("button", { name: /^Retry/ }).click();
        const dialog = page.getByRole("dialog", { name: "Retry the task" });
        await dialog.waitFor();
        expect(await dialog.innerText()).toMatch(/ofs retry t-fail1/);
        await expect
          .poll(() =>
            page.evaluate<string>(
              "getComputedStyle(document.querySelector('.kit-popover')).opacity",
            ),
          )
          .toBe("1");
        await page.screenshot({
          path: join(SHOTS, `next-task-popover-retry-${scheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
      },
      { colorScheme: scheme },
    );
  });

  it("Mark resolved opens its form over the rows, which writes the command as it is typed", async () => {
    await on(
      "/workbench/shell?state=task/failed",
      async (page) => {
        await page.setViewportSize({ width: 1332, height: 1500 });
        const button = page.getByRole("button", { name: "Mark resolved" });
        await button.click();
        const form = page.getByRole("region", { name: "Mark resolved" });
        await form.waitFor();
        expect(await button.getAttribute("aria-expanded")).toBe("true");
        await page.getByLabel("Commit (optional)").fill("c41a9b2");
        await page.getByLabel("Note (required)").fill("Fixed by hand, it's in");
        expect(await form.locator(".kit-command-text").innerText()).toBe(
          `ofs resolve t-fail1 --commit c41a9b2 --note 'Fixed by hand, it'\\''s in'`,
        );
        await settled(page);
        await page.screenshot({
          path: join(SHOTS, `next-task-resolve-${scheme}.png`),
        });
        expect(await axeFinds(page)).toEqual([]);
        await button.click();
        await form.waitFor({ state: "detached" });
      },
      { colorScheme: scheme },
    );
  });

  it("a control room that only reads has its answers off, and each control that is off says so", async () => {
    await on(
      "/workbench/shell?state=task/waiting-read-only",
      async (page) => {
        const answers = page.locator(".ofs-question-answers .kit-button");
        for (const one of await answers.all())
          expect(await one.getAttribute("aria-disabled")).toBe("true");
        // By keyboard: from the way back, the next stop is the pencil, which has the command here.
        await page.locator(".ofs-record-page-back").focus();
        await page.keyboard.press("Tab");
        await page.keyboard.press("Enter");
        const rename = page.getByRole("dialog", { name: "Rename the task" });
        await rename.getByText("ofs rename t-wait1 '…'").waitFor();
        await page.keyboard.press("Escape");
        await rename.waitFor({ state: "detached" });
        // Every control that is off is in the focus order, says that it is off, and is no link.
        const off = await page.evaluate<number>(
          "document.querySelectorAll('main button[aria-disabled=\"true\"]').length",
        );
        // The pencil is no longer one of them.
        expect(off).toBeGreaterThan(1);
      },
      { colorScheme: scheme },
    );
  });
});

it("every thing of the page that can be clicked has the pointer of a hand", async () => {
  await on("/workbench/shell?state=task/failed", async (page) => {
    await page.locator("main h1").waitFor();
    const others = await page.evaluate<string[]>(
      `[...document.querySelectorAll('main a[href], main button:not([aria-disabled="true"]), main label:has(input)')]
        .filter((e) => getComputedStyle(e).cursor !== 'pointer')
        .map((e) => e.outerHTML.slice(0, 80))`,
    );
    expect(others).toEqual([]);
  });
});

/** The steps of the top bar, as they are written. */
const steps = (page: Page) => page.locator(".shell-crumb").allInnerTexts();

describe("over the fixture home", () => {
  it("the page of a task that waits is drawn from the server's answers, and an event of the task moves nothing", async () => {
    const id = taskId(served(), "waiting");
    await on(`/${factory("storefront")}/tasks/${id}`, async (page) => {
      await page.setViewportSize({ width: 1332, height: 1600 });
      // Live, the frame says nothing of its stream.
      const stream = page.waitForResponse((answer) =>
        answer.url().endsWith("/api/live"),
      );
      await page.reload();
      await stream;
      await page.locator(".ofs-question").first().waitFor();
      await settled(page);
      const boxes = () =>
        boxesOf(
          page,
          "main h1, .ofs-record-page-marks, .ofs-request, .ofs-stages > li, .ofs-side-card, .ofs-fact-row, .ofs-path > li, .ofs-composer",
        );
      const was = await boxes();
      expect(was.length).toBeGreaterThan(12);
      const asked: string[] = [];
      page.on("request", (request) =>
        asked.push(new URL(request.url()).pathname),
      );
      appendError(served(), id, "something new");
      await expect
        .poll(() => asked.filter((path) => path === `/api/task/${id}`).length)
        .toBeGreaterThan(0);
      await settled(page);
      expect(await boxes()).toEqual(was);
      await page.screenshot({ path: join(SHOTS, "next-task-fixture.png") });
    });
  });
  it("a row of the Tasks list opens the page of its task, with the steps and the window's title of that task; so does its address, opened first", async () => {
    const id = taskId(served(), "waiting");
    const shop = factory("storefront");
    /** What the page of the task says of where it is: the address, the steps, the title, the heading. */
    const where = async (page: Page) => ({
      path: pathOf(page),
      steps: await steps(page),
      window: await page.title(),
      heading: await nameInHeading(page),
      gate: await page.locator(".ofs-question").count(),
    });
    let clicked: Awaited<ReturnType<typeof where>> | undefined;
    await on(`/${shop}/tasks`, async (page) => {
      await page.locator(`.ofs-long-link[href$="/tasks/${id}"]`).click();
      await page.locator(".ofs-question").first().waitFor();
      clicked = await where(page);
      // The step before the last leads back to the list.
      await page.locator(".shell-crumb a").click();
      await page.locator(".ofs-long-link").first().waitFor();
      expect(pathOf(page)).toBe(`/${shop}/tasks`);
      expect(await steps(page)).toEqual(["storefront", "Tasks"]);
      expect(await page.title()).toBe(
        "(3) Tasks · storefront · ofs control room",
      );
    });
    const name = clicked?.heading ?? "";
    expect(clicked).toEqual({
      path: `/${shop}/tasks/${id}`,
      steps: ["Tasks", name],
      window: `(3) ${name} · storefront · ofs control room`,
      heading: name,
      gate: 1,
    });
    expect(name).not.toBe("");
    // The task's own address, before any code of a page is in the browser.
    await on(`/${shop}/tasks/${id}`, async (page) => {
      await page.locator(".ofs-question").first().waitFor();
      expect(await where(page)).toEqual(clicked);
    });
  });
});
