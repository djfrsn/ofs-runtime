/**
 * The Blueprint in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=blueprint/<id>`), in light and in dark, where axe finds nothing; what a
 * press and the keyboard choose, and what a route that is pointed at shows; how the panel comes; and
 * over the fixture home, that nothing moves when the server says where the tasks are (the drawing
 * itself: `blueprint-drawing.test.ts`). Every test ends by checking that the policy was not violated and that every request was a GET (`shell-support.ts`). Each
 * state is also written as a picture to `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import {
  boxesOf,
  boxOf,
  CARD,
  focused,
  opened,
  panelName,
} from "./blueprint-support.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, movesOf, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["overview", /8 stages · 14 routes/],
  ["stage", /Stage in Work · worker task-worker/],
  ["scope", /Nested stages\s*5/],
  ["gate", /The scope is not clear from the request\./],
  ["landing", /12 stages · 30 routes/],
  ["landing-stage", /Goes back to/i],
  ["groups", /12 stages · 30 routes/],
  ["decides", /A person decides\s*ship\s*rework/],
  ["end", /A task that arrives here is complete\./],
  ["chosen-icons", /Stage · worker /],
  ["unknown-icon", /Problems\s*1/],
  ["checkpoints", /Checkpoints\s*5[\s\S]*Pre-approvable/i],
  ["three-stages", /3 stages · 4 routes/],
  ["twenty-stages", /20 stages/],
  ["forty-stages", /40 stages · 49 routes/],
  ["long-names", /A scope with a name that is far longer/],
  ["no-tasks", /8 stages/],
  ["no-tasks-stage", /No task of this factory has come to this stage/],
  ["fields-absent", /8 stages/],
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

describe("choosing", () => {
  it("a press chooses a stage; Escape and a press on the canvas let go", async () => {
    await on("/workbench/shell?state=blueprint/overview", async (page) => {
      await opened(page);
      await page.locator('[data-id="stage:spec"]').click();
      expect(await panelName(page)).toBe("About the stage Spec");
      await page.keyboard.press("Escape");
      expect(await panelName(page)).toBe("About the blueprint");
      await page.locator('[data-id="stage:spec"]').click();
      await page
        .locator(".kit-diagram-area")
        .click({ position: { x: 8, y: 200 } });
      expect(await panelName(page)).toBe("About the blueprint");
    });
  });

  it("the keyboard alone: Tab reaches each stage, shows where it is and says its marks, Enter chooses, a route has its line, Escape lets go and stays", async () => {
    await on("/workbench/shell?state=blueprint/landing", async (page) => {
      await opened(page);
      await page.getByRole("switch", { name: "Show all routes" }).focus();
      const met: (string | null)[] = [];
      for (;;) {
        await page.keyboard.press("Tab");
        const id = await focused(page);
        if (id === null) break;
        met.push(id);
      }
      expect(met).toEqual(
        await page.evaluate<string[]>(
          "[...document.querySelectorAll('[data-id]')].map((e) => e.dataset.id)",
        ),
      );
      expect(met).toHaveLength(14);
      while ((await focused(page)) !== "stage:land")
        await page.keyboard.press("Shift+Tab");
      expect(
        await page.evaluate<string>(
          "getComputedStyle(document.activeElement).outlineStyle",
        ),
      ).toBe("solid");
      await page
        .getByRole("tooltip", { name: "2 ways back", exact: true })
        .waitFor();
      await page.keyboard.press("Enter");
      expect(await panelName(page)).toBe("About the stage Land");
      expect(await focused(page)).toBe("stage:land");
      const thick = () =>
        page.evaluate<string>(
          `getComputedStyle(document.querySelector('[data-line="root:land>implement:other"]')).strokeWidth`,
        );
      const strong = Number.parseFloat(await thick());
      await page
        .getByRole("region", { name: "Goes back to" })
        .getByRole("button", { name: /^Implement/ })
        .focus();
      await expect
        .poll(async () => Number.parseFloat(await thick()))
        .toBeGreaterThan(strong);
      await page.keyboard.press("Enter");
      expect(await panelName(page)).toBe("About the stage Implement");
      expect(await focused(page)).toBe("stage:implement");
      await page.keyboard.press("Escape");
      expect(await panelName(page)).toBe("About the blueprint");
      expect(await focused(page)).toBe("stage:implement");
    });
  });

  it("a route the pointer is on has a thicker line, and a mark says its words", async () => {
    await on("/workbench/shell?state=blueprint/landing-stage", async (page) => {
      await opened(page);
      const line = page.locator('[data-line="root:land>ship:other"]');
      expect(await line.getAttribute("data-state")).toBe("strong");
      await page
        .getByRole("region", { name: "Goes back to" })
        .getByRole("button", { name: /^Ship/ })
        .hover();
      expect(await line.getAttribute("data-state")).toBe("pointed");
      await page
        .locator('[data-id="stage:land"] .kit-diagram-mark')
        .last()
        .hover();
      await page.getByRole("tooltip", { name: "2 ways back" }).waitFor();
      expect(await line.getAttribute("data-state")).toBe("strong");
    });
  });

  it("Escape closes a tooltip of the panel and keeps what is chosen", async () => {
    await on("/workbench/shell?state=blueprint/stage", async (page) => {
      await opened(page);
      await page.getByLabel("Entry conditions: not built yet").focus();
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
          ".kit-diagram [data-id], .kit-diagram-toggle, .kit-step, .kit-diagram-round:not(:disabled), details > .kit-fold-row, button.kit-pick, .kit-inspector-close, .kit-inspector [role=tab], .kit-inspector .kit-button",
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
      for (const name of ["Permissions", "Reviewers"]) {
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
      const nodes = await boxesOf(page, CARD);
      const moves = await movesOf(page, CHOOSE);
      expect(
        moves
          .filter((move) => move.what === "ofs-inspector-in")
          .map(({ part, duration, ended }) => ({ part, duration, ended })),
      ).toEqual([{ part: "kit-inspector-in", duration: 180, ended: true }]);
      expect(moves.filter((move) => move.endless)).toEqual([]);
      expect(await boxOf(page, ".kit-inspector")).toEqual(panel);
      expect(await boxesOf(page, CARD)).toEqual(nodes);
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
      const stage = page.locator('[data-id^="stage:"]').first();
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

  it("the counts and marks that arrive after the drawing move no card, no line and no part of the panel", async () => {
    const held = gateOf();
    await on(
      `/${factory("storefront")}/blueprint`,
      async (page) => {
        // The read of the counts is held until the drawing was measured.
        await opened(page, true);
        const all = () =>
          boxesOf(
            page,
            ".kit-diagram, .kit-inspector, .kit-diagram-card, .kit-diagram-pill, .kit-diagram-frame, .kit-diagram-line, .kit-diagram-name, .kit-pick, .kit-fold-row, .kit-diagram-float",
          );
        const was = await all();
        expect(was.length).toBeGreaterThan(8);
        const counts = () =>
          page.evaluate<string>(
            "[...document.querySelectorAll('[data-now]')].map((e) => e.textContent).join('')",
          );
        expect(await counts()).toBe("");
        held.resolve();
        await expect.poll(counts).toMatch(/[1-9]/);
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
