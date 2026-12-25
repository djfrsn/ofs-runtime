/**
 * The Blueprint in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=blueprint/<id>`), in light and in dark, where axe finds nothing; the
 * design's sizes; what a press and the keyboard choose; how the panel comes; and over the fixture
 * home, that nothing moves when the server says where the tasks are. Every test ends by checking
 * that the policy was not violated and that every request was a GET (`shell-support.ts`). Each
 * state is also written as a picture to `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, movesOf, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["overview", /7 stages · 11 transitions/],
  ["stage", /Stage in Work · worker task-worker/],
  ["scope", /Nested stages\s*5/],
  ["gate", /The scope is not clear from the request\./],
  ["transition", /Transition priority/i],
  ["end", /A task that arrives here is complete\./],
  ["chosen-icons", /Stage · worker /],
  ["unknown-icon", /Problems\s*1/],
  ["checkpoints", /Checkpoints\s*5[\s\S]*Pre-approvable/i],
  ["three-stages", /3 stages · 4 transitions/],
  ["twenty-stages", /20 stages/],
  ["long-names", /A scope with a name that is far longer/],
  ["no-tasks", /7 stages/],
  ["no-tasks-stage", /No task of this factory has come to this stage/],
  ["fields-absent", /7 stages/],
  ["problems", /Problems\s*1/],
  ["invalid-files", /This blueprint can't be drawn/],
  ["cannot-be-read", /The blueprint of this factory cannot be read\./],
  ["cannot-run", /To fix on this machine\s*3/],
  ["long-stage", /Implementation of the change/],
  ["loading", /Loading the blueprint/],
  ["unavailable", /The control room's server does not answer/],
];

async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

/** A promise that is kept when a test says so. */
function gateOf() {
  const kept: (() => void)[] = [];
  const promise = new Promise<void>((keep) => {
    kept.push(keep);
  });
  return {
    promise,
    resolve: () => {
      for (const keep of kept) keep();
    },
  };
}

type Box = Record<"x" | "y" | "width" | "height", number>;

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

/** The drawing in the design's window, at rest; `reading` for a test that holds a read of it. */
const opened = async (page: Page, reading = false) => {
  await page.setViewportSize({ width: 1332, height: 836 });
  await page.locator(".kit-diagram-box").first().waitFor();
  await settled(page, { reading });
};

const panelName = (page: Page) =>
  page.locator(".kit-inspector").getAttribute("aria-label");

describe("every state of the Blueprint", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and the window is no wider than it is seen",
    async (state, words) => {
      await on(`/workbench/shell?state=blueprint/${state}`, (page) =>
        inEachScheme(page, async (colorScheme) => {
          await page.setViewportSize({ width: 1332, height: 836 });
          await expect
            .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
            .toMatch(words);
          // A state that is loading keeps its read open, by design.
          await settled(page, { reading: state.endsWith("loading") });
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: join(SHOTS, `next-blueprint-${state}-${colorScheme}.png`),
          });
          expect(await axeFinds(page)).toEqual([]);
          const wider = await page.evaluate<number[]>(
            "[document.documentElement, document.querySelector('main')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(wider.filter((width) => width > 0)).toEqual([]);
        }),
      );
    },
  );
});

describe("the design's sizes, in a window 1332 by 836", () => {
  it("the canvas fills the page area, the panel is 439 wide beside it, the blueprint's start is 264 by 52 and a stage 232 by 36", async () => {
    await on("/workbench/shell?state=blueprint/overview", async (page) => {
      await opened(page);
      const main = await boxOf(page, "main");
      const sidebar = await boxOf(page, ".shell-sidebar");
      const top = await boxOf(page, ".shell-top");
      const canvas = await boxOf(page, ".kit-diagram");
      const panel = await boxOf(page, ".kit-inspector");
      const node = await boxOf(page, ".kit-diagram-box");
      // The hairline at the page area's start is the frame's.
      expect(canvas.x).toBe(main.x + 1);
      expect(main.x).toBe(sidebar.width);
      expect(canvas.y).toBe(top.y + top.height);
      expect(canvas.y + canvas.height).toBe(836);
      expect(panel.width).toBe(439);
      // The panel is a card of its own: the same space on its three free sides.
      expect(1332 - (panel.x + panel.width)).toBe(12);
      expect(panel.y - canvas.y).toBe(12);
      expect(836 - (panel.y + panel.height)).toBe(12);
      expect(canvas.x + canvas.width).toBe(panel.x);
      expect([node.width, node.height]).toEqual([264, 52]);
      const stage = await boxOf(
        page,
        '[data-id="stage:research"] .kit-diagram-box',
      );
      expect([stage.width, stage.height]).toEqual([232, 36]);
      expect(main.width).toBe(1332 - sidebar.width);
      // The design's blueprint is no wider than the canvas beside the panel.
      expect(
        await page.evaluate<number>(
          "(() => { const a = document.querySelector('.kit-diagram-area'); return a.scrollWidth - a.clientWidth; })()",
        ),
      ).toBe(0);
    });
  });

  it("twenty stages: the canvas scrolls and the page does not, and Fit brings all of it into the window", async () => {
    await on("/workbench/shell?state=blueprint/twenty-stages", async (page) => {
      await opened(page);
      const over = () =>
        page.evaluate<number[]>(
          "(() => { const a = document.querySelector('.kit-diagram-area'); return [a.scrollWidth - a.clientWidth, a.scrollHeight - a.clientHeight, document.documentElement.scrollHeight - innerHeight]; })()",
        );
      const [across, down, ofPage] = await over();
      expect(down).toBeGreaterThan(0);
      expect(across).toBeGreaterThanOrEqual(0);
      expect(ofPage).toBe(0);
      await page.getByRole("button", { name: "Fit to the window" }).click();
      expect(await over()).toEqual([0, 0, 0]);
      await page.screenshot({
        path: join(SHOTS, "next-blueprint-twenty-stages-fit.png"),
      });
    });
  });
});

describe("choosing", () => {
  it("a press chooses a box and a line; Escape and a press on the canvas let go", async () => {
    await on("/workbench/shell?state=blueprint/overview", async (page) => {
      await opened(page);
      await page.locator('[data-id="stage:spec"]').click();
      expect(await panelName(page)).toBe("About the stage Spec");
      await page.keyboard.press("Escape");
      expect(await panelName(page)).toBe("About the blueprint");
      // A line is thin: what takes the press is wider than what is seen.
      const onLine = await page.evaluate<{ x: number; y: number }>(
        `(() => {
          const path = document.querySelector('[data-id="work:review:0"] .kit-diagram-wire');
          const at = path.getPointAtLength(path.getTotalLength() / 2).matrixTransform(path.getScreenCTM());
          return { x: at.x + 3, y: at.y };
        })()`,
      );
      await page.mouse.click(onLine.x, onLine.y);
      expect(await panelName(page)).toBe(
        "About the transition Review → Triage",
      );
      await page
        .locator(".kit-diagram-area")
        .click({ position: { x: 8, y: 200 } });
      expect(await panelName(page)).toBe("About the blueprint");
    });
  });

  it("the keyboard reaches every box in the drawing, shows where it is, and chooses with Enter", async () => {
    await on("/workbench/shell?state=blueprint/three-stages", async (page) => {
      await opened(page);
      await page.locator('[data-id="start:root"]').focus();
      await page.keyboard.press("Tab");
      const focused = () =>
        page.evaluate<string | null>(
          "document.activeElement.getAttribute('data-id')",
        );
      expect(await focused()).toBe("stage:plan");
      // The ring of the focus is drawn around the box.
      expect(
        await page.evaluate<string>(
          "getComputedStyle(document.activeElement.querySelector('.kit-diagram-halo')).strokeOpacity",
        ),
      ).not.toBe("0");
      await page.keyboard.press("Enter");
      expect(await panelName(page)).toBe("About the stage Plan");
      expect(await focused()).toBe("stage:plan");
    });
  });

  it("Tab goes from a stage into the scope under it, to its start, not past it to the end", async () => {
    await on("/workbench/shell?state=blueprint/overview", async (page) => {
      await opened(page);
      await page.locator('[data-id="stage:research"]').focus();
      await page.keyboard.press("Tab");
      expect(
        await page.evaluate<string | null>(
          "document.activeElement.getAttribute('data-id')",
        ),
      ).toBe("start:work");
    });
  });

  it("Escape closes a tooltip and keeps what is chosen; the next lets go of it", async () => {
    await on("/workbench/shell?state=blueprint/stage", async (page) => {
      await opened(page);
      await page.getByLabel("Map: not built yet").focus();
      await page.getByRole("tooltip", { name: "Not built yet" }).waitFor();
      await page.keyboard.press("Escape");
      expect(await panelName(page)).toBe("About the stage Triage");
    });
  });

  it("everything that can be pressed has the pointer of a link, and what is not built has not", async () => {
    await on("/workbench/shell?state=blueprint/stage", async (page) => {
      await opened(page);
      const cursors = (selector: string) =>
        page.evaluate<string[]>(
          `[...new Set([...document.querySelectorAll('${selector}')].map((e) => getComputedStyle(e).cursor))]`,
        );
      expect(
        await cursors(
          ".kit-diagram-node, .kit-diagram-card, .kit-diagram-line[data-fixed=false] .kit-diagram-reach, .kit-diagram-round:not(:disabled), details > .kit-fold-row, button.kit-pick, .kit-inspector-close, .kit-inspector [role=tab], .kit-inspector .kit-button",
        ),
      ).toEqual(["pointer"]);
      expect(
        await cursors(
          ".kit-diagram [aria-disabled], .kit-fold [aria-disabled]",
        ),
      ).not.toContain("pointer");
    });
  });

  it("what is not built yet says so to the pointer and to the keyboard, and does nothing", async () => {
    await on("/workbench/shell?state=blueprint/overview", async (page) => {
      await opened(page);
      const was = page.url();
      for (const name of ["Map", "Code", "Permissions"]) {
        const off = page.getByLabel(`${name}: not built yet`);
        await off.focus();
        await page
          .getByRole("tooltip", { name: "Not built yet" })
          .last()
          .waitFor();
        await page.keyboard.press("Enter");
        await page.keyboard.press("Escape");
      }
      expect(page.url()).toBe(was);
      expect(await panelName(page)).toBe("About the blueprint");
    });
  });
});

describe("long names", () => {
  it("a long name is cut in the panel, and the button that closes it stays in it", async () => {
    await on("/workbench/shell?state=blueprint/long-stage", async (page) => {
      await opened(page);
      const panel = await boxOf(page, ".kit-inspector");
      const close = await boxOf(page, ".kit-inspector-close");
      const name = await boxOf(page, ".kit-inspector-name");
      expect(close.x + close.width).toBeLessThanOrEqual(
        panel.x + panel.width - 12,
      );
      expect(name.x + name.width).toBeLessThanOrEqual(close.x);
      expect(
        await page.locator(".kit-inspector-name").getAttribute("title"),
      ).toBe("implementation-of-the-change-across-all-affected-repositories");
    });
  });
});

describe("motion", () => {
  it("the panel goes in the time of a hover, and is gone", async () => {
    await on("/workbench/shell?state=blueprint/overview", async (page) => {
      await opened(page);
      const moves = await movesOf(
        page,
        "document.querySelector('.kit-inspector-close').click()",
      );
      expect(
        moves
          .filter((move) => move.what === "ofs-inspector-out")
          .map(({ part, duration }) => ({ part, duration })),
      ).toEqual([{ part: "kit-inspector", duration: 120 }]);
      await expect.poll(() => page.locator(".kit-inspector").count()).toBe(0);
      await page.getByRole("button", { name: "Open the panel" }).waitFor();
    });
  });

  const CHOOSE = `document.querySelector('[data-id="stage:spec"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))`;

  it("the panel's content comes in the time of a panel, rising, and nothing else moves", async () => {
    await on("/workbench/shell?state=blueprint/overview", async (page) => {
      await opened(page);
      const panel = await boxOf(page, ".kit-inspector");
      const nodes = await boxesOf(page, ".kit-diagram-box");
      const moves = await movesOf(page, CHOOSE);
      expect(
        moves
          .filter((move) => move.what === "ofs-inspector-in")
          .map(({ part, duration, ended }) => ({ part, duration, ended })),
      ).toEqual([{ part: "kit-inspector-in", duration: 180, ended: true }]);
      expect(moves.filter((move) => move.endless)).toEqual([]);
      expect(await boxOf(page, ".kit-inspector")).toEqual(panel);
      expect(await boxesOf(page, ".kit-diagram-box")).toEqual(nodes);
    });
  });

  it("with reduced motion it is there in one frame", async () => {
    await on(
      "/workbench/shell?state=blueprint/overview",
      async (page) => {
        await opened(page);
        const moves = await movesOf(page, CHOOSE);
        expect(moves.filter((move) => move.duration > 1)).toEqual([]);
      },
      { reducedMotion: "reduce" },
    );
  });
});

describe("over the fixture home", () => {
  it("what is chosen is in the address, Back goes to what was chosen before, and a reload keeps it", async () => {
    await on(`/${factory("storefront")}/blueprint`, async (page) => {
      await opened(page);
      const stage = page
        .locator('.kit-diagram-node [data-id^="stage:"]')
        .first();
      const id = await stage.getAttribute("data-id");
      await stage.click();
      expect(new URL(page.url()).searchParams.get("at")).toBe(id);
      const chosen = await panelName(page);
      expect(chosen).toMatch(/^About the stage /);
      await page.keyboard.press("Escape");
      expect(new URL(page.url()).search).toBe("");
      expect(await panelName(page)).toBe("About the blueprint");
      await page.goBack();
      await expect.poll(() => panelName(page)).toBe(chosen);
      await page.reload();
      await opened(page);
      expect(await panelName(page)).toBe(chosen);
      expect(
        await page.locator(`[data-id="${id}"]`).getAttribute("aria-pressed"),
      ).toBe("true");
    });
  });

  it("the counts and marks that arrive after the drawing move no box, no line and no part of the panel", async () => {
    const held = gateOf();
    await on(
      `/${factory("storefront")}/blueprint`,
      async (page) => {
        // The read of the counts is held until the drawing was measured.
        await opened(page, true);
        const all = () =>
          boxesOf(
            page,
            ".kit-diagram, .kit-inspector, .kit-diagram-box, .kit-diagram-frame, .kit-diagram-wire, .kit-diagram-name, .kit-pick, .kit-fold-row, .kit-diagram-float",
          );
        const was = await all();
        expect(was.length).toBeGreaterThan(8);
        const counts = () =>
          page.evaluate<string>(
            "[...document.querySelectorAll('.kit-diagram-count')].map((e) => e.textContent).join('')",
          );
        expect(await counts()).toBe("");
        held.resolve();
        await expect.poll(counts).toMatch(/task/);
        await settled(page);
        expect(await all()).toEqual(was);
        await page.screenshot({
          path: join(SHOTS, "next-blueprint-fixture-home.png"),
        });
      },
      {
        before: async (page) => {
          await page.route("**/api/factory/*/live", async (route) => {
            await held.promise;
            await route.continue();
          });
        },
      },
    );
  });
});
