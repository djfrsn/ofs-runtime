/**
 * The page of one task in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=task/<id>`), in light and in dark, where axe finds nothing; the design's
 * sizes in a window 1332 wide; what opens in place; and over the fixture home, that what the live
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
import { pathOf, servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["waiting", /Human gate\s+ship\s+after\s+Review/],
  ["waiting-read-only", /was started with --read-only/],
  ["waiting-delegate", /As foreman-bot, a delegate/],
  ["waiting-two", /Human gate\s+docs\s+after\s+Review/],
  ["waiting-looked-at", /foreman-bot is looking at it/],
  ["waiting-decision", /implement-worker needs a decision/],
  [
    "message-taken",
    /The nightly job starts at 02:00: no second one may start beside it\.\s+received/,
  ],
  ["message-long", /Swap the two indexes in one step/],
  ["message-older", /waiting for the turn to take it/],
  ["message-ended", /beside it\.\s+not delivered/],
  ["answer-noted", /Two things I care about/],
  ["waiting-criteria", /Your answer/],
  ["answering", /Your answer/],
  ["answer-refused", /Your answer/],
  ["answer-too-late", /Your answer/],
  ["answer-taken", /Your answer/],
  ["answer-no-runner", /Your answer/],
  ["at-checkpoint", /Reached checkpoint\s+reviewed/],
  ["at-checkpoint-read-only", /ofs answer g-stop1 continue --to pull-request/],
  ["at-checkpoint-delegate", /Reached checkpoint\s+reviewed/],
  ["at-checkpoint-looked-at", /foreman-bot is looking at it/],
  ["at-checkpoint-refused", /Reached checkpoint\s+reviewed/],
  ["running-to-checkpoint", /Run to\s+reviewed/],
  ["running", /Visit 2 · Running for 8m/],
  ["queued", /Queued/],
  ["held", /The factory changed after this task started/],
  ["failed", /Failed at\s+Unit tests/],
  ["cancelled", /Cancelled during\s+Implement/],
  ["resolved", /Finished by hand · 2m ago/],
  ["step-in-one", /Reran its checks/],
  ["step-in-delegate", /by foreman-bot for sam · 9m ago/],
  ["step-in-cancelled", /Cancelled the task/],
  ["step-in-note", /None · 1 note/],
  ["finished-by-hand", /Took the work over/],
  ["merged-by-hand", /sam merged it by hand/],
  ["found-named", /Its commit message names this task/],
  ["found-no-change", /0 files change/],
  ["step-in-long", /These are its first words/],
  ["looks-finished", /This failed task looks finished/],
  ["looks-finished-partly", /About two thirds of this task's work/],
  ["looks-finished-several", /1 of 6/],
  ["looks-finished-refusing", /No, it isn't/],
  ["looks-finished-sending", /Yes, it's finished/],
  ["looks-finished-refused", /41 of 42 changed lines · 98%/],
  ["looks-finished-elsewhere", /7c03e9a on main · 98%/],
  ["looks-finished-delegate", /Is this task finished\?/],
  ["looks-finished-cancelled", /This cancelled task looks finished/],
  ["looks-finished-long", /29 more files differ/],
  ["confirmed", /Looked finished: 7c03e9a on main matched 98%/],
  ["not-finished", /sam said 7c03e9a on main isn't this work/],
  ["guarantees-kept", /6 guarantees kept/],
  ["guarantees-broken", /these numbers\. Attempt 2 of 3/],
  ["guarantees-sent-back", /Sent back to Implement\. Visit 2 of 3/],
  ["guarantees-limit", /at the gate visit-limit, below/],
  ["guarantees-unmeasured", /The task went on to Review/],
  ["guarantees-nothing", /two guarantees have the id index-size/],
  ["guarantees-unreadable", /The answer of the check cannot be read/],
  ["guarantees-long", /2 broke/],
  ["starting", /Starting at Plan, the first stage/],
  ["resumed", /Running for 1m/],
  ["complete", /Completed in 58m/],
  ["long-names", /a-task-with-a-name-that-does-not-fit/],
  ["fields-absent", /Unit tests\s+: passed/],
  ["path-sent-back", /Completed in 12m · then Note change/],
  ["path-scoping", /4 more stages\s+· at Scoping/],
  ["path-again", /Review\s+: ahead/],
  ["path-blocked", /Ask for help\s+: is here/],
  ["path-failed", /Note change\s+: failed here/],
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

/** The states whose words are in a step-in, which comes closed: each of theirs is opened here. */
const IN_A_STEP_IN = new Set(["found-no-change", "step-in-long"]);

describe("every state of a task's page", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (state, words) => {
      await on(`/workbench/shell?state=task/${state}`, (page) =>
        inEachScheme(page, async (colorScheme) => {
          // High enough to see the whole page in the picture.
          await page.setViewportSize({ width: 1332, height: 1900 });
          if (IN_A_STEP_IN.has(state) && colorScheme === "light") {
            const lines = page.locator(".ofs-step-in button[aria-expanded]");
            await lines.first().waitFor();
            for (const line of await lines.all()) await line.click();
          }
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
          // Nothing says "run" for a task; a stage runs. The choice of how far an answer sends
          // its task says which stages run, in the verb, and so does the card of a checkpoint:
          // their words are left out here and read in their own tests (`act-run-to.test.ts`,
          // `checkpoints.test.ts`).
          const said = await page.evaluate<string>(
            "[...document.querySelectorAll('main [aria-label=\"Then run until\"], main [aria-label^=\"Reached checkpoint\"]')].reduce((text, part) => text.replace(part.innerText, ''), document.querySelector('main').innerText)",
          );
          expect(said).not.toContain("Then run until");
          expect(said).not.toMatch(/\b(?<!has )runs?\b(?! again)/);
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

async function firstOf(found: Promise<Box[]>): Promise<Box> {
  const [box] = await found;
  if (box === undefined) throw new Error("it is not drawn");
  return box;
}

const endOf = ({ y, height }: Box) => y + height;

/** A state in the design's window, once its name is drawn. */
const at1332 = (state: string, body: (page: Page) => Promise<void>) =>
  on(`/workbench/shell?state=task/${state}`, async (page) => {
    await page.setViewportSize({ width: 1332, height: 900 });
    await page.locator("main h1").waitFor();
    await settled(page);
    await body(page);
  });

describe("the design's sizes, in a window 1332 wide", () => {
  it("waiting: the two columns, the name under the way back, and the rows of what happened", async () => {
    await at1332("waiting", async (page) => {
      const find = (selector: string) => boxesOf(page, selector);
      const [sidebar, top, main, side, back, name, marks] = await Promise.all([
        firstOf(find(".shell-sidebar")),
        firstOf(find("main")),
        firstOf(find(".ofs-record-page-main")),
        firstOf(find(".ofs-record-page-side")),
        firstOf(find(".ofs-record-page-back")),
        firstOf(find("main h1")),
        firstOf(find(".ofs-record-page-marks")),
      ]);
      const under = (box: Box) => box.y - top.y;
      expect(main.x - sidebar.width).toBe(34);
      expect(Math.round(main.width)).toBe(667);
      expect(Math.round(side.x - main.x - main.width)).toBe(28);
      expect(Math.round(side.width)).toBe(300);
      expect([under(back), back.height]).toEqual([22, 16]);
      // The name's line is 26 high, and its letters 24: they begin 54 under the top bar.
      expect([under(name), name.height]).toEqual([53, 26]);
      expect(marks.y - name.y).toBe(35);
      const [worked] = await find(".ofs-stage-worked");
      const [row] = await find(".ofs-stage-row");
      const [workers] = await find(".ofs-stage-workers .ofs-line-fold-line");
      const [worker] = await find(".ofs-stage-worker");
      // The line of the workers takes 24 of the list, and its button is the 28 a person can press.
      expect([
        worked?.height,
        row?.height,
        workers?.height,
        worker === undefined || workers === undefined
          ? undefined
          : worker.y - workers.y,
        worker?.height,
      ]).toEqual([27, 38, 28, 26, 29]);
      const pills = await find(".ofs-record-page-marks > .kit-pill");
      expect(pills.map(({ height }) => height)).toEqual([22]);
      // A row of facts is 33 high, and 34 where its value is in the type of code.
      const facts = await find(".ofs-fact-row");
      expect(facts.length).toBeGreaterThan(6);
      for (const { height } of facts)
        expect(Math.floor(height)).toBeOneOf([33, 34]);
      const steps = await find(".ofs-path-step");
      expect(steps.length).toBeGreaterThan(1);
      expect(new Set(steps.map(({ height }) => height))).toEqual(new Set([28]));
    });
  });

  it("waiting, read only: the gate's card, its head 50 high, the answers as cards and the command under the form's end", async () => {
    await at1332("waiting-read-only", async (page) => {
      // The form is drawn once the page has asked who may answer; the name comes before it.
      await page.locator(".ofs-gate .kit-command button").waitFor();
      const find = (selector: string) => boxesOf(page, selector);
      const [gate, head, actions, command, copy] = await Promise.all([
        firstOf(find(".ofs-gate")),
        firstOf(find(".ofs-gate-head")),
        firstOf(find(".ofs-gate-actions")),
        firstOf(find(".ofs-gate .kit-command")),
        firstOf(find(".ofs-gate .kit-command button")),
      ]);
      expect(Math.round(gate.width)).toBe(667);
      expect(head.height).toBe(50);
      const cards = await find(".ofs-answer");
      // One card for each answer, as high as the design's, the chosen one or not.
      expect(cards.map(({ height }) => Math.round(height))).toEqual([45, 45]);
      const buttons = await find(".ofs-gate-actions .kit-button");
      expect(buttons.map(({ height }) => height)).toEqual([36, 36]);
      expect(command.y).toBeGreaterThan(endOf(actions));
      expect([command.height, copy.height]).toEqual([38, 28]);
      // The answer that is chosen and the note make the command.
      await page.getByRole("radio", { name: "reject" }).check({ force: true });
      await page.getByRole("textbox", { name: /Note to/ }).fill("not yet");
      expect(
        await page.locator(".ofs-gate .kit-command-text").innerText(),
      ).toBe("ofs answer g-ship1 reject --text 'not yet'");
    });
  });

  it("failed: the notice is over both columns, 32 over the way back", async () => {
    await at1332("failed", async (page) => {
      const find = (selector: string) => boxesOf(page, selector);
      const [notice, main, side, back] = await Promise.all([
        firstOf(find(".ofs-notice")),
        firstOf(find(".ofs-record-page-main")),
        firstOf(find(".ofs-record-page-side")),
        firstOf(find(".ofs-record-page-back")),
      ]);
      expect(notice.x).toBe(main.x);
      expect(Math.round(notice.x + notice.width)).toBe(
        Math.round(side.x + side.width),
      );
      expect(Math.round(back.y - endOf(notice))).toBe(32);
      const buttons = await find(".ofs-notice-actions .kit-button");
      expect(buttons.map(({ height }) => height)).toEqual([36, 36, 36, 36]);
      // The design's order: what ends it, what sends it back, what settles it, what tries again.
      expect(
        await page.locator(".ofs-notice-actions .kit-button").allInnerTexts(),
      ).toEqual([
        expect.stringContaining("Cancel task"),
        expect.stringContaining("Send back to Implement"),
        "Mark resolved",
        "Retry from Unit tests",
      ]);
      // One line for each attempt of the stage that failed.
      expect(await page.locator(".ofs-stage-attempt").count()).toBe(3);
    });
  });
});

describe.each(["light", "dark"] as const)("opened in place (%s)", (scheme) => {
  it("Retry shows the command to copy in a popover, and axe finds nothing", async () => {
    await on(
      "/workbench/shell?state=task/failed",
      async (page) => {
        await page.getByRole("button", { name: /Retry from/ }).click();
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

  it("Mark resolved opens its form under the notice, which writes the command as it is typed", async () => {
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

  it("an answer that is chosen changes the command, and what is not built says so", async () => {
    await on(
      "/workbench/shell?state=task/waiting-read-only",
      async (page) => {
        const command = page.locator(".ofs-gate .kit-command-text");
        await command.waitFor();
        expect(await command.innerText()).toBe("ofs answer g-ship1 approve");
        await page.getByRole("radio", { name: "reject" }).check();
        expect(await command.innerText()).toBe("ofs answer g-ship1 reject");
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
        expect(off).toBeGreaterThan(6);
      },
      { colorScheme: scheme },
    );
  });
});

/** The animation the form opens with: its name, and how long it takes. */
const opening = (page: Page) =>
  page.evaluate<{ name: string; ms: number }>(
    `(() => {
      const style = getComputedStyle(document.querySelector('.ofs-over-card'));
      return { name: style.animationName, ms: parseFloat(style.animationDuration) * 1000 };
    })()`,
  );

it("the form that marks a task resolved rises 8 as it opens, and is whole at once when motion is reduced", async () => {
  await on("/workbench/shell?state=task/failed", async (page) => {
    await page.getByRole("button", { name: "Mark resolved" }).click();
    await page.getByRole("region", { name: "Mark resolved" }).waitFor();
    expect(await opening(page)).toEqual({
      name: "ofs-record-page-open",
      ms: 180,
    });
  });
  await on(
    "/workbench/shell?state=task/failed",
    async (page) => {
      await page.getByRole("button", { name: "Mark resolved" }).click();
      await page.getByRole("region", { name: "Mark resolved" }).waitFor();
      expect((await opening(page)).ms).toBeLessThanOrEqual(1);
    },
    { reducedMotion: "reduce" },
  );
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
      await page.locator(".ofs-gate").first().waitFor();
      await settled(page);
      const boxes = () =>
        boxesOf(
          page,
          "main h1, .ofs-record-page-marks, .ofs-record-page-bubble, .ofs-stages > li, .ofs-side-card, .ofs-fact-row, .ofs-path > li, .ofs-composer",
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
      heading: await page.locator("main h1").innerText(),
      gate: await page.locator(".ofs-gate").count(),
    });
    let clicked: Awaited<ReturnType<typeof where>> | undefined;
    await on(`/${shop}/tasks`, async (page) => {
      await page.locator(`.ofs-long-link[href$="/tasks/${id}"]`).click();
      await page.locator(".ofs-gate").first().waitFor();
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
      steps: ["storefront", "Tasks", name],
      window: `(3) ${name} · storefront · ofs control room`,
      heading: name,
      gate: 1,
    });
    expect(name).not.toBe("");
    // The task's own address, before any code of a page is in the browser.
    await on(`/${shop}/tasks/${id}`, async (page) => {
      await page.locator(".ofs-gate").first().waitFor();
      expect(await where(page)).toEqual(clicked);
    });
  });
});
