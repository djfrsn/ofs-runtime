/**
 * The Blueprint in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=blueprint/<id>`), in light and in dark, where axe finds nothing; what the
 * keyboard chooses; that choosing and closing the panel move nothing else; and over the fixture home, that nothing moves when the server says where the tasks are (the drawing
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
import { inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, factory } = servedShell();

/** The fullest, the longest and the empty states, and those drawn in a way of their own. The page's own tests open the others. */
const STATES: [state: string, words: RegExp][] = [
  ["overview", /\d+ stages · \d+ routes/],
  ["stage", /Stage in Work · worker task-worker/],
  ["gate", /The scope is not clear from the request\./],
  ["landing", /\d+ stages · \d+ routes/],
  ["groups", /\d+ stages · \d+ routes/],
  ["end", /A task that arrives here is complete\./],
  ["chosen-icons", /Stage · worker /],
  ["forty-stages", /40 stages/],
  ["long-names", /A scope with a name that is far longer/],
  ["no-tasks", /\d+ stages/],
  ["problems", /Problems\s*\d/],
  ["cannot-be-read", /The blueprint of this factory cannot be read\./],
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
      while ((await focused(page)) !== "stage:land")
        await page.keyboard.press("Shift+Tab");
      expect(
        await page.evaluate<string>(
          "getComputedStyle(document.activeElement).outlineStyle",
        ),
      ).toBe("solid");
      await page.getByRole("tooltip", { name: /ways? back$/ }).waitFor();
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
});

describe("long names", () => {
  it("a long name is cut in the panel, and the button that closes it stays in it", async () => {
    await on("/workbench/shell?state=blueprint/long-stage", async (page) => {
      await opened(page);
      const panel = await boxOf(page, ".kit-inspector");
      const close = await boxOf(page, ".kit-inspector-close");
      const name = await boxOf(page, ".kit-inspector-name");
      expect(close.x + close.width).toBeLessThanOrEqual(panel.x + panel.width);
      expect(name.x + name.width).toBeLessThanOrEqual(close.x);
      // Cut as it is, what the name stands for is still to be had.
      expect(
        await page.locator(".kit-inspector-name").getAttribute("title"),
      ).toBeTruthy();
    });
  });
});

describe("the panel", () => {
  it("closed, it goes, and the button that opens it is there", async () => {
    await on("/workbench/shell?state=blueprint/overview", async (page) => {
      await opened(page);
      await page.locator(".kit-inspector-close").click();
      await expect.poll(() => page.locator(".kit-inspector").count()).toBe(0);
      await page.getByRole("button", { name: "Open the panel" }).waitFor();
    });
  });

  it("choosing a stage moves neither the panel nor a card", async () => {
    await on("/workbench/shell?state=blueprint/overview", async (page) => {
      await opened(page);
      const panel = await boxOf(page, ".kit-inspector");
      const nodes = await boxesOf(page, CARD);
      await page.locator('[data-id="stage:spec"]').click();
      await expect.poll(() => panelName(page)).toBe("About the stage Spec");
      await settled(page);
      expect(await boxOf(page, ".kit-inspector")).toEqual(panel);
      expect(await boxesOf(page, CARD)).toEqual(nodes);
    });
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
