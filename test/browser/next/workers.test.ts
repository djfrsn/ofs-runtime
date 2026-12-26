/**
 * The Workers page in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=workers/<id>`), in light and in dark, where axe finds nothing and
 * nothing is wider than it is seen; the sizes of the owner's boards at 1440; the tabs of one
 * worker by the keyboard. Every test ends by checking that the policy was not violated and that
 * every request was a GET (`shell-support.ts`). Each state is also written as a picture to
 * `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";
import { writeWorkersHome } from "./workers-support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, factory, served } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["list", /7 workers · 2 from a shared base/],
  ["empty", /This factory has no workers\./],
  ["files-wrong", /Its files do not load/],
  ["long-names", /with-a-name-that-does-not-fit/],
  ["loading", /Loading the workers/],
  ["unavailable", /The control room's server does not answer/],
  ["worker", /The factory's policy, the same for every worker/],
  ["worker-definition", /18 lines/],
  ["worker-tasks", /Add a gift message to the order/],
  ["worker-warned", /1 warning/],
  ["worker-shared", /A shared worker has no file among this factory's files/],
  ["worker-idle", /This file is not among the factory's files/],
  ["worker-long", /with-a-name-that-does-not-fit/],
  ["worker-missing", /This factory has no worker named nobody/],
  ["worker-loading", /Loading the worker/],
];

/** What axe finds wrong in the page as it is. */
async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

const stateAt = (state: string) => `/workbench/shell?state=workers/${state}`;

/** How much wider than it is seen each thing is that must not scroll sideways. */
const wider = (page: Page) =>
  page.evaluate<number[]>(
    "[document.documentElement, ...document.querySelectorAll('main, .kit-worker-columns, .kit-explain')].map((e) => e.scrollWidth - e.clientWidth)",
  );

describe("every state of the Workers page", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (state, words) => {
      await on(stateAt(state), (page) =>
        inEachScheme(page, async (colorScheme) => {
          // High enough to see the whole page in the picture.
          await page.setViewportSize({ width: 1280, height: 1700 });
          await expect
            .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
            .toMatch(words);
          // A state that is loading keeps its read open, by design.
          await settled(page, { reading: state.endsWith("loading") });
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: join(SHOTS, `next-workers-${state}-${colorScheme}.png`),
          });
          expect((await axeFinds(page)).join("; ")).toBe("");
          expect((await wider(page)).filter((width) => width > 0)).toEqual([]);
        }),
      );
    },
  );
});

type Box = Record<"x" | "y" | "width" | "height", number>;

const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

/** Of each model: its words, what is seen of them, and how much of the cell they pass. */
const models = (page: Page) =>
  page.evaluate<{ text: string; tip: string; more: number }[]>(
    `[...document.querySelectorAll('.kit-plain-table td:nth-child(2)')].map((cell) => ({
      text: cell.innerText,
      tip: cell.querySelector('[title]').title,
      more: cell.scrollWidth - cell.clientWidth,
    }))`,
  );

describe("the sizes of the boards", () => {
  it("the list at 1440: rows of 48, the icon of 32, a head of 40 over them", async () => {
    await on(stateAt("list"), async (page) => {
      await page.setViewportSize({ width: 1440, height: 940 });
      await page.locator(".kit-plain-table tbody tr").first().waitFor();
      await settled(page);
      const rows = await boxesOf(page, ".kit-plain-table tbody tr");
      expect(rows.map(({ height }) => height)).toEqual(rows.map(() => 48));
      const [head] = await boxesOf(page, ".kit-plain-table thead tr");
      expect(head?.height).toBe(40);
      const [icon] = await boxesOf(page, ".kit-worker-icon");
      expect([icon?.width, icon?.height]).toEqual([32, 32]);
      const chips = await boxesOf(page, ".kit-worker-chip");
      expect(new Set(chips.map(({ height }) => height))).toEqual(new Set([24]));
    });
  });

  it("the list at 1440: a model's name is whole, and one that does not fit is whole in its tooltip", async () => {
    await on(stateAt("list"), async (page) => {
      await page.setViewportSize({ width: 1440, height: 940 });
      await page.locator(".kit-plain-table tbody tr").first().waitFor();
      await settled(page);
      const shown = await models(page);
      expect(shown.map(({ text }) => text)).toContain("Opus 4.5");
      // The room is the worker's, whose description is read there.
      const [worker, model] = await boxesOf(page, ".kit-plain-table th");
      expect(worker?.width).toBeGreaterThan(2 * (model?.width ?? 0));
      expect(shown.map(({ more }) => more)).toEqual(shown.map(() => 0));
      // The table is no wider than its box for it, and neither a heading nor a number is cut.
      const wide = await page.evaluate<number[]>(
        "[...document.querySelectorAll('.kit-plain-box, .kit-plain-table th, .kit-plain-table td[data-side=end]')].map((e) => e.scrollWidth - e.clientWidth)",
      );
      expect(wide.filter((width) => width > 0)).toEqual([]);
    });
    await on(stateAt("long-names"), async (page) => {
      await page.setViewportSize({ width: 1440, height: 940 });
      await page.locator(".kit-plain-table tbody tr").first().waitFor();
      await settled(page);
      const [long, ...others] = await models(page);
      expect(long?.more).toBeGreaterThan(0);
      expect(long?.tip).toBe(long?.text);
      expect(long?.tip).toContain("with-a-name-that-does-not-fit");
      expect(others.map(({ more }) => more)).toEqual(others.map(() => 0));
    });
  });

  it("each harness is its mark alone, in the middle of its column, and OpenCode's is the file for the scheme at 16 by 20 (AC3)", async () => {
    await on(stateAt("list"), (page) =>
      inEachScheme(page, async (colorScheme) => {
        await page.setViewportSize({ width: 1440, height: 940 });
        await page.locator(".kit-plain-table tbody tr").first().waitFor();
        await settled(page);
        // From the middle of the cell to the middle of what is in it.
        const aside = await page.evaluate<number[]>(
          `[...document.querySelectorAll('.kit-plain-table td:nth-child(3) .kit-agent-alone')].map((mark) => {
            const [a, b] = [mark, mark.closest('td')].map((e) => e.getBoundingClientRect());
            return Math.abs(a.x + a.width / 2 - b.x - b.width / 2);
          })`,
        );
        expect(aside.length).toBeGreaterThan(4);
        expect(Math.max(...aside)).toBeLessThanOrEqual(1);
        // Loaded, which the page's policy allows only from this server.
        const drawn = await page.evaluate<[string, string, number, number][]>(
          `[...document.querySelectorAll('.kit-plain-table .kit-agent-mark > img')]
            .filter((e) => e.checkVisibility() && e.naturalWidth > 0)
            .map((e) => [e.parentElement.dataset.mark, e.dataset.on ?? '', e.offsetWidth, e.offsetHeight])`,
        );
        const marks = new Set(drawn.map(([mark]) => mark));
        expect([...marks].toSorted()).toEqual([
          "antigravity",
          "gemini",
          "opencode",
        ]);
        expect(drawn.filter(([mark]) => mark === "opencode")).toEqual([
          ["opencode", colorScheme, 16, 20],
        ]);
        const mark = page.getByRole("img", { name: "OpenCode" });
        await mark.hover();
        await expect
          .poll(() => page.getByRole("tooltip").innerText())
          .toBe("OpenCode");
        await page.screenshot({
          path: join(SHOTS, `next-workers-harness-${colorScheme}.png`),
        });
        await page.mouse.move(0, 0);
      }),
    );
  });

  it("one worker at 1440: an icon of 48, rows of 40 and of 45, two columns", async () => {
    await on(stateAt("worker"), async (page) => {
      await page.setViewportSize({ width: 1440, height: 1400 });
      await page.locator(".kit-worker-config-row").first().waitFor();
      await settled(page);
      const [icon] = await boxesOf(page, ".kit-worker-icon");
      expect([icon?.width, icon?.height]).toEqual([48, 48]);
      const config = await boxesOf(page, ".kit-worker-config-row");
      expect(config.map(({ height }) => height)).toEqual(config.map(() => 40));
      const staffed = await boxesOf(page, ".kit-worker-staffed > li");
      expect(staffed.map(({ height }) => height)).toEqual(
        staffed.map(() => 45),
      );
      const tasks = await boxesOf(page, ".kit-worker-task");
      expect(tasks.map(({ height }) => height)).toEqual(tasks.map(() => 45));
      const [main, side] = await boxesOf(page, ".kit-worker-column");
      expect(main?.y).toBe(side?.y);
      expect((main?.width ?? 0) > (side?.width ?? 0)).toBe(true);
    });
  });

  it("narrow: the cards of one worker go under one another, and the table scrolls in its box", async () => {
    await on(stateAt("worker"), async (page) => {
      await page.setViewportSize({ width: 700, height: 1400 });
      await page.locator(".kit-worker-config-row").first().waitFor();
      await settled(page);
      const [main, side] = await boxesOf(page, ".kit-worker-column");
      expect((side?.y ?? 0) > (main?.y ?? 0)).toBe(true);
      expect((await wider(page)).filter((width) => width > 0)).toEqual([]);
    });
    await on(stateAt("list"), async (page) => {
      await page.setViewportSize({ width: 700, height: 1000 });
      await page.locator(".kit-plain-table tbody tr").first().waitFor();
      expect((await wider(page)).filter((width) => width > 0)).toEqual([]);
    });
  });
});

describe("a long worker name in the top bar", () => {
  it("narrow: the name is cut with an ellipsis and ends before the runner's state", async () => {
    await on(stateAt("worker-long"), async (page) => {
      await page.setViewportSize({ width: 700, height: 900 });
      await page.locator(".kit-worker-head-name").waitFor();
      await settled(page);
      const name = page.locator(
        '.shell-crumb[aria-current="page"] > span:first-child',
      );
      const cut = await name.evaluate((crumb) => {
        const style = crumb.ownerDocument.defaultView?.getComputedStyle(crumb);
        return {
          ellipsis: style?.textOverflow,
          hidden: style?.overflowX,
          more: crumb.scrollWidth - crumb.clientWidth,
          end: crumb.getBoundingClientRect().right,
        };
      });
      expect([cut.ellipsis, cut.hidden]).toEqual(["ellipsis", "hidden"]);
      expect(cut.more).toBeGreaterThan(0);
      const [runner] = await boxesOf(page, ".shell-runner");
      expect(cut.end).toBeLessThanOrEqual(runner?.x ?? 0);
      // The whole name is there for who points at it.
      await name.hover();
      const tip = page.getByRole("tooltip");
      await tip.waitFor();
      expect(await tip.innerText()).toContain("does not fit");
    });
  });
});

describe("one worker by the keyboard", () => {
  it("the arrow keys go through the tabs", async () => {
    await on(stateAt("worker"), async (page) => {
      await page.getByRole("tab", { name: "Overview" }).focus();
      await page.keyboard.press("ArrowRight");
      await page
        .getByRole("region", { name: "workers/implementer/worker.md" })
        .waitFor();
      await page.keyboard.press("ArrowRight");
      await page.getByRole("columnheader", { name: "Attempts" }).waitFor();
    });
  });
});

describe("over the real server and the fixture home", () => {
  it("counts the tasks each worker took a turn in, and what its own turns cost for each", async () => {
    const id = await writeWorkersHome(served());
    await on(`/${id}/workers`, async (page) => {
      const shown = async (worker: string) => {
        const cells = page
          .getByRole("row")
          .filter({ has: page.getByRole("link", { name: worker }) })
          .getByRole("cell");
        return [await cells.nth(4).innerText(), await cells.nth(6).innerText()];
      };
      // 7 + 1 + 1 + 3 = 12 over three tasks, 1.80 + 0.20 over two, and 3 × 0.20 over three.
      await expect.poll(() => shown("implementer")).toEqual(["3", "$4.00"]);
      expect(await shown("reviewer")).toEqual(["2", "$1.00"]);
      expect(await shown("reporter")).toEqual(["3", "$0.20"]);
      // It drives the tasks and no turn of it is recorded.
      expect(await shown("foreman")).toEqual(["No data", "No data"]);
    });
  });

  it("draws a worker's own picture as an image, and no script in it runs, also when it is opened by itself", async () => {
    const id = await writeWorkersHome(served());
    await on(`/${id}/workers`, async (page) => {
      const icon = page
        .getByRole("link", { name: /^Implementer/ })
        .locator("img");
      // Loaded, and as wide as the file says: not the mark of a broken image.
      await expect
        .poll(() =>
          page.evaluate<number>(
            `document.querySelector('[data-icon="own"]').naturalWidth`,
          ),
        )
        .toBe(16);
      const address = `${served().base}${await icon.getAttribute("src")}`;
      expect(address).toContain(`/api/factory/${id}/worker-icon?worker=`);
      const alone = await page.context().newPage();
      await alone.goto(address);
      const root = alone.locator("svg");
      expect(await root.locator("path").count()).toBe(1);
      expect(await root.getAttribute("data-ran")).toBeNull();
      await alone.close();
      await page.getByRole("link", { name: /^Implementer/ }).press("Enter");
      await page
        .getByRole("heading", { level: 1, name: "Implementer" })
        .waitFor();
      expect(await page.locator("dl").innerText()).toContain(
        "icon.svg, from its file",
      );
    });
  });

  it("holds at the width of a phone: nothing is wider than it, and each icon stands beside its name", async () => {
    for (const [state, size] of [
      ["list", 32],
      ["worker", 48],
    ] as const)
      await on(stateAt(state), (page) =>
        inEachScheme(page, async (colorScheme) => {
          await page.setViewportSize({ width: 390, height: 844 });
          await page.locator(".kit-worker-icon").first().waitFor();
          await settled(page);
          await page.screenshot({
            path: join(SHOTS, `next-workers-${state}-phone-${colorScheme}.png`),
          });
          const [icon] = await boxesOf(page, ".kit-worker-icon");
          expect([icon?.width, icon?.height]).toEqual([size, size]);
          expect((await wider(page)).filter((width) => width > 0)).toEqual([]);
          if (state !== "list") return;
          // The list too is whole: nothing of it is out of its box, and no part has to be scrolled to (AC7).
          const cells = await boxesOf(page, ".kit-plain-table td");
          expect(cells.length).toBe(7 * 7);
          expect(
            Math.max(...cells.map((one) => one.x + one.width)),
          ).toBeLessThan(390);
          const [table] = await page.evaluate<number[]>(
            "[...document.querySelectorAll('.kit-plain-box')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(table).toBe(0);
        }),
      );
  });

  it("lists the factory's workers, opens one, and names its tab in the address; its file is the listing's", async () => {
    await on(`/${factory("storefront")}/workers`, async (page) => {
      const main = page.locator("main");
      await main.locator(".kit-plain-table tbody tr").first().waitFor();
      expect(await main.innerText()).toMatch(/\d+ workers?/);
      expect(await main.getByRole("alert").count()).toBe(0);
      const first = main.locator(".kit-plain-table tbody tr a").first();
      const name = (await first.innerText()).trim();
      await first.click();
      await page.getByRole("heading", { level: 1, name }).waitFor();
      expect(new URL(page.url()).pathname).toContain("/workers/");
      await page.getByRole("tab", { name: "Definition" }).click();
      // A worker of the factory has its file in the listing, and its text is shown.
      await main.locator(".kit-code-line").first().waitFor();
      expect(new URL(page.url()).searchParams.get("tab")).toBe("definition");
      await page.getByRole("tab", { name: "Tasks" }).click();
      await expect
        .poll(() => new URL(page.url()).searchParams.get("tab"))
        .toBe("tasks");
    });
  });
});
