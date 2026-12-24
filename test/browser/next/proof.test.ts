/**
 * The proof page (`/workbench/proof` of `ofs ui --next`) in a real browser: each library of the new
 * stack does its work under the server's own policy. Every test ends by checking that the policy was not violated, that no
 * request left the server's origin and that nothing was logged as an error (`expectClean`).
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { expectClean } from "../app/support.js";
import { appendError, taskId } from "../app/support-tasks.js";
import { setup, watchedPage, type Setup, type Watched } from "../helpers.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

let s: Setup;
beforeAll(async () => {
  s = await setup({ next: true });
}, 120_000);
afterAll(async () => {
  await s?.close();
});

/** Opens the page, runs `body` on it, and checks that all of it was clean. */
async function onProof(
  body: (page: Page, w: Watched) => Promise<void>,
  colorScheme: "light" | "dark" = "light",
): Promise<void> {
  const w = await watchedPage(s, { colorScheme });
  try {
    await w.page.goto(`${s.base}/workbench/proof`);
    await w.page.getByText("live", { exact: true }).waitFor();
    await body(w.page, w);
    await expectClean(w);
  } finally {
    await w.context.close();
  }
}

const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });

/** Every violation axe reports, of any impact. */
async function axe(page: Page, what: string): Promise<string[]> {
  const found = await page.evaluate<string[]>(
    "axe.run(document).then((r) => r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')))",
  );
  return found.map((violation) => `${what}: ${violation}`);
}

describe("the libraries under the policy", () => {
  it("the page answers with the strict policy", async () => {
    const reply = await fetch(s.base);
    const policy = reply.headers.get("content-security-policy") ?? "";
    expect(policy).toContain("script-src 'self'; style-src 'self';");
    expect(policy).not.toContain("unsafe");
    expect(policy).not.toContain("nonce");
    await reply.text();
  });

  it("Base UI: a dialog and a popover open, a toast is shown", async () => {
    await onProof(async (page) => {
      await button(page, "Open dialog").click();
      const dialog = page.getByRole("dialog", { name: "A dialog" });
      await dialog.waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "detached" });
      await button(page, "Open popover").click();
      const popover = page.getByRole("dialog", { name: "A popover" });
      await popover.waitFor();
      // Placed by script beside its button, which is what an inline style would be refused for.
      const box = await popover.boundingBox();
      const anchor = await button(page, "Open popover").boundingBox();
      if (box === null || anchor === null) throw new Error("not drawn");
      expect(Math.abs(box.y - anchor.y - anchor.height - 8)).toBeLessThan(2);
      await page.keyboard.press("Escape");
      await button(page, "Show toast").click();
      await page.getByText("It goes away by itself.").first().waitFor();
    });
  });

  it("Base UI select and Shiki: choosing a language highlights its sample", async () => {
    await onProof(async (page) => {
      const code = page.locator("pre code");
      const labels = ["JSON", "Diff", "Shell", "Markdown", "TypeScript"];
      expect(await code.textContent()).toContain("name: web");
      let before = await code.textContent();
      for (const label of [...labels, "YAML"]) {
        await page.getByRole("combobox", { name: "Language" }).click();
        await page.getByRole("option", { name: label, exact: true }).click();
        await expect.poll(() => code.textContent()).not.toBe(before);
        before = await code.textContent();
        const colours = await page.evaluate<number>(
          "new Set([...document.querySelectorAll('pre code span')].map((span) => getComputedStyle(span).color)).size",
        );
        expect(colours, label).toBeGreaterThan(1);
      }
    });
  });

  it("cmdk: the command list opens, filters and gives the choice", async () => {
    await onProof(async (page) => {
      await button(page, "Open commands").click();
      await page.getByPlaceholder("Type a command").fill("metr");
      await expect.poll(() => page.getByRole("option").count()).toBe(1);
      await page.keyboard.press("Enter");
      await page.getByText("Chosen: Go to metrics").waitFor();
    });
  });

  it("Recharts: bars and a line are drawn, told apart by shape, with a gap for a missing value", async () => {
    await onProof(async (page) => {
      const chart = page.locator("figure svg[role=img]").first();
      const bars = chart.locator(".recharts-bar-rectangle path");
      expect(await bars.count()).toBe(5);
      const box = await bars.first().boundingBox();
      expect(box?.height).toBeGreaterThan(20);
      expect(await bars.first().getAttribute("fill")).toBe("url(#hatched)");
      const line = chart.locator(".recharts-line-curve");
      expect(await line.getAttribute("stroke-dasharray")).toBe("6 4");
      // Two pieces: the line starts again after the day with no value.
      expect((await line.getAttribute("d"))?.match(/M/g)).toHaveLength(2);
      // Low in the bar: the line's own dot lies over its middle.
      await bars.first().hover({ position: { x: 4, y: 80 } });
      await page.getByText("Finished : 4").waitFor();
    });
  });

  it("react-markdown: the note is markup, and its link opens apart", async () => {
    await onProof(async (page) => {
      const note = page.getByRole("region", { name: "Markdown" });
      expect(await note.locator("strong").textContent()).toBe("two checks");
      expect(await note.getByRole("listitem").count()).toBe(2);
      const link = note.getByRole("link");
      expect(await link.getAttribute("rel")).toBe("noopener noreferrer");
      expect(await link.getAttribute("target")).toBe("_blank");
    });
  });

  it("TanStack Virtual: scrolling draws other rows, and never all of them", async () => {
    await onProof(async (page) => {
      const list = page.getByRole("region", { name: "5,000 rows" });
      await list.getByText("Row 1", { exact: true }).waitFor();
      await list.evaluate((element) => element.scrollTo(0, 70_000));
      await list.getByText("Row 2502", { exact: true }).waitFor();
      expect(await list.getByText("Row 1", { exact: true }).count()).toBe(0);
      expect(await list.getByRole("listitem").count()).toBeLessThan(40);
    });
  });

  it("both fonts are the package's own", async () => {
    await onProof(async (page) => {
      const loaded = await page.evaluate<string[]>(
        "document.fonts.ready.then((fonts) => [...fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll('\"', '')))",
      );
      expect([...new Set(loaded)].toSorted()).toEqual([
        "Inter Variable",
        "JetBrains Mono Variable",
      ]);
    });
  });
});

describe("the live value", () => {
  it("follows a change on the server without a reload", async () => {
    await onProof(async (page) => {
      const id = taskId(s, "queued");
      const value = page.getByRole("status");
      expect(await value.textContent()).toBe("none since this page was opened");
      await page.evaluate("window.__marker = 1");
      appendError(s, id, "appended while the page was open");
      await expect.poll(() => value.textContent()).toBe(`error in ${id}`);
      // The same document: the page was not reloaded.
      expect(await page.evaluate<number>("window.__marker")).toBe(1);
    });
  });
});

describe("accessibility", () => {
  for (const scheme of ["light", "dark"] as const)
    it(`axe finds nothing, with each overlay closed and open (${scheme})`, async () => {
      await onProof(async (page) => {
        await page.evaluate(AXE);
        const found = await axe(page, "page");
        const overlays = [
          { open: "Open dialog", shows: "A dialog" },
          { open: "Open popover", shows: "A popover" },
          { open: "Open commands", shows: "Go to tasks" },
        ];
        for (const { open, shows } of overlays) {
          await button(page, open).click();
          await page.getByText(shows, { exact: true }).waitFor();
          found.push(...(await axe(page, shows)));
          await page.keyboard.press("Escape");
          await page
            .getByText(shows, { exact: true })
            .waitFor({ state: "detached" });
        }
        await page.getByRole("combobox", { name: "Language" }).click();
        await page.getByRole("option", { name: "Diff" }).waitFor();
        found.push(...(await axe(page, "select")));
        await page.keyboard.press("Escape");
        await button(page, "Show toast").click();
        await page.getByText("A toast", { exact: true }).first().waitFor();
        found.push(...(await axe(page, "toast")));
        expect(found).toEqual([]);
      }, scheme);
    });
});
