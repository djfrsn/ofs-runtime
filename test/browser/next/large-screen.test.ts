// @module-tag ordinary
/**
 * The control room on a large screen, in a real browser: a page with a greatest width stands in the
 * middle of the room beside the sidebar, also when the sidebar folds and when a scrollbar comes; and
 * an HTML document of a task fills the page and is put back with what was done in it. Pictures at
 * four widths go to `test-output/ui-screenshots`.
 */
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { attachDocument, sendMessage } from "./document-support.js";
import { taskId } from "./fixture.js";
import { boxOf, servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const { on: onPage, served, factory } = servedShell();

/** Opens an address in a window that is wide from the start. */
const on = (
  address: string,
  body: (page: Page) => Promise<void>,
  size = WIDE,
) => onPage(address, body, { before: (page) => page.setViewportSize(size) });

const WIDE = { width: 2000, height: 1100 };

const WIDTHS = [1280, 1600, 2000, 2560];

async function shoot(page: Page, name: string) {
  mkdirSync(SHOTS, { recursive: true });
  await inEachScheme(page, async (scheme) => {
    await settled(page);
    await page.screenshot({
      path: join(SHOTS, `next-large-${name}-${scheme}.png`),
    });
  });
  await page.emulateMedia({ colorScheme: "light" });
}

interface Room {
  /** From the start of the room to the page, and from the page to its end. */
  before: number;
  after: number;
  width: number;
}

/** Where a part stands in the page area, whose own room at its sides is left out. */
const roomOf = (page: Page, first: string, last = first) =>
  page.evaluate<Room>(`(() => {
    const area = document.querySelector('#page');
    const { paddingLeft, paddingRight } = getComputedStyle(area);
    const start = area.getBoundingClientRect().left + area.clientLeft + parseFloat(paddingLeft);
    const end = start + area.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
    const from = document.querySelector('${first}').getBoundingClientRect().left;
    const to = document.querySelector('${last}').getBoundingClientRect().right;
    return { before: from - start, after: end - to, width: to - from };
  })()`);

/** The pages that have a greatest width, by their first and their last column. */
const PAGES = [
  {
    name: "task",
    path: "/workbench/shell?state=task/window-rounds",
    first: ".ofs-record-page-main",
    last: ".ofs-side-card",
    width: 1168,
  },
  {
    name: "stage",
    path: "/workbench/shell?state=task/visit",
    first: ".ofs-record-page-main",
    last: ".ofs-record-page-side",
    width: 1172,
  },
  {
    name: "settings",
    path: "/workbench/shell?state=settings/machine",
    first: ".ofs-set-main",
    last: ".ofs-set-nav",
    width: 952,
  },
  {
    name: "new-task",
    path: "/workbench/shell?state=new-task/empty",
    first: ".kit-stage-column",
    last: ".kit-stage-column",
    width: 680,
  },
];

function expectMiddle({ before, after }: Room) {
  expect(before).toBeGreaterThan(0);
  expect(Math.abs(before - after)).toBeLessThanOrEqual(1);
}

const wider = (page: Page) =>
  page.evaluate<number>(
    "((area) => area.scrollWidth - area.clientWidth)(document.querySelector('#page'))",
  );

describe("a page in a wide window", () => {
  it.each(PAGES)(
    "$name stands in the middle at its greatest width, also when the sidebar folds",
    async ({ name, path, first, last, width }) => {
      await on(path, async (page) => {
        await page.locator(first).waitFor();
        await settled(page);
        for (const window of [1600, 2000, 2560]) {
          await page.setViewportSize({ width: window, height: 1100 });
          await settled(page);
          const room = await roomOf(page, first, last);
          expect(Math.round(room.width)).toBe(width);
          expectMiddle(room);
          expect(await wider(page)).toBe(0);
        }
        await page.setViewportSize({ width: 2000, height: 1100 });
        await page
          .getByRole("button", { name: "Collapse the sidebar" })
          .click();
        await settled(page);
        const folded = await roomOf(page, first, last);
        expect(Math.round(folded.width)).toBe(width);
        expectMiddle(folded);
        await page.getByRole("button", { name: "Expand the sidebar" }).click();
        for (const window of WIDTHS) {
          await page.setViewportSize({ width: window, height: 1100 });
          await shoot(page, `${name}-${window}`);
        }
      });
    },
  );

  it("the request, the timeline and the message box of a task stay in one line", async () => {
    await on(PAGES[0]?.path ?? "", async (page) => {
      await page.locator(".ofs-composer").waitFor();
      await settled(page);
      const parts = [".ofs-request-line", ".kit-tabs", ".ofs-composer"];
      const boxes = await Promise.all(parts.map((part) => boxOf(page, part)));
      const [request] = boxes;
      for (const box of boxes) {
        expect(box.x).toBeCloseTo(request?.x ?? 0, 0);
        expect(box.width).toBeCloseTo(request?.width ?? 0, 0);
      }
    });
  });

  it("the line of the settings' tabs and the strip over a task still run from edge to edge", async () => {
    for (const [path, part] of [
      ["/workbench/shell?state=settings/machine", ".kit-tabs"],
      ["/workbench/shell?state=task/paused", ".ofs-record-page-strip"],
    ] as const)
      await on(path, async (page) => {
        await page.locator(part).first().waitFor();
        await settled(page);
        const line = await page.locator(part).first().boundingBox();
        const area = await boxOf(page, "#page");
        // From the hairline of the sidebar to a scrollbar, where there is one.
        const room = await page
          .locator("#page")
          .evaluate((one) => one.clientWidth);
        expect(line?.x).toBeCloseTo(area.x + 1, 0);
        expect(line?.width).toBeCloseTo(room, 0);
        expect(await wider(page)).toBe(0);
        await shoot(page, part.replace(/\W+/g, "-").slice(1));
      });
  });

  it("the blueprint and the board fill the room", async () => {
    const at = `/${factory("storefront")}`;
    for (const [path, part] of [
      [`${at}/blueprint`, ".shell-fill"],
      [`${at}/tasks`, "#page > *"],
    ] as const)
      await on(path, async (page) => {
        await page.locator(part).first().waitFor();
        await settled(page);
        const { before, after } = await roomOf(page, part);
        expect([Math.round(before), Math.round(after)]).toEqual([0, 0]);
      });
  });

  it.each(PAGES)(
    "$name does not move when a scrollbar comes",
    async ({ path, first, last, width }) => {
      await on(path, async (page) => {
        await page.locator(first).waitFor();
        await settled(page);
        const start = async () => (await boxOf(page, first)).x;
        const area = page.locator("#page");
        const inner = () => area.evaluate((one) => one.clientWidth);
        for (const window of [1600, 2000, 2560]) {
          await page.setViewportSize({ width: window, height: 1100 });
          await settled(page);
          const [was, whole] = [await start(), await inner()];
          // This browser draws no scrollbars; what it keeps for one takes the same room.
          await area.evaluate((one) => {
            one.style.scrollbarGutter = "stable";
          });
          expect(await inner()).toBeLessThan(whole);
          expect(await start()).toBeCloseTo(was, 1);
          expect(Math.round((await roomOf(page, first, last)).width)).toBe(
            width,
          );
          expect(await wider(page)).toBe(0);
          await area.evaluate((one) => {
            one.style.scrollbarGutter = "";
          });
        }
      });
    },
  );
});

/** Says its own width, has a field to type in, and is longer than any window. */
const DOCUMENT = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Notices</title>
<style>body{margin:0;font:16px/1.5 sans-serif}p{height:40px;margin:0}</style></head>
<body><label>Name <input id="name"></label><b id="wide"></b><b id="loads"></b>
${Array.from({ length: 100 }, (_, at) => `<p>Line ${at}</p>`).join("\n")}
<script>
const say = () => { document.getElementById("wide").textContent = String(innerWidth); };
addEventListener("resize", say);
say();
</script></body></html>`;

const FRAME = "iframe.ofs-documents-frame";
const inside = (page: Page) => page.frameLocator(FRAME);
const expand = (page: Page) =>
  page.getByRole("button", { name: /^Expand\s*: notices\.html/ });
const shrink = (page: Page) =>
  page.getByRole("button", { name: /^Shrink\s*: notices\.html/ });
const size = (page: Page) => page.locator(".ofs-documents-size").innerText();
const laidOut = (page: Page) => inside(page).locator("#wide").innerText();

/** Opens the document in a window of this size. */
async function opened(
  width: number,
  height: number,
  body: (page: Page) => Promise<void>,
  task = "completed",
) {
  const id = taskId(served(), task);
  attachDocument(served(), factory("storefront"), id, {
    name: "notices.html",
    content: DOCUMENT,
  });
  await on(
    `/${factory("storefront")}/tasks/${id}?view=documents&doc=notices.html`,
    async (page) => {
      await inside(page).locator("#name").waitFor();
      await settled(page);
      await body(page);
    },
    { width, height },
  );
}

/** The boxes of what is around the document, and how far each part is scrolled. */
const around = (page: Page) =>
  page.evaluate<string[]>(
    "[...document.querySelectorAll('#page, #page .ofs-window, .ofs-record-page-head, .ofs-record-page-side, .ofs-side-card, .ofs-documents-shown')].map((e) => { const { x, y, width, height } = e.getBoundingClientRect(); return [e.className, x, y, width, height, e.scrollTop].join(' '); })",
  );

describe("a document that fills the page", () => {
  it.each([
    [1280, /^1280 px · 7\d%$/],
    [1600, /^1280 px · 9\d%$/],
    [2000, /^1638 px$/],
    [2560, /^2198 px$/],
  ])(
    "at %i pixels it fills the area beside the sidebar and says its size",
    async (width, said) => {
      await opened(width, 1000, async (page) => {
        await shoot(page, `document-${width}`);
        await expand(page).click();
        await settled(page);
        const area = await boxOf(page, "#page");
        expect([area.x, area.y]).toEqual([272, 60]);
        const shown = await boxOf(page, ".ofs-documents-shown");
        const strip = await boxOf(page, ".ofs-documents-strip");
        expect(shown.x - area.x).toBe(20);
        expect(shown.y - area.y).toBe(12);
        expect(area.height - shown.height).toBe(24);
        expect(strip.x + strip.width).toBe(width - 12);
        expect(strip.x - shown.x - shown.width).toBe(12);
        expect(await size(page)).toMatch(said);
        // What it says is so: the width it is laid out at, and the width it is drawn at.
        const [pixels = "", percent = "100"] =
          (await size(page)).match(/\d+/g) ?? [];
        expect(await laidOut(page)).toBe(pixels);
        const frame = await boxOf(page, FRAME);
        expect(frame.width).toBeCloseTo(shown.width - 2, 0);
        expect(Math.round((frame.width / Number(pixels)) * 100)).toBe(
          Number(percent),
        );
        // It ends where its card ends, and nothing of the page is wider or scrolls.
        expect(frame.y + frame.height).toBeCloseTo(
          shown.y + shown.height - 1,
          0,
        );
        expect(await wider(page)).toBe(0);
        expect(await page.locator(".ofs-record-page-side").isVisible()).toBe(
          false,
        );
        await shoot(page, `expanded-${width}`);
        for (const [name, pixelsOf] of [
          ["Tablet", 768],
          ["Phone", 340],
        ] as const) {
          await page.getByRole("button", { name, exact: true }).click();
          await settled(page);
          expect(await size(page)).toBe(`${pixelsOf} px`);
          expect(await laidOut(page)).toBe(String(pixelsOf));
          await shoot(page, `expanded-${name.toLowerCase()}-${width}`);
        }
      });
    },
  );

  it("keeps what was typed and scrolled in it, and is asked for once", async () => {
    await opened(2000, 1000, async (page) => {
      let asked = 0;
      page.on("request", (request) => {
        if (/\/document\/notices\.html/.test(request.url())) asked += 1;
      });
      const name = inside(page).locator("#name");
      const line = () =>
        inside(page)
          .locator("html")
          .evaluate((html) => html.scrollTop);
      await name.fill("typed before");
      await inside(page)
        .locator("html")
        .evaluate((html) => {
          html.scrollTop = 1200;
        });
      await expand(page).click();
      await settled(page);
      expect(await name.inputValue()).toBe("typed before");
      expect(await line()).toBe(1200);
      await name.fill("typed after");
      await inside(page)
        .locator("html")
        .evaluate((html) => {
          html.scrollTop = 1600;
        });
      await shrink(page).click();
      await settled(page);
      expect(await name.inputValue()).toBe("typed after");
      expect(await line()).toBe(1600);
      expect(asked).toBe(0);
    });
  });

  it("Escape and the button put it back: the page stands where it stood, with the focus on Expand", async () => {
    // Low, so that the window the document is in, and the facts beside it, scroll.
    await opened(1400, 620, async (page) => {
      await page.evaluate(
        "for (const e of document.querySelectorAll('#page .ofs-window, .ofs-record-page-side')) e.scrollTop = 40",
      );
      // Where the focus brings the page is where it stands.
      await expand(page).focus();
      await settled(page);
      const was = await around(page);
      expect(was.filter((one) => one.endsWith(" 40"))).not.toEqual([]);
      const back = async () => {
        await settled(page);
        expect(await around(page)).toEqual(was);
        const focused = await expand(page).evaluate(
          (button) => button === button.ownerDocument.activeElement,
        );
        expect(focused).toBe(true);
      };
      await page.keyboard.press("Enter");
      await settled(page);
      expect(await shrink(page).isVisible()).toBe(true);
      await page.keyboard.press("Escape");
      await back();
      // The focus is nowhere: the page has the key all the same.
      await page.keyboard.press("Enter");
      await page.evaluate("document.activeElement.blur()");
      await page.keyboard.press("Escape");
      await back();
      // A list that is open has the first Escape.
      await page.keyboard.press("Enter");
      await page.getByRole("button", { name: /versions of notices/ }).click();
      await page.getByRole("menu").waitFor();
      await page.keyboard.press("Escape");
      await expect.poll(() => page.getByRole("menu").count()).toBe(0);
      expect(await shrink(page).isVisible()).toBe(true);
      // From inside the document its button is the way back.
      await inside(page).locator("#name").click();
      await shrink(page).click();
      await back();
    });
  });
});

describe("a document that fills the page, with more on the page or in it", () => {
  it("fills the area also while a message to a worker is on its way", async () => {
    sendMessage(served(), factory("storefront"), taskId(served(), "running"), {
      to: "implementer",
      text: "Keep the old names.",
    });
    await opened(
      2000,
      1000,
      async (page) => {
        const messages = page.getByRole("region", {
          name: "Messages on their way",
        });
        await messages.waitFor();
        await expand(page).click();
        await settled(page);
        expect(await messages.isVisible()).toBe(false);
        const area = await boxOf(page, "#page");
        const shown = await boxOf(page, ".ofs-documents-shown");
        expect(area.height - shown.height).toBe(24);
        await page.keyboard.press("Escape");
        await messages.waitFor();
      },
      "running",
    );
  });

  it("its source stands where it was scrolled to, unless the reader scrolled on", async () => {
    // High enough that the box is higher once it fills the page.
    await opened(2000, 1400, async (page) => {
      await page.getByRole("button", { name: "Source", exact: true }).click();
      const source = page.locator(".ofs-documents-text");
      await source.getByText("Line 99").waitFor();
      await settled(page);
      const line = () => source.evaluate((box) => box.scrollTop);
      const scroll = (to: number) =>
        source.evaluate((box, top) => {
          box.scrollTop = top;
        }, to);
      await scroll(100_000);
      const end = await line();
      await expand(page).click();
      await settled(page);
      expect(await line()).toBeLessThan(end);
      await page.keyboard.press("Escape");
      await settled(page);
      expect(await line()).toBe(end);
      await expand(page).click();
      await settled(page);
      await scroll(300);
      await page.keyboard.press("Escape");
      await settled(page);
      expect(await line()).toBe(300);
    });
  });
});

describe("leaving a document that fills the page, and those that cannot fill it", () => {
  it("the marks of the strip lead back to the timeline and to the panel", async () => {
    await opened(2000, 1000, async (page) => {
      const focused = () =>
        page.evaluate<string>("document.activeElement.textContent");
      for (const name of ["Metadata", "Artifacts"]) {
        await expand(page).click();
        await page
          .locator(".ofs-documents-strip")
          .getByRole("button", { name })
          .click();
        await settled(page);
        expect(await focused()).toBe(name);
        const tab = page.getByRole("tab", { name });
        expect(await tab.getAttribute("aria-selected")).toBe("true");
        expect(await page.locator(FRAME).isVisible()).toBe(true);
      }
      await expand(page).click();
      await page
        .locator(".ofs-documents-strip")
        .getByRole("button", { name: "Timeline" })
        .click();
      await settled(page);
      expect(await focused()).toBe("Timeline");
      expect(await page.locator(FRAME).count()).toBe(0);
    });
  });

  it("is not offered on a phone, nor for a document of another kind", async () => {
    await opened(390, 844, async (page) => {
      expect(await expand(page).count()).toBe(0);
      expect(
        await page.getByRole("link", { name: /^Open in new tab/ }).isVisible(),
      ).toBe(true);
    });
    await on("/workbench/shell?state=task/documents-text", async (page) => {
      await page.locator(".ofs-documents-text").waitFor();
      expect(
        await page.getByRole("button", { name: /^Expand\s*:/ }).count(),
      ).toBe(0);
    });
  });
});
