/**
 * The documents of a task in a real browser: each state over the made-up server in light and
 * in dark, where axe finds nothing; and over the fixture home, that an HTML document stands in a
 * frame whose `sandbox` allows scripts alone, from an address the server answers under the
 * document's own policy, so nothing of it runs with the page's origin, and that a video it holds
 * plays there. What a script of a document can and cannot do is in `task-document-scripts.test.ts`.
 * Every test ends by checking that the
 * policy was not violated and that every request was a GET (`shell-support.ts`).
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { attachDocument } from "./document-support.js";
import { taskId } from "./fixture.js";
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
  ["documents", /notes\.md\s+Markdown · version 1 · 412 B/],
  ["documents-text", /# Notes for the nightly index/],
  ["documents-none", /Nothing yet\. The pull request and any documents/],
  ["documents-left-out", /chart\.html\s+not attached by Record: no such file/],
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
            "[document.documentElement, ...document.querySelectorAll('main, .ofs-record-page, .ofs-documents, .ofs-artifacts, .ofs-documents-shown')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(wider.filter((width) => width > 0)).toEqual([]);
          // The one that is shown takes the whole width of the tab: the list stands over it.
          const unused = await page.evaluate<number[]>(
            "[...document.querySelectorAll('.ofs-documents-shown')].map((e) => Math.round(e.closest('.ofs-documents').getBoundingClientRect().width - e.getBoundingClientRect().width))",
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

/** Two seconds of H.264 (ffmpeg's `testsrc`, 64 by 48), as a document holds a recording. */
const CLIP = readFileSync(
  new URL("../../fixtures/media/clip.mp4", import.meta.url),
).toString("base64");

/** Holds a video itself, and also tries what no document may: a script, and three addresses. */
const RECORDING = [
  "<!doctype html>",
  '<html lang="en"><head><meta charset="utf-8"><title>A recording</title>',
  "<script>document.documentElement.id = 'ran';</script>",
  "</head><body>",
  `<video id="held" controls width="320" height="240" src="data:video/mp4;base64,${CLIP}"></video>`,
  '<video id="far" src="https://example.invalid/far.mp4"></video>',
  '<video id="near" src="/near.mp4"></video>',
  '<img alt="far" src="https://example.invalid/far.png">',
  "</body></html>",
].join("\n");

describe("a document that holds a video", () => {
  it("plays it with its controls in the sandboxed frame, where its script runs, and asks the network for nothing", async () => {
    const id = taskId(served(), "completed");
    attachDocument(served(), factory("storefront"), id, {
      name: "recording.html",
      content: RECORDING,
    });
    const at = `/${factory("storefront")}/tasks/${id}?view=documents&doc=recording.html`;
    await on(at, async (page, w) => {
      await page.setViewportSize({ width: 1332, height: 1000 });
      const frame = page.locator("iframe.ofs-documents-frame");
      expect(await frame.getAttribute("sandbox")).toBe("allow-scripts");
      const inside = page.frameLocator("iframe.ofs-documents-frame");
      const video = inside.locator("#held");
      await expect
        .poll(() => video.evaluate((v) => v.readyState), { timeout: 10_000 })
        .toBe(4);
      expect(
        await video.evaluate((v) => [v.error, v.videoWidth, v.paused]),
      ).toEqual([null, 64, true]);
      // The play button of the browser's own controls: they are drawn without any script.
      await video.click({ position: { x: 24, y: 208 } });
      await expect
        .poll(() => video.evaluate((v) => v.currentTime), { timeout: 10_000 })
        .toBeGreaterThan(0.3);
      await page.screenshot({ path: join(SHOTS, "next-task-recording.png") });
      // The same document, held to the policy: its own script ran in the frame, and the browser
      // refused each address before it was asked for, this server's own too.
      expect(await inside.locator("html").getAttribute("id")).toBe("ran");
      expect(w.outside).toEqual([]);
      const refusals = [
        /far\.mp4.*violates.*"media-src data: blob:"/,
        /near\.mp4.*violates.*"media-src data: blob:"/,
        /far\.png.*violates.*"img-src data: blob:"/,
      ];
      for (const refusal of refusals)
        expect(w.consoleErrors.join("\n")).toMatch(refusal);
      // Those refusals are the only thing the console says, however often it says each.
      const others = w.consoleErrors.filter(
        (said) => !refusals.some((refusal) => refusal.test(said)),
      );
      expect(others).toEqual([]);
      w.consoleErrors.length = 0;
    });
  });
});

describe("over the fixture home", () => {
  it("an HTML document is framed with scripts alone allowed, from an address with a policy of its own", async () => {
    const id = taskId(served(), "waiting");
    await on(`/${factory("storefront")}/tasks/${id}`, async (page, w) => {
      await page.setViewportSize({ width: 1332, height: 1600 });
      // The window has the task's id for a name until the task's answer has come, and its name
      // from then on: that title is the one a document must not change.
      const name = await page.locator(".ofs-record-page-head h1").innerText();
      const title = `${name} · storefront · ofs control room`;
      // Before it stands how many gates wait (`(3) `), which is no part of the name.
      const said = async () => (await page.title()).replace(/^\(\d+\) /, "");
      await expect.poll(said, { timeout: 10_000 }).toBe(title);
      const answered = page.waitForResponse((answer) =>
        /\/api\/task\/[^/]+\/document\/[^/?]+\?version=\d+$/.test(answer.url()),
      );
      await page.getByRole("tab", { name: "Artifacts" }).click();
      const listed = page.locator("a.ofs-artifact[href*='view=documents']");
      await listed.first().click();
      const frame = page.locator("iframe.ofs-documents-frame");
      await frame.waitFor();
      // Scripts alone: no origin of the page, no form, no new window, no way out.
      expect(await frame.getAttribute("sandbox")).toBe("allow-scripts");
      expect(await frame.getAttribute("src")).toMatch(
        new RegExp(`^/api/task/${id}/document/[^/?]+\\?version=\\d+$`),
      );
      const headers = (await answered).headers();
      const policy = headers["content-security-policy"] ?? "";
      expect(policy).toContain("sandbox allow-scripts;");
      expect(policy).toContain("default-src 'none'");
      expect(policy).toContain("script-src 'unsafe-inline'");
      expect(policy).toContain("connect-src 'none'");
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
      // Chosen in place, it is framed in the same way: the script runs in the frame, where the
      // title and the mark are the document's own, and its call is refused before it is made.
      const second = listed.nth(1);
      await second.click();
      await expect.poll(() => second.getAttribute("aria-current")).toBe("true");
      expect(await frame.getAttribute("sandbox")).toBe("allow-scripts");
      await expect
        .poll(() => inside.locator("h1").innerText(), { timeout: 10_000 })
        .toBe("Checkout mock-up");
      await expect
        .poll(() => page.frame({ url: /\/document\/mock\.html/ })?.title())
        .toBe("document script ran");
      await expect
        .poll(() => w.consoleErrors.join("\n"), { timeout: 10_000 })
        .toMatch(/called-from-a-document.*violates.*"connect-src 'none'"/);
      expect(w.outside).toEqual([]);
      expect(await said()).toBe(title);
      expect(
        await page.evaluate<boolean>("'__ofsDocumentScriptRan' in window"),
      ).toBe(false);
      // That refusal is what the page is built for, and is the only thing the console says.
      const others = w.consoleErrors.filter(
        (one) => !/called-from-a-document|Failed to fetch/.test(one),
      );
      expect(others).toEqual([]);
      w.consoleErrors.length = 0;
      // The count beside the name of the group is the number of documents in the list.
      expect(
        await page.getByRole("heading", { name: /^Documents/ }).innerText(),
      ).toContain(String(await listed.count()));
      await settled(page);
      await page.screenshot({
        path: join(SHOTS, "next-task-documents-fixture.png"),
      });
    });
  });
});
