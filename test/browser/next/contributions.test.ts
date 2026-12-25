/**
 * What plugins add to the pages, in a real browser over the fixture home, whose first factory has a
 * plugin in every state (`src/ui/fixture/plugins.ts`): a task's page, the page of a plugin's own,
 * and a factory's settings. A plugin's text is drawn as its characters, a view that cannot be drawn
 * leaves the rest of the page as it was, and a factory without a plugin is asked for one list and
 * nothing more. Every test ends by checking that the policy was not violated, that nothing was
 * logged as an error and that every request was a GET (`shell-support.ts`).
 */
import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { axeFinds } from "./measure-support.js";
import { servedShell } from "./shell-support.js";

const { on, factory } = servedShell();

/** What the page asked `/api/contributions` for, by what narrows it. */
function asked(page: Page): string[] {
  const parts: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.pathname !== "/api/contributions") return;
    url.searchParams.delete("factory");
    parts.push(url.searchParams.toString());
  });
  return parts;
}

/** A task of the factory that a plugin's view says something of. */
const taskWithView = (page: Page, id: string) =>
  page.evaluate<string>(
    `fetch("/api/contributions?factory=${id}&summaries=tasks").then((r) => r.json()).then((a) => a.summaries[0].task)`,
  );

describe("over the fixture home", () => {
  it("a task's page has the line and the panel of a plugin's view, and what plugins observed, as text", async () => {
    const shop = factory("storefront");
    await on(`/${shop}/tasks`, async (page) => {
      const task = await taskWithView(page, shop);
      // The row of the list says it in a word, with the plugin in its title.
      // The row is drawn before the plugins have answered, with a chip that says how the task
      // started: wait for a plugin's chip, not for any.
      const chips = page.locator(`a[href$="/tasks/${task}"] .kit-chip`);
      await chips.and(page.locator('[title^="From "]')).first().waitFor();
      const chip = chips.last();
      expect(await chip.getAttribute("title")).toMatch(/^From example\.checks/);
      await page.goto(new URL(`/${shop}/tasks/${task}`, page.url()).href);
      const main = page.locator("main");
      await main
        .getByRole("heading", { name: "Checks", exact: true })
        .waitFor();
      const observed = main.getByRole("region", {
        name: "Observed by plugins",
      });
      await observed.waitFor();
      const words = (await main.textContent()) ?? "";
      expect(words).toContain("<script>alert(1)</script>");
      expect(await main.locator("script").count()).toBe(0);
      expect(words).toContain("example.checks");
      expect(await axeFinds(page)).toEqual([]);
    });
  });

  it("a plugin's page is an item of the navigation, and one whose plugin does not answer says so", async () => {
    const shop = factory("storefront");
    await on(`/${shop}/tasks`, async (page) => {
      const item = page.getByRole("link", { name: /Checks overview/ });
      await item.click();
      const main = page.locator("main");
      await main
        .getByRole("heading", { name: "Checks overview", level: 1 })
        .waitFor();
      await main.getByText("How tasks ended").first().waitFor();
      // Its title is drawn once, by the frame.
      expect(
        await main.getByRole("heading", { name: "Checks overview" }).count(),
      ).toBe(1);
      expect(await axeFinds(page)).toEqual([]);
      await page.getByRole("link", { name: /Backlog/ }).click();
      await main.getByText("example.slow does not answer").waitFor();
      await main.getByRole("heading", { name: "Backlog", level: 1 }).waitFor();
    });
  });

  it("a factory's settings list its plugins by state, and a view that is refused leaves the others drawn", async () => {
    const shop = factory("storefront");
    await on(`/${shop}/settings/integrations`, async (page) => {
      const section = page
        .locator("main")
        .getByRole("region", { name: "Plugins" });
      const cards = section.getByRole("list", {
        name: "Plugins enabled for this factory",
      });
      await cards.waitFor();
      expect(
        await cards.getByRole("heading", { level: 3 }).allTextContents(),
      ).toEqual(["Broken view", "Checks", "Slow sync"]);
      await section.getByText("This view could not be drawn").waitFor();
      const words = (await section.textContent()) ?? "";
      expect(words).toMatch(
        /1 event was left out .* The plugin did not fail\./,
      );
      expect(words).toContain("Paused");
      expect(words).toContain("Health of the checks");
      expect(words).toContain("Stale");
      expect(words).toContain("example.gone");
      expect(words).toContain("4 records kept");
      // A person may disable each plugin here; a sync by hand is not built.
      const offOf = (name: RegExp) =>
        cards
          .getByRole("button", { name })
          .evaluateAll((all) => all.map((one) => one.ariaDisabled));
      expect(await offOf(/^Sync now/)).toEqual(["true", "true", "true"]);
      expect(await offOf(/^Disable/)).toEqual([null, null, null]);
      expect(await axeFinds(page)).toEqual([]);
    });
  });

  it("a factory without a plugin is asked for the list and nothing more, on every page with a place", async () => {
    const bare = factory("release-train");
    let parts: string[] = [];
    await on(
      `/${bare}/settings/integrations`,
      async (page) => {
        const section = page
          .locator("main")
          .getByRole("region", { name: "Plugins" });
        await section
          .getByText("No plugin is enabled for this factory.")
          .waitFor();
        await page
          .getByRole("link", { name: "Tasks", exact: true })
          .first()
          .click();
        await page.locator("main h1").waitFor();
        await page.waitForLoadState("networkidle");
        expect(new Set(parts)).toEqual(new Set([""]));
      },
      {
        before: async (page) => {
          parts = asked(page);
        },
      },
    );
  });
});
