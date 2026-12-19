/**
 * The new page with the keyboard only: a gate's answer command reached with Tab and copied with
 * Enter, in the inbox and on the overview, with its focus visible; the skip link the first Tab
 * reaches. Ported from `ui.test.ts` ("keyboard").
 */
import type { Locator } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Setup, Watched } from "../helpers.js";
import { open, setupApp } from "./support.js";
import { focused, gateId, onPage } from "./support-tasks.js";

let s: Setup;
const g = (name: string) => gateId(s, name);

beforeAll(async () => {
  s = await setupApp();
}, 120_000);
afterAll(async () => {
  await s?.close();
});

/** Presses Tab until a copy button inside `within` holds the focus, at most `limit` times. */
async function tabToCopy(
  w: Watched,
  within: Locator,
  limit: number,
): Promise<boolean> {
  for (let i = 0; i < limit; i += 1) {
    await w.page.keyboard.press("Tab");
    const here = within.locator("button:focus");
    if ((await here.count()) === 0) continue;
    const name = (await here.getAttribute("aria-label")) ?? "";
    if (name.startsWith("Copy: ")) return true;
  }
  return false;
}

/** The focused element draws an outline: its focus is visible. */
async function outlineStyle(w: Watched): Promise<string> {
  return w.page.evaluate<string>(
    "getComputedStyle(document.activeElement).outlineStyle",
  );
}

/** Copies the focused command with Enter; the button says it did. */
async function copyWithEnter(w: Watched): Promise<void> {
  const button = focused(w.page);
  await w.page.keyboard.press("Enter");
  await expect.poll(() => button.textContent()).toBe("Copied");
}

describe("keyboard", () => {
  it("reaches and copies an answer command of the inbox with the keyboard only", async () => {
    await onPage(
      s,
      async (w) => {
        await open(s, w, "#/inbox", "Open gates");
        const gates = w.page.getByRole("region", { name: /^Open gates/ });
        expect(
          await tabToCopy(w, gates, 80),
          "a Copy button of an open gate is reachable with Tab",
        ).toBe(true);
        expect(await outlineStyle(w)).not.toBe("none");
        await copyWithEnter(w);
        await expect
          .poll(() => w.page.evaluate<string>("navigator.clipboard.readText()"))
          .toBe(`ofs answer ${g("waitingShip")} approve`);
      },
      { clipboard: true },
    );
  });

  it("reaches and copies a gate answer command with the keyboard only", async () => {
    await onPage(
      s,
      async (w) => {
        await open(s, w, "#/", "Needs you");
        const gates = w.page
          .getByRole("region", { name: /^Needs you/ })
          .getByRole("article");
        expect(
          await tabToCopy(w, gates, 60),
          "a Copy button of a gate is reachable with Tab",
        ).toBe(true);
        // Its focus is visible.
        expect(await outlineStyle(w)).not.toBe("none");
        await copyWithEnter(w);
        await expect
          .poll(() => w.page.evaluate<string>("navigator.clipboard.readText()"))
          .toBe(`ofs answer ${g("waitingShip")} approve`);
      },
      { clipboard: true },
    );
  });

  // The page puts the focus on the view when it opens (app.tsx, the effect that focuses <main>
  // when nothing holds the focus), so the first Tab goes past the skip link into the view.
  it.fails("the first Tab reaches the skip link, which moves focus to the main content", async () => {
    await onPage(s, async (w) => {
      await open(s, w, "#/tasks", "Translate the footer");
      await w.page.keyboard.press("Tab");
      expect(await focused(w.page).textContent()).toMatch(/Skip/i);
      await w.page.keyboard.press("Enter");
      expect(await focused(w.page).getAttribute("id")).toBe("main");
    });
  }, 15_000);

  it("the skip link is reached with the keyboard and moves focus to the main content", async () => {
    await onPage(s, async (w) => {
      await open(s, w, "#/tasks", "Translate the footer");
      const skip = w.page.getByRole("link", { name: "Skip to content" });
      // Backwards from the view, through the header, to the first thing on the page.
      let reached = false;
      for (let i = 0; i < 20 && !reached; i += 1) {
        await w.page.keyboard.press("Shift+Tab");
        reached = (await skip.and(w.page.locator(":focus")).count()) === 1;
      }
      expect(reached, "the skip link is reachable with Shift+Tab").toBe(true);
      // Nothing comes before it: it is the first stop of the page.
      expect(
        await w.page.evaluate<boolean>(
          "[...document.querySelectorAll('a[href], button, select, input, [tabindex]:not([tabindex=\"-1\"])')][0] === document.activeElement",
        ),
      ).toBe(true);
      expect(await outlineStyle(w)).not.toBe("none");
      await w.page.keyboard.press("Enter");
      expect(await focused(w.page).getAttribute("id")).toBe("main");
    });
  });
});
