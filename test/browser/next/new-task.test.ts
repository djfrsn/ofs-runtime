/**
 * New task in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=new-task/<id>`) and each state a person makes by typing, in light and in
 * dark, where axe finds nothing; the design's sizes in a window 1332 wide; and over the fixture
 * home, that what the server says later moves nothing. Every test ends by checking that the policy
 * was not violated and that every request was a GET (`shell-support.ts`). Each state is also
 * written as a picture to `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { appendError, taskId } from "../app/support-tasks.js";
import { pathOf, servedShell } from "./shell-support.js";
import { settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

const TITLE = "Start a new factory task";
/** At rest the page has the design's parts and no more: its last words are the last suggestion's. */
const AT_REST = /Write docs\s*$/;

/** What a person does to make a state, after the page of a seeded state is drawn. */
type Typing = (page: Page) => Promise<void>;

const fill = (page: Page, label: string, text: string) =>
  page.getByRole("main").getByLabel(label).fill(text);

async function attach(page: Page, ...paths: string[]): Promise<void> {
  await page.getByRole("button", { name: "Attach a file" }).click();
  const path = page.getByLabel("Path of the file");
  for (const one of paths) {
    await path.fill(one);
    await page.keyboard.press("Enter");
  }
}

const HOSTILE = 'Don\'t break "quotes", $HOME or `ticks`\nand a second line';

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [name: string, state: string, typing: Typing, words: RegExp][] = [
  ["empty", "empty", async () => {}, AT_REST],
  [
    "several-repositories",
    "several-repositories",
    async () => {},
    /storefront \+2/,
  ],
  ["no-repository", "no-repository", async () => {}, /not known/],
  [
    "long-names",
    "long-names",
    async (page) => {
      await fill(page, "Request", "Check that it still merges. ".repeat(30));
      await fill(page, "Ticket", `X-${"long-key-".repeat(6)}`);
      await fill(page, "Name", "A name as long as a name may be ".repeat(3));
      await fill(page, "Criteria file", `docs/${"a-folder/".repeat(12)}c.txt`);
      await attach(page, `docs/${"a-name-with-no-break-".repeat(8)}.md`);
      await page.keyboard.press("Escape");
    },
    /ofs run 'Check that it still merges\./,
  ],
  ["loading", "loading", async () => {}, /loading/],
  [
    "unavailable",
    "unavailable",
    async () => {},
    /The control room's server does not answer/,
  ],
  [
    "typed",
    "empty",
    async (page) => {
      await fill(page, "Request", "Add a gift message to the order form");
      await fill(page, "Ticket", "X-gift-message");
      await fill(page, "Name", "Gift message");
      await fill(page, "Criteria file", "docs/gift criteria.txt");
    },
    /--ticket X-gift-message --name 'Gift message' --criteria 'docs\/gift criteria\.txt'/,
  ],
  [
    "files",
    "empty",
    async (page) => {
      await fill(page, "Request", HOSTILE);
      await attach(page, "docs/design.html", "notes.md");
      await page.keyboard.press("Escape");
    },
    /--attach docs\/design\.html --attach notes\.md/,
  ],
  [
    "attaching",
    "empty",
    async (page) => {
      await attach(page, "picture.png");
      await page.getByText(/A document is an \.html/).waitFor();
    },
    AT_REST,
  ],
  [
    "refused",
    "empty",
    async (page) => {
      await fill(page, "Request", "Fix the login");
      await fill(page, "Ticket", "t-abcd12");
      await fill(page, "Name", "x".repeat(101));
    },
    /Put right what is marked above/,
  ],
];

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

const open = (state: string) => `/workbench/shell?state=new-task/${state}`;

describe("every state of New task", () => {
  for (const colorScheme of ["light", "dark"] as const)
    it.each(STATES)(
      `%s (${colorScheme}): it says so, axe finds nothing, and no policy is broken`,
      async (name, state, typing, words) => {
        await on(
          open(state),
          async (page) => {
            await page.setViewportSize({ width: 1332, height: 1100 });
            if (state !== "unavailable")
              await page.getByRole("heading", { name: TITLE }).waitFor();
            await typing(page);
            await expect
              .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
              .toMatch(words);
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
          },
          { colorScheme },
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

async function boxOf(page: Page, selector: string): Promise<Box> {
  const [box] = await boxesOf(page, selector);
  if (box === undefined) throw new Error(`${selector} is not drawn`);
  return box;
}

const endOf = ({ y, height }: Box) => y + height;
const middleOf = ({ x, width }: Box) => x + width / 2;

/** The bar over the frame on a page of the workbench; the frame is as high as the rest. */
const BAR = ".seeded-bar";

describe("the design's sizes, in a window 1332 wide with a page area 840 high", () => {
  const at1332 = (body: (page: Page, top: number) => Promise<void>) =>
    on(open("empty"), async (page) => {
      await page.getByRole("heading", { name: TITLE }).waitFor();
      const bar = await boxOf(page, BAR);
      await page.setViewportSize({ width: 1332, height: 900 + bar.height });
      await settled(page);
      await page.screenshot({ path: join(SHOTS, "next-new-task-1332.png") });
      const area = await boxOf(page, "main");
      await body(page, area.y);
    });

  it("the title is 120 under the top bar, and the box 680 wide and 144.5 high in the middle of the page area", async () => {
    await at1332(async (page, top) => {
      const area = await boxOf(page, "main");
      const title = await boxOf(page, "main h1");
      const box = await boxOf(page, ".kit-request");
      expect(title.y - top).toBe(120);
      expect(box.width).toBe(680);
      expect(box.height).toBe(144.5);
      expect(box.y - top).toBe(173);
      // The page area has 3 more at its start than at its end: half of that.
      expect(Math.abs(middleOf(box) - middleOf(area))).toBeLessThanOrEqual(1.5);
      expect(
        await page.evaluate<string>(
          "getComputedStyle(document.querySelector('.kit-request')).borderRadius",
        ),
      ).toBe("14px");
    });
  });

  it("the bar of the box: controls of 32, a chip of 28, and the button at its end", async () => {
    await at1332(async (page, top) => {
      const box = await boxOf(page, ".kit-request");
      const [add, templates] = await boxesOf(page, ".kit-request-tool");
      const pick = await boxOf(page, ".kit-request-pick");
      const send = await boxOf(page, ".kit-request-send");
      if (!add || !templates) throw new Error("there are two controls");
      for (const control of [add, templates, send])
        expect([control.width, control.height, control.y - top]).toEqual([
          32, 32, 272.5,
        ]);
      expect(add.x - box.x).toBe(13);
      expect(templates.x - (add.x + add.width)).toBe(4);
      expect(pick.x - (templates.x + templates.width)).toBe(8);
      expect([pick.height, pick.y - top]).toEqual([28, 274.5]);
      expect(box.x + box.width - (send.x + send.width)).toBe(13);
      expect(endOf(box) - endOf(send)).toBe(13);
    });
  });

  it("the suggestions are 16 under the box, 32 high and 8 apart, and the drawing stands on the foot of the window", async () => {
    await at1332(async (page) => {
      const box = await boxOf(page, ".kit-request");
      const chips = await boxesOf(page, ".kit-suggestion");
      expect(chips.map(({ height }) => height)).toEqual([32, 32, 32]);
      expect(chips.map(({ y }) => y - endOf(box))).toEqual([16, 16, 16]);
      const [first, second] = chips;
      if (!first || !second) throw new Error("there are three");
      expect(second.x - (first.x + first.width)).toBeCloseTo(8, 1);
      const drawing = await boxOf(page, ".kit-stage-drawing");
      expect([drawing.width, drawing.height]).toEqual([416, 240]);
      const area = await boxOf(page, "main");
      expect(endOf(drawing)).toBe(endOf(area));
      // Nothing scrolls while nothing is written.
      expect(
        await page.evaluate<number>(
          "document.querySelector('main').scrollHeight - document.querySelector('main').clientHeight",
        ),
      ).toBe(0);
    });
  });
});

describe("what a person does there", () => {
  it("the keyboard reaches each control in the order they stand, those that are off too, and each says why", async () => {
    await on(open("empty"), async (page) => {
      await page.getByRole("heading", { name: TITLE }).waitFor();
      await page.getByRole("main").getByLabel("Request").focus();
      const focused = () =>
        page.evaluate<string>(
          "document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent.trim()",
        );
      const stops: string[] = [];
      for (let stop = 0; stop < 7; stop += 1) {
        await page.keyboard.press("Tab");
        stops.push(await focused());
      }
      expect(stops).toEqual([
        "Attach a file",
        "Templates",
        "Repository: storefront",
        "Start task",
        "Fix a bug",
        "Add a setting",
        "Write docs",
      ]);
      await page
        .getByRole("tooltip", { name: "Not built yet" })
        .last()
        .waitFor();
      // The ring of the box says that the focus is in it; the text has none of its own.
      await page.getByRole("main").getByLabel("Request").focus();
      const ring = await page.evaluate<string[]>(
        "[getComputedStyle(document.querySelector('.kit-request')).boxShadow, getComputedStyle(document.activeElement).outlineStyle]",
      );
      // A quarter of the accent of the theme, two pixels around the box.
      expect(ring[0]).toMatch(
        /^color\(srgb 0\.1\d* 0\.4\d* 0\.9\d* \/ 0\.25\) 0px 0px 0px 2px$/,
      );
      expect(ring[1]).toBe("none");
    });
  });

  it("the fields and the command come with the first word, move nothing of the design, and go with the last", async () => {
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
      await page.locator(".kit-command-text").waitFor();
      await settled(page);
      expect(await fields.count()).toBe(3);
      expect(await boxesOf(page, DESIGN)).toEqual(was);
      // The drawing keeps its place too: the fields and a command of one line end over it.
      expect(await boxOf(page, ".kit-stage-drawing")).toEqual(drawing);
      const command = await boxOf(page, "main .kit-command");
      expect(endOf(command)).toBeLessThanOrEqual(drawing.y);
      // By the keyboard: the request, the design's controls, then the fields, then Copy.
      await main.getByLabel("Request").focus();
      const stops: string[] = [];
      for (let stop = 0; stop < 11; stop += 1) {
        await page.keyboard.press("Tab");
        stops.push(
          await page.evaluate<string>(
            "document.activeElement.labels?.[0]?.textContent ?? document.activeElement.textContent.trim()",
          ),
        );
      }
      expect(stops.slice(7, 10)).toEqual(["Ticket", "Name", "Criteria file"]);
      expect(stops[10]).toMatch(/^Copy the command/);
      // One that holds a value keeps them when the request is emptied; with none they go.
      await fill(page, "Name", "Login");
      await fill(page, "Request", "");
      expect(await fields.count()).toBe(3);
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
      await page.keyboard.press("Escape");
      const cursors = await page.evaluate<Record<string, string>>(
        `Object.fromEntries([...document.querySelectorAll('main button')].map((b) => [
          (b.getAttribute('aria-label') ?? b.innerText.trim()) + (b.getAttribute('aria-disabled') === 'true' ? ' (off)' : ''),
          getComputedStyle(b).cursor,
        ]))`,
      );
      expect(cursors).toMatchObject({
        "Attach a file": "pointer",
        "Remove notes.md": "pointer",
        "Templates (off)": "default",
        "Start task (off)": "not-allowed",
        "Fix a bug (off)": "default",
      });
      expect(
        await page.evaluate<string>(
          "getComputedStyle(document.querySelector('main .kit-command .kit-button')).cursor",
        ),
      ).toBe("pointer");
    });
  });

  it("the command that is copied is the one that is shown, and a button that is off starts nothing", async () => {
    await on(
      open("empty"),
      async (page) => {
        await page.getByRole("heading", { name: TITLE }).waitFor();
        await fill(page, "Request", HOSTILE);
        await fill(page, "Ticket", "X-quotes");
        const shown = await page.locator(".kit-command-text").innerText();
        expect(shown).toBe(
          "ofs run 'Don'\\''t break \"quotes\", $HOME or `ticks`\nand a second line' --factory storefront-00000001 --ticket X-quotes",
        );
        await page.getByRole("button", { name: "Copy the command" }).click();
        await page.getByText("Copied", { exact: true }).first().waitFor();
        expect(await page.evaluate("navigator.clipboard.readText()")).toBe(
          shown,
        );
        const address = pathOf(page);
        // The browser's own click, which a test would else refuse on a control that is off.
        for (const name of ["Start task", "Templates", "Fix a bug"])
          await page.getByRole("button", { name }).click({ force: true });
        expect(pathOf(page)).toBe(address);
        expect(await page.locator(".kit-command-text").innerText()).toBe(shown);
      },
      { clipboard: true },
    );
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
  it("the page is at /<factory>/new-task, and names the factory in its command", async () => {
    const id = factory("storefront");
    await on(`/${id}/new-task`, async (page) => {
      await page.getByRole("heading", { name: TITLE }).waitFor();
      expect(await page.title()).toMatch(/New task/);
      await fill(page, "Request", "Fix the login");
      expect(await page.locator(".kit-command-text").innerText()).toBe(
        `ofs run 'Fix the login' --factory ${id}`,
      );
    });
  });

  it("what the server says, first and later, moves nothing of the page", async () => {
    const answered = held();
    let repositories: string[] | undefined;
    await on(
      `/${factory("storefront")}/new-task`,
      async (page) => {
        await page.getByRole("heading", { name: TITLE }).waitFor();
        const pick = page.locator(".kit-request-pick-text");
        expect(await pick.innerText()).toBe("loading");
        await settled(page);
        const was = await boxesOf(page, PLACED);
        // The title, the box with its three parts and its button, three suggestions and the drawing.
        expect(was).toHaveLength(10);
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
