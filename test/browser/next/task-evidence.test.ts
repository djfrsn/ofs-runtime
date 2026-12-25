/**
 * The Evidence view of a task's page in a real browser: the proofs, the decisions and the
 * comparison of the log, each state over the made-up server (`/workbench/shell?state=task/<id>`)
 * in light and in dark, where axe finds nothing and nothing is wider than it is seen; that what a
 * proof wrote is shown as text; that asking for the comparison again moves nothing; and, over the
 * fixture home, that the output of a proof is read through the text route and the sheet is linked.
 * Every test ends by checking that the policy was not violated and that every request was a GET
 * (`shell-support.ts`).
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { taskId } from "./fixture.js";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { settled, style } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  [
    "evidence-proofs",
    /2 test proofs · 1 screenshot · 3 of 3 criteria proven[\s\S]*Log verified/,
  ],
  [
    "evidence-lacking",
    /Not collected yet[\s\S]*The plan proves nothing for “The old index is deleted/,
  ],
  ["evidence-decisions", /3 recorded · 2 in force[\s\S]*Log verified/],
  ["evidence-differs", /Log differs[\s\S]*2 differences/],
  ["evidence-old-server", /This server does not compare/],
  ["evidence-proofs-long", /Log differs/],
];

async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

/** The parts of the kit the view is made of. */
const PARTS =
  ".ofs-proofs-heading, .ofs-proofs, .ofs-proofs-row, .ofs-acceptance, .ofs-integrity, .ofs-integrity-head, .ofs-integrity-head button, .ofs-integrity-foot, .ofs-composer";

type Box = Record<"x" | "y" | "width" | "height", number>;

const boxesOf = (page: Page, selector: string) =>
  page.evaluate<Box[]>(
    `[...document.querySelectorAll('${selector}')].map((e) => {
      const { x, y, width, height } = e.getBoundingClientRect();
      return { x, y, width, height };
    })`,
  );

const opened = async (
  page: Page,
  words: RegExp,
  rest: Parameters<typeof settled>[1] = {},
) => {
  await page.setViewportSize({ width: 1332, height: 2300 });
  await expect
    .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
    .toMatch(words);
  // The letters of code come with their own font: a box is measured once it is there.
  await page.evaluate("document.fonts.ready.then(() => true)");
  await settled(page, rest);
};

describe("every state of a task's evidence", () => {
  for (const colorScheme of ["light", "dark"] as const)
    it.each(STATES)(
      `%s (${colorScheme}): it says so, axe finds nothing, and nothing is wider than it is seen`,
      async (state, words) => {
        await on(
          `/workbench/shell?state=task/${state}`,
          async (page) => {
            await opened(page, words);
            // Everything that opens is open when it is looked at.
            for (const output of await page
              .getByRole("button", { name: /^Output/ })
              .all())
              await output.click();
            await page.locator(".ofs-integrity-foot > summary").click();
            await settled(page);
            mkdirSync(SHOTS, { recursive: true });
            await page.screenshot({
              path: join(SHOTS, `next-task-${state}-${colorScheme}.png`),
            });
            expect(await axeFinds(page)).toEqual([]);
            const wider = await page.evaluate<number[]>(
              "[document.documentElement, ...document.querySelectorAll('main, .ofs-record-page, .ofs-proofs-section, .ofs-proofs, .ofs-proofs-row, .ofs-proofs-flag, .ofs-proofs-file, .ofs-integrity')].map((e) => e.scrollWidth - e.clientWidth)",
            );
            expect(wider.filter((width) => width > 0)).toEqual([]);
            // Nothing says "run" for a task.
            expect(await page.locator("main").innerText()).not.toMatch(
              /\b(?<!has )runs?\b(?! again)/,
            );
          },
          { colorScheme },
        );
      },
    );
});

describe("the proofs", () => {
  it("the heading, the lead and a row have the design's sizes", async () => {
    await on("/workbench/shell?state=task/evidence-proofs", async (page) => {
      await opened(page, /Red → green/);
      const title = page.locator(".ofs-proofs-heading > h2").first();
      expect(await style(title, "font-size")).toBe("15px");
      expect(await style(title, "font-weight")).toBe("650");
      const pill = page.locator(".ofs-proofs-pill").first();
      expect(await pill.evaluate((e) => e.getBoundingClientRect().height)).toBe(
        20,
      );
      expect(await style(pill, "font-size")).toBe("11.5px");
      const name = page.locator(".ofs-proofs-name").first();
      expect(await style(name, "font-size")).toBe("12.5px");
      const tile = page.locator(".ofs-integrity-tile");
      expect(await boxesOf(page, ".ofs-integrity-tile")).toMatchObject([
        { width: 36, height: 36 },
      ]);
      expect(await style(tile, "border-radius")).toBe("9px");
      // The note of the heading ends where the card ends.
      const [note] = await boxesOf(page, ".ofs-proofs-heading > span");
      const [card] = await boxesOf(page, ".ofs-proofs");
      expect((note?.x ?? 0) + (note?.width ?? 0)).toBeCloseTo(
        (card?.x ?? 0) + (card?.width ?? 0),
        0,
      );
    });
  });

  it("Output opens what the proof wrote as text, markup and all, and closes again; nothing over it moves", async () => {
    await on("/workbench/shell?state=task/evidence-proofs", async (page) => {
      await opened(page, /Red → green/);
      const output = page.getByRole("button", {
        name: /^Output of the proof of: Given the job fails half way/,
      });
      // The heading and the two rows down to the one that opens.
      const over = async () =>
        (await boxesOf(page, ".ofs-proofs-heading, .ofs-proofs-name")).slice(
          0,
          3,
        );
      const before = await over();
      const all = await boxesOf(page, PARTS);
      await output.click();
      const text = page.locator(".ofs-proofs-text > pre");
      await expect.poll(() => text.count()).toBe(2);
      await expect
        .poll(() => text.first().innerText())
        .toContain("<script>document.title = 'ran'</script>");
      expect(await page.title()).not.toBe("ran");
      expect(await page.locator(".ofs-proofs script").count()).toBe(0);
      expect(await over()).toEqual(before);
      await output.click();
      await expect.poll(() => text.count()).toBe(0);
      expect(await boxesOf(page, PARTS)).toEqual(all);
    });
  });
});

describe("the comparison of the log", () => {
  it.each(["evidence-proofs", "evidence-differs", "evidence-old-server"])(
    "%s: Verify again asks once more, and no box moves while it reads or after",
    async (state) => {
      await on(`/workbench/shell?state=task/${state}`, async (page) => {
        await opened(page, /Last check:/);
        const before = await boxesOf(page, PARTS);
        expect(before.length).toBeGreaterThan(5);
        const said = await page.locator(".ofs-integrity").innerText();
        await page.getByRole("button", { name: /Verify again/ }).click();
        expect(await boxesOf(page, PARTS)).toEqual(before);
        await settled(page);
        expect(await boxesOf(page, PARTS)).toEqual(before);
        expect(await page.locator(".ofs-integrity").innerText()).toBe(said);
      });
    },
  );

  it("the differences are listed where Last check opens", async () => {
    await on("/workbench/shell?state=task/evidence-differs", async (page) => {
      await opened(page, /Log differs/);
      const list = page.locator(".ofs-integrity-foot li");
      expect(await list.first().isVisible()).toBe(false);
      await page.locator(".ofs-integrity-foot > summary").click();
      expect(await list.allInnerTexts()).toEqual([
        "statusthe log says completed, the table says running",
        "visitsreview: the log has 2 visits, the table 1",
      ]);
    });
  });
});

describe("over the fixture home", () => {
  it("the card of the comparison is drawn before the server answers, and the answer moves no box", async () => {
    const id = taskId(served(), "proof");
    // The server's answer is held back until the card was measured without it.
    const release: (() => void)[] = [];
    const held = new Promise<void>((resolve) => {
      release.push(resolve);
    });
    await on(
      `/${factory("docs-site")}/tasks/${id}?view=evidence`,
      async (page) => {
        // The one read that is under way is the one held back here: it is not waited for.
        await opened(page, /Comparing the log[\s\S]*Last check: not yet/, {
          reading: true,
        });
        const before = await boxesOf(page, PARTS);
        expect(before.length).toBeGreaterThan(5);
        for (const answer of release) answer();
        await opened(page, /Log verified[\s\S]*Last check: 0 differences/);
        expect(await boxesOf(page, PARTS)).toEqual(before);
      },
      {
        before: async (page) => {
          await page.route(`**/api/task/${id}/verify`, async (route) => {
            await held;
            await route.continue();
          });
        },
      },
    );
  });

  it("the task with proofs: the server compares its log, the output of a proof is read through the text route, and the sheet is linked", async () => {
    const id = taskId(served(), "proof");
    await on(
      `/${factory("docs-site")}/tasks/${id}?view=evidence`,
      async (page) => {
        const asked: string[] = [];
        page.on("request", (request) =>
          asked.push(new URL(request.url()).pathname),
        );
        await opened(page, /Proofs[\s\S]*Log verified[\s\S]*0 differences/);
        const sheet = page.getByRole("link", {
          name: /Open the evidence sheet/,
        });
        expect(await sheet.getAttribute("href")).toBe(`/api/task/${id}/sheet`);
        expect(await sheet.getAttribute("rel")).toBe("noopener noreferrer");
        expect(await sheet.getAttribute("target")).toBe("_blank");
        const before = await boxesOf(page, PARTS);
        await page.getByRole("button", { name: /Verify again/ }).click();
        await settled(page);
        expect(await boxesOf(page, PARTS)).toEqual(before);
        await page
          .getByRole("button", { name: /^Output/ })
          .first()
          .click();
        // The fixture's test writes nothing: the text is read, and the page says what it found.
        await expect
          .poll(() => page.locator(".ofs-proofs-text").allInnerTexts())
          .toEqual([
            "base · sh tests/limits.test.sh\n\nIt wrote nothing.",
            "head · sh tests/limits.test.sh\n\nIt wrote nothing.",
          ]);
        expect(
          asked.filter((path) => path.startsWith(`/api/task/${id}/text/`))
            .length,
        ).toBeGreaterThan(0);
        await page.screenshot({
          path: join(SHOTS, "next-task-evidence-fixture.png"),
        });
      },
    );
  });
});
