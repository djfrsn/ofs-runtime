/**
 * The Documents view of a task in a real browser: each state over the made-up server in light and
 * in dark, where axe finds nothing; and over the fixture home, that an HTML document stands in a
 * frame with an empty `sandbox`, from an address the server answers under the document's own
 * policy, so nothing of it runs with the page's origin. Every test ends by checking that the
 * policy was not violated and that every request was a GET (`shell-support.ts`).
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { taskId } from "../app/support-tasks.js";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on, served, factory } = servedShell();

/** Written out here and not read from the app, so a state that is lost there is missed here. */
const STATES: [state: string, words: RegExp][] = [
  ["documents", /notes\.md\s+Markdown · version 1/],
  ["documents-text", /# Notes for the nightly index/],
  ["documents-none", /No document is attached to this task\./],
  ["documents-unread", /This document cannot be read\./],
  ["documents-long", /3\.2 MB/],
];

async function axeFinds(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
}

describe("the documents of a task", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and nothing is wider than it is seen",
    async (state, words) => {
      await on(`/workbench/shell?state=task/${state}`, (page) =>
        inEachScheme(page, async (colorScheme) => {
          await page.setViewportSize({ width: 1332, height: 1900 });
          await expect
            .poll(() => page.locator("main").innerText(), { timeout: 10_000 })
            .toMatch(words);
          await settled(page);
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: join(SHOTS, `next-task-${state}-${colorScheme}.png`),
          });
          expect(await axeFinds(page)).toEqual([]);
          const wider = await page.evaluate<number[]>(
            "[document.documentElement, ...document.querySelectorAll('main, .ofs-record-page, .ofs-documents, .ofs-documents-shown')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(wider.filter((width) => width > 0)).toEqual([]);
          // The one that is shown takes the whole width the list leaves.
          const unused = await page.evaluate<number[]>(
            "[...document.querySelectorAll('.ofs-documents-shown')].map((e) => Math.round(e.parentElement.getBoundingClientRect().right - e.getBoundingClientRect().right))",
          );
          expect(unused.filter((width) => width !== 0)).toEqual([]);
        }),
      );
    },
  );

  it("a text document is text: what looks like a script in it is written, and nothing of it is an element", async () => {
    await on("/workbench/shell?state=task/documents-text", async (page) => {
      const text = page.locator(".ofs-documents-text");
      await text.waitFor();
      expect(await text.innerText()).toContain(
        '<script>document.title = "a script in a text document"</script>',
      );
      expect(await text.locator("*").count()).toBe(0);
      expect(await page.title()).not.toContain("a script in a text document");
    });
  });
});

describe("over the fixture home", () => {
  it("an HTML document is framed with an empty sandbox, from an address with a policy of its own", async () => {
    const id = taskId(served(), "waiting");
    await on(`/${factory("storefront")}/tasks/${id}`, async (page, w) => {
      await page.setViewportSize({ width: 1332, height: 1600 });
      // The window has the task's id for a name until the task's answer has come, and its name
      // from then on: that title is the one a document must not change.
      const name = await page.locator(".ofs-record-page-head h1").innerText();
      const title = `${name} · storefront · ofs control room`;
      await expect.poll(() => page.title(), { timeout: 10_000 }).toBe(title);
      const answered = page.waitForResponse((answer) =>
        /\/api\/task\/[^/]+\/document\/[^/?]+\?version=\d+$/.test(answer.url()),
      );
      await page.getByRole("tab", { name: /Documents/ }).click();
      const frame = page.locator("iframe.ofs-documents-frame");
      await frame.waitFor();
      // Empty, and not absent: no script, no origin of the page, no form, no way out.
      expect(await frame.getAttribute("sandbox")).toBe("");
      expect(await frame.getAttribute("src")).toMatch(
        new RegExp(`^/api/task/${id}/document/[^/?]+\\?version=\\d+$`),
      );
      const headers = (await answered).headers();
      const policy = headers["content-security-policy"] ?? "";
      expect(policy).toContain("sandbox");
      expect(policy).toContain("default-src 'none'");
      expect(policy).toContain("script-src 'none'");
      // The document is drawn, in a frame whose origin is not the page's.
      const inside = page.frameLocator("iframe.ofs-documents-frame");
      await expect
        .poll(() => inside.locator("h1").innerText(), { timeout: 10_000 })
        .toMatch(/\S/);
      const origin = await page.evaluate<string>(
        "(() => { try { return String(document.querySelector('iframe.ofs-documents-frame').contentWindow.location.href); } catch { return 'refused'; } })()",
      );
      expect(origin).toBe("refused");
      // The other document has a script that sets the title, a mark on its window and calls out.
      // Chosen in place, it is framed in the same way, and the browser refuses the script.
      const second = page.locator(".ofs-documents-item").nth(1);
      await second.click();
      await expect.poll(() => second.getAttribute("aria-current")).toBe("true");
      expect(await frame.getAttribute("sandbox")).toBe("");
      await expect
        .poll(() => inside.locator("h1").innerText(), { timeout: 10_000 })
        .toBe("Checkout mock-up");
      await expect
        .poll(() => w.consoleErrors.join("\n"), { timeout: 10_000 })
        .toMatch(
          /Blocked script execution .* the document's frame is sandboxed/,
        );
      expect(await page.title()).toBe(title);
      expect(
        await page.evaluate<boolean>("'__ofsDocumentScriptRan' in window"),
      ).toBe(false);
      // That refusal is what the page is built for, and is the only thing the console says.
      expect(w.consoleErrors).toHaveLength(1);
      w.consoleErrors.length = 0;
      // The count of the tab is the number of documents in the list.
      const listed = await page.locator(".ofs-documents-item").count();
      expect(listed).toBeGreaterThan(0);
      expect(
        await page.getByRole("tab", { name: /Documents/ }).innerText(),
      ).toContain(String(listed));
      await settled(page);
      await page.screenshot({
        path: join(SHOTS, "next-task-documents-fixture.png"),
      });
    });
  });
});
