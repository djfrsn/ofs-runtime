// @module-tag ordinary
/**
 * The entries of a stage's conversation in a real browser: the forms of what came back, in light, in
 * dark and at the width of a phone; the icons at the end of a line under the pointer and by the
 * keyboard alone; a picture that a press makes larger; markup in a result, which does not run; and a
 * result of more than 500 KB, which does not hold the page. What each entry says:
 * `app/src/pages/task/talk.test.tsx`.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachLook, settled, style } from "./support.js";

const { on } = servedShell();

const HIGH = 2400;
const PICTURE = readFileSync(
  join(
    import.meta.dirname,
    "../../../app/src/kit/worker-icons/implementer.svg",
  ),
);

const open = (state: string, body: (page: Page) => Promise<void>) =>
  on(`/workbench/shell?state=task/${state}`, body, {
    before: async (page) => {
      await page.setViewportSize({ width: 1332, height: HIGH });
      // The made-up server answers in the page; a picture is asked for by its address.
      await page.route(/\/conversation\/e-[\w-]+\/\d+$/, (route) =>
        route.fulfill({ contentType: "image/svg+xml", body: PICTURE }),
      );
    },
  });

/** The line that says this: the innermost entry with the words. */
const entry = (page: Page, words: string): Locator =>
  page
    .locator(".ofs-entry")
    .filter({
      has: page.locator(":scope > .ofs-entry-top .ofs-entry-words", {
        hasText: words,
      }),
    })
    .last();
const line = (page: Page, words: string) =>
  entry(page, words).locator("> .ofs-entry-top > .ofs-entry-line");
const body = (page: Page, words: string) =>
  entry(page, words).locator("> .ofs-entry-body");

/** Opens the lines that the calls between two thoughts are. */
async function unfold(page: Page): Promise<void> {
  const lines = page.locator(".ofs-entry-line", {
    has: page.locator('[data-icon="stack"]'),
  });
  await lines.first().waitFor();
  for (const one of await lines.all()) await one.click();
}

async function shoot(page: Page, name: string): Promise<void> {
  mkdirSync(SHOTS, { recursive: true });
  await page
    .locator(".ofs-talk")
    .screenshot({ path: join(SHOTS, `next-conversation-${name}.png`) });
}

const sideways = (page: Page) =>
  page.evaluate<number>(
    "document.documentElement.scrollWidth - document.documentElement.clientWidth",
  );

const ROWS = [
  "Read 3 files",
  "Searched for pushOptIn",
  "Edited src/settings",
  "take screenshot",
  "list issues",
  "get issue",
  "Weather station",
  "Helper agent",
  "Not allowed",
];

describe("the entries of a conversation", () => {
  it("each open in its form, in light, in dark and on a phone, and nothing reaches past the page", async () => {
    await open("visit-talk-kinds", async (page) => {
      await line(page, "1 of 214 failed").waitFor();
      await shoot(page, "closed");
      await unfold(page);
      for (const words of ROWS) {
        await line(page, words).click();
        await body(page, words).waitFor();
      }
      const area = page.locator(".ofs-talk-area .ofs-window");
      await inEachLook(page, async (look, width) => {
        expect(await sideways(page)).toBe(0);
        // Of the conversation itself neither: what is wide scrolls in its own box.
        expect(await area.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(
          0,
        );
        for (const [part, top] of [
          ["start", 0],
          ["middle", 1000],
          ["later", 2000],
          ["end", 9999],
        ] as const) {
          await area.evaluate((e, to) => e.scrollTo(0, to), top);
          await settled(page);
          await shoot(page, `${look}-${width}-${part}`);
        }
      });
    });
  });

  it("a line under the pointer offers to open it and its JSON, in the place of its end", async () => {
    await open("visit-talk-kinds", async (page) => {
      await unfold(page);
      const row = entry(page, "Edited src/settings");
      const acts = row.locator("> .ofs-entry-top > .ofs-entry-acts");
      const opacity = () => style(acts, "opacity");
      expect(await opacity()).toBe("0");
      await line(page, "Edited src/settings").hover();
      expect(await opacity()).toBe("1");
      await acts.locator("[data-act=open]").click();
      await body(page, "Edited src/settings").waitFor();
      await acts.getByRole("button", { name: /^View JSON/ }).click();
      await expect
        .poll(() => body(page, "Edited src/settings").innerText())
        .toContain('"kind": "change"');
    });
  });

  it("the keyboard alone opens a line, comes to its JSON, and closes it", async () => {
    await open("visit-talk-kinds", async (page) => {
      await unfold(page);
      const words = "Searched for pushOptIn";
      await line(page, words).focus();
      await page.keyboard.press("Enter");
      await body(page, words).locator("mark").first().waitFor();
      await page.keyboard.press("Tab");
      const json = entry(page, words).getByRole("button", {
        name: /^View JSON/,
      });
      expect(
        await json.evaluate((e) => e === e.ownerDocument.activeElement),
      ).toBe(true);
      expect(
        await style(
          entry(page, words).locator("> .ofs-entry-top > .ofs-entry-acts"),
          "opacity",
        ),
      ).toBe("1");
      await page.keyboard.press("Space");
      await body(page, words).getByRole("group", { name: "JSON" }).waitFor();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Enter");
      await body(page, words).locator("mark").first().waitFor();
      await page.keyboard.press("Enter");
      await expect.poll(() => body(page, words).count()).toBe(0);
    });
  });

  it("a picture grows with a press, and markup in a result stays text", async () => {
    await open("visit-talk-kinds", async (page) => {
      await unfold(page);
      await line(page, "take screenshot").click();
      const picture = page.getByRole("button", { name: /^Larger/ });
      await picture.locator("img").waitFor();
      expect(await picture.getAttribute("aria-pressed")).toBe("false");
      await picture.click();
      expect(await picture.getAttribute("aria-pressed")).toBe("true");
      await line(page, "Weather station").click();
      await expect
        .poll(() => body(page, "Weather station").innerText())
        .toContain("<script>window.reached = true</script>");
      expect(await page.evaluate("window.reached")).toBeUndefined();
    });
  });

  it("a result of more than 500 KB opens to a few of its lines, and the rest at a press", async () => {
    await open("visit-talk-kinds", async (page) => {
      const words = "Ran cat day.log";
      await line(page, words).click();
      const more = body(page, words).getByRole("button", {
        name: "8,984 more lines",
      });
      await more.waitFor();
      const parts = () =>
        body(page, words).evaluate((e) => e.querySelectorAll("*").length);
      expect(await parts()).toBeLessThan(60);
      await more.click();
      await body(page, words).locator("pre").waitFor();
      // All of it is one text: no element for each line.
      expect(await parts()).toBeLessThan(60);
    });
  });

  it("a command that writes is blue and shows its newest lines", async () => {
    await open("visit-talk-writes", async (page) => {
      const words = "Running npx playwright test";
      await body(page, words).waitFor();
      expect(await body(page, words).innerText()).toContain(
        "stays behind its flag",
      );
      await shoot(page, "running");
    });
  });
});

describe("the thoughts of a conversation", () => {
  it("a thought is open text that stops after seven lines, the newest in view while the agent is at it", async () => {
    await open("visit-talk-thinks", async (page) => {
      const now = page.locator('.ofs-thought[data-now="true"]');
      const box = now.locator(".ofs-thought-box");
      await now.getByRole("button", { name: "Show all" }).waitFor();
      const top = (part: string) =>
        now.locator(part).evaluate((e) => e.getBoundingClientRect().top);
      const area = page.locator(".ofs-talk-area .ofs-window");
      await inEachLook(page, async (look, width) => {
        expect(await sideways(page)).toBe(0);
        expect(await area.evaluate((e) => e.scrollWidth - e.clientWidth)).toBe(
          0,
        );
        expect(await box.evaluate((e) => e.clientHeight)).toBe(168);
        // Its end is in view, not its beginning.
        const under = () =>
          box.evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop);
        await expect.poll(under).toBeLessThanOrEqual(1);
        // Beside the words where there is room, and over them where there is not.
        const above =
          (await top(".ofs-thought-box")) - (await top(".ofs-thought-time"));
        if (look === "narrow") expect(above).toBeGreaterThan(20);
        else expect(Math.abs(above)).toBeLessThan(4);
        // The way to the JSON takes the place of the time only where it has none of its own.
        await now.locator(".ofs-thought-more").focus();
        expect(await style(now.locator(".ofs-thought-act"), "opacity")).toBe(
          "1",
        );
        expect(await style(now.locator(".ofs-thought-time"), "opacity")).toBe(
          look === "narrow" ? "1" : "0",
        );
        await shoot(page, `thinks-${look}-${width}`);
      });
    });
  });

  it("the keyboard alone opens a long thought, closes it, and comes to its JSON", async () => {
    await open("visit-talk-thinks", async (page) => {
      const now = page.locator('.ofs-thought[data-now="true"]');
      const more = now.locator(".ofs-thought-more");
      await more.focus();
      await page.keyboard.press("Enter");
      const box = now.locator(".ofs-thought-box");
      const high = () => box.evaluate((e) => e.clientHeight);
      await expect.poll(high).toBeGreaterThan(218);
      expect(await more.innerText()).toBe("Show less");
      await page.keyboard.press("Enter");
      await expect.poll(high).toBe(168);
      await page.keyboard.press("Tab");
      const json = now.getByRole("button", { name: "View JSON: Thought" });
      expect(
        await json.evaluate((e) => e === e.ownerDocument.activeElement),
      ).toBe(true);
      expect(await style(now.locator(".ofs-thought-act"), "opacity")).toBe("1");
      await page.keyboard.press("Space");
      await now.getByRole("group", { name: "JSON" }).waitFor();
    });
  });
});
