// @module-tag ordinary
/**
 * The branch of a task in a real browser, over the made-up server: the button of New task and its
 * menu (`/workbench/shell?state=new-task/<id>`), and the Metadata of a task that took one. Each
 * state in light and in dark, in a wide window and as wide as a phone, where axe finds nothing and
 * nothing is wider than the window; and the menu by the keyboard alone. Every test ends by checking
 * that the policy was not violated and that every request was a GET (`shell-support.ts`). Each
 * state is also a picture in `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { SHOTS } from "../helpers.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const AXE = readFileSync(
  createRequire(import.meta.url).resolve("axe-core/axe.min.js"),
  "utf8",
);

const { on } = servedShell();

const newTask = (state: string) => `/workbench/shell?state=new-task/${state}`;
const picker = (page: Page) => page.getByRole("button", { name: /^Branch: / });
const menu = (page: Page) => page.getByRole("dialog", { name: "Branch" });
const row = (page: Page, name: string | RegExp) =>
  menu(page).getByRole("button", { name, exact: true });

async function open(page: Page) {
  await picker(page).click();
  await menu(page).waitFor();
}
async function choose(page: Page, name: string | RegExp) {
  await open(page);
  await row(page, name).click();
  await menu(page).waitFor({ state: "detached" });
}
async function lands(page: Page) {
  await open(page);
  await row(page, /^Lands in/).click();
}

/** What axe finds wrong, and what passes the window at its end. */
async function wrong(page: Page): Promise<string[]> {
  await page.evaluate(AXE);
  return page.evaluate<string[]>(
    `axe.run(document).then((r) => [
      ...r.violations.map((v) => v.id + ' ' + v.nodes.map((n) => n.target.join(' ')).join(', ')),
      ...[...document.querySelectorAll('.kit-request-pick, .ofs-branch-menu, .kit-request-problem, .ofs-fact-row')]
        .filter((e) => e.getBoundingClientRect().right > innerWidth || e.getBoundingClientRect().left < 0)
        .map((e) => 'passes the window: ' + e.className),
    ])`,
  );
}

/** A picture of the page as it is, wide and as a phone, in both schemes. */
async function pictures(page: Page, name: string, reading = false) {
  mkdirSync(SHOTS, { recursive: true });
  await inEachScheme(page, async (scheme) => {
    for (const width of [1332, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await settled(page, { reading });
      await page.screenshot({
        path: join(SHOTS, `next-branch-${name}-${width}-${scheme}.png`),
      });
      expect(await wrong(page), `${name} ${width} ${scheme}`).toEqual([]);
    }
  });
}

describe("the button of New task and its menu", () => {
  it.each<
    [
      name: string,
      state: string,
      act: (page: Page) => Promise<void>,
      words: string,
    ]
  >([
    ["default", "starts", async () => {}, "main"],
    ["menu", "starts", open, "main"],
    [
      "search",
      "starts",
      async (page) => {
        await open(page);
        await page.keyboard.type("release");
        await row(page, "release/2.1").waitFor();
      },
      "main",
    ],
    [
      "nothing-found",
      "starts",
      async (page) => {
        await open(page);
        await page.keyboard.type("relaese");
        await menu(page).getByText("No branch “relaese”").waitFor();
      },
      "main",
    ],
    ["loading", "branches-loading", open, "main"],
    [
      "landing",
      "starts",
      async (page) => {
        await choose(page, "release/2.1");
        await lands(page);
      },
      "release/2.1",
    ],
    [
      "lands-in-main",
      "starts",
      async (page) => {
        await choose(page, "release/2.1");
        await lands(page);
        await row(page, /^main/).click();
        await menu(page).waitFor({ state: "detached" });
      },
      "release/2.1 → main",
    ],
    [
      "agent",
      "starts",
      async (page) => choose(page, "Agent's choice"),
      "Agent's choice",
    ],
    ["several", "several-repositories", open, "main"],
  ])("%s", async (name, state, act, words) => {
    await on(newTask(state), async (page) => {
      await picker(page).waitFor();
      await act(page);
      expect(await picker(page).innerText()).toContain(words);
      await pictures(page, name, state === "branches-loading");
    });
  });

  it("AC4: a branch that was deleted since is red, is said under the box, and nothing starts", async () => {
    await on(newTask("starts"), async (page) => {
      await page.getByLabel("Request").fill("Add a gift message");
      await choose(page, "release/2.1");
      await page.goto(new URL(newTask("branch-deleted"), page.url()).href);
      await page.getByText("release/2.1 no longer exists").waitFor();
      await pictures(page, "deleted");
      const start = page.getByRole("button", { name: "Start task" });
      expect(await start.getAttribute("aria-disabled")).toBe("true");
      await choose(page, "release/2.0");
      await expect.poll(() => start.getAttribute("aria-disabled")).toBeNull();
    });
  });

  it("AC7: by the keyboard alone: it opens, searches, picks, closes, and the button has the focus", async () => {
    await on(newTask("starts"), async (page) => {
      const focused = () =>
        page.evaluate<string>(
          "document.activeElement.getAttribute('aria-label') ?? document.activeElement.textContent",
        );
      await picker(page).focus();
      await page.keyboard.press("Enter");
      await expect.poll(focused).toBe("Search branches");
      await page.keyboard.press("Escape");
      await menu(page).waitFor({ state: "detached" });
      await expect.poll(focused).toBe("Branch: main");
      await page.keyboard.press("Enter");
      await expect.poll(focused).toBe("Search branches");
      await page.keyboard.type("release");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await expect.poll(focused).toBe("release/2.1");
      await page.keyboard.press("Enter");
      await menu(page).waitFor({ state: "detached" });
      await expect.poll(focused).toBe("Branch: release/2.1");
    });
  });
});

describe("the Metadata of a task", () => {
  it.each([
    ["chosen", /Agent's choice · The request/],
    ["made", /Agent's choice · new · The request/],
    ["apart", /Lands in\s*main/],
    ["pending", /Agent's choice · pending/],
    ["not-chosen", /No agent's choice · the model/],
  ])("AC3: %s", async (state, words) => {
    await on(`/workbench/shell?state=task/branch-${state}`, async (page) => {
      const facts = page.locator(".ofs-fact-rows").first();
      await facts.waitFor();
      expect(await facts.innerText()).toMatch(words);
      await facts
        .getByText("Task branch", { exact: true })
        .scrollIntoViewIfNeeded();
      await pictures(page, `task-${state}`);
    });
  });
});
