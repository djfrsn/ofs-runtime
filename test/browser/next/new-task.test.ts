/**
 * New task in a real browser: its states over the made-up server
 * (`/workbench/shell?state=new-task/<id>`) and those a person makes by typing, in light and in
 * dark, where axe finds nothing; its layout and the keyboard; and over the fixture home, that what
 * the server says later moves nothing. Every test ends by checking that the policy
 * was not violated and that every request was a GET (`shell-support.ts`). Each state is also
 * written as a picture to `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { appendError, taskId } from "./fixture.js";
import { servedShell } from "./shell-support.js";
import { attach, fill, STATES } from "./new-task-states.js";
import { inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

const TITLE = "Start a new factory task";
/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

const open = (state: string) => `/workbench/shell?state=new-task/${state}`;

/** The name of an element, read in the page. */
const named = (element: string) =>
  `(${element}.getAttribute('aria-label') ?? ${element}.textContent.trim())`;

describe("every state of New task", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (name, state, typing, words) => {
      await on(open(state), async (page) => {
        await page.setViewportSize({ width: 1332, height: 1100 });
        await page.getByRole("heading", { name: TITLE }).waitFor();
        // A session that may start a task has said so before anything is typed: the read of
        // what the session may do is over, like every other read of the page.
        if (state.startsWith("start")) await settled(page);
        await typing(page);
        await expect
          .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
          .toMatch(words);
        await inEachScheme(page, async (colorScheme) => {
          await settled(page);
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: join(SHOTS, `next-new-task-${name}-${colorScheme}.png`),
          });
          expect(await axeFinds(page)).toEqual([]);
          // Neither the window nor the page area is wider than it is seen.
          const wider = await page.evaluate<number[]>(
            "[document.documentElement, document.querySelector('main')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(wider.filter((width) => width > 0)).toEqual([]);
        });
      });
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

async function boxOf(page: Page, selector: string): Promise<Box> {
  const [box] = await boxesOf(page, selector);
  if (box === undefined) throw new Error(`${selector} is not drawn`);
  return box;
}

const endOf = ({ y, height }: Box) => y + height;

/** The bar over the frame on a page of the workbench; the frame is as high as the rest. */
const BAR = ".seeded-bar";

describe("at rest, in a window 1332 wide with a frame 900 high", () => {
  it("nothing scrolls, and the title, the box, the suggestions and the drawing stand under each other", async () => {
    await on(open("empty"), async (page) => {
      await page.getByRole("heading", { name: TITLE }).waitFor();
      const bar = await boxOf(page, BAR);
      await page.setViewportSize({ width: 1332, height: 900 + bar.height });
      await settled(page);
      await page.screenshot({ path: join(SHOTS, "next-new-task-1332.png") });
      const title = await boxOf(page, "main h1");
      const box = await boxOf(page, ".kit-request");
      const chips = await boxesOf(page, ".kit-suggestion");
      const drawing = await boxOf(page, ".kit-stage-drawing");
      expect(endOf(title)).toBeLessThanOrEqual(box.y);
      for (const chip of chips) {
        expect(chip.y).toBeGreaterThanOrEqual(endOf(box));
        expect(endOf(chip)).toBeLessThanOrEqual(drawing.y);
      }
      expect(endOf(drawing)).toBeLessThanOrEqual(
        endOf(await boxOf(page, "main")),
      );
      expect(
        await page.evaluate<number>(
          "document.querySelector('main').scrollHeight - document.querySelector('main').clientHeight",
        ),
      ).toBe(0);
    });
  });
});

describe("what a person does there", () => {
  it("the keyboard reaches each control in the order they stand, those that are off too, and the box says that it has the focus", async () => {
    await on(open("empty"), async (page) => {
      await page.getByRole("heading", { name: TITLE }).waitFor();
      const request = page.getByRole("main").getByLabel("Request");
      const shadow = () =>
        page.evaluate<string>(
          "getComputedStyle(document.querySelector('.kit-request')).boxShadow",
        );
      await request.blur();
      const resting = await shadow();
      await request.focus();
      await settled(page);
      // The ring of the box says that the focus is in it; the text has none of its own.
      expect(await shadow()).not.toBe(resting);
      expect(
        await page.evaluate<string>(
          "getComputedStyle(document.activeElement).outlineStyle",
        ),
      ).toBe("none");
      // The buttons of the page as they stand in it, after the request.
      const standing = await page.evaluate<string[]>(
        `[...document.querySelectorAll('main button')].map((b) => ${named("b")})`,
      );
      expect(standing.length).toBeGreaterThan(1);
      const stops: string[] = [];
      for (let stop = 0; stop < standing.length; stop += 1) {
        await page.keyboard.press("Tab");
        stops.push(
          await page.evaluate<string>(named("document.activeElement")),
        );
      }
      expect(stops).toEqual(standing);
    });
  });

  it("the fields come with the first word, move nothing of the design, and go with the last", async () => {
    const DESIGN =
      "main h1, .kit-request, .kit-request-text, .kit-request-tool, .kit-request-pick, .kit-request-send, .kit-suggestion";
    await on(open("empty"), async (page) => {
      await page.getByRole("heading", { name: TITLE }).waitFor();
      await page.setViewportSize({ width: 1332, height: 951 });
      await settled(page);
      const main = page.getByRole("main");
      const fields = main.locator(".kit-field");
      expect(await fields.count()).toBe(0);
      const was = await boxesOf(page, DESIGN);
      const drawing = await boxOf(page, ".kit-stage-drawing");
      await fill(page, "Request", "Fix the login");
      await fields.first().waitFor();
      await settled(page);
      const all = await fields.count();
      expect(await boxesOf(page, DESIGN)).toEqual(was);
      // The drawing goes down by what came over it, and keeps its size: the fields end over it.
      const lower = await boxOf(page, ".kit-stage-drawing");
      expect(lower).toEqual({ ...drawing, y: lower.y });
      expect(lower.y).toBeGreaterThan(drawing.y);
      const ends = (await boxesOf(page, "main .kit-field")).map(endOf);
      expect(Math.max(...ends)).toBeLessThanOrEqual(lower.y);
      // By the keyboard: the request, the design's controls, then the fields.
      await main.getByLabel("Request").focus();
      const stops: string[] = [];
      for (let stop = 0; stop < 20 && stops.at(-1) !== "Criteria"; stop += 1) {
        await page.keyboard.press("Tab");
        stops.push(
          await page.evaluate<string>(
            "document.activeElement.labels?.[0]?.textContent ?? document.activeElement.textContent.trim()",
          ),
        );
      }
      expect(stops.slice(-3)).toEqual(["Ticket", "Name", "Criteria"]);
      // The design's controls come before the fields.
      expect(stops.length).toBeGreaterThan(3);
      // One that holds a value keeps them when the request is emptied; with none they go.
      await fill(page, "Name", "Login");
      await fill(page, "Request", "");
      expect(await fields.count()).toBe(all);
      await fill(page, "Name", "");
      await expect.poll(() => fields.count()).toBe(0);
      await settled(page);
      expect(await boxesOf(page, DESIGN)).toEqual(was);
    });
  });

  it("what a hand can press has the pointer of a link, and what is off has not", async () => {
    await on(open("empty"), async (page) => {
      await page.getByRole("heading", { name: TITLE }).waitFor();
      await fill(page, "Request", "Fix the login");
      await attach(page, "notes.md");
      await page.getByRole("button", { name: "Remove notes.md" }).waitFor();
      const cursors = await page.evaluate<[off: boolean, cursor: string][]>(
        `[...document.querySelectorAll('main button')].map((b) => [
          b.getAttribute('aria-disabled') === 'true',
          getComputedStyle(b).cursor,
        ])`,
      );
      const of = (off: boolean) =>
        cursors.filter(([is]) => is === off).map(([, cursor]) => cursor);
      expect(new Set(of(false))).toEqual(new Set(["pointer"]));
      expect(of(true).length).toBeGreaterThan(0);
      expect(of(true)).not.toContain("pointer");
    });
  });
});

/** A promise that waits until it is told to go on. */
function held() {
  const waiting: (() => void)[] = [];
  const promise = new Promise<void>((go) => {
    waiting.push(go);
  });
  return { promise, resolve: () => waiting.forEach((go) => go()) };
}

/** Everything of the page that has a place, but the chip whose words the server gives. */
const PLACED =
  "main h1, .kit-request, .kit-request-text, .kit-request-tool, .kit-request-send, .kit-suggestion, .kit-stage-drawing";

describe("over the fixture home", () => {
  it("what the server says, first and later, moves nothing of the page", async () => {
    const answered = held();
    let repositories: string[] | undefined;
    await on(
      `/${factory("storefront")}/new-task`,
      async (page) => {
        await page.getByRole("heading", { name: TITLE }).waitFor();
        const pick = page.locator(".kit-request-pick-text").first();
        expect(await pick.innerText()).toBe("loading");
        // The read of the repositories is held until the page was measured.
        await settled(page, { reading: true });
        const was = await boxesOf(page, PLACED);
        expect(was.length).toBeGreaterThan(0);
        answered.resolve();
        await expect.poll(() => pick.innerText()).not.toBe("loading");
        await settled(page);
        expect(await boxesOf(page, PLACED)).toEqual(was);
        // Later the factory has other repositories, with a longer name.
        repositories = ["example-org/a-repository-with-a-far-longer-name", "b"];
        appendError(served(), taskId(served(), "waiting"), "something new");
        await expect
          .poll(() => pick.innerText())
          .toMatch(/far-longer-name \+1/);
        await settled(page);
        expect(await boxesOf(page, PLACED)).toEqual(was);
      },
      {
        before: async (page) => {
          await page.route("**/api/overview", async (route) => {
            await answered.promise;
            const response = await route.fetch();
            const overview = await response.json();
            if (repositories !== undefined)
              for (const card of overview.factories)
                card.repositories = repositories;
            await route.fulfill({ response, json: overview });
          });
        },
      },
    );
  });
});
