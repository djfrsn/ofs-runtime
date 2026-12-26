/**
 * The Automations page in a real browser: each state of it over the made-up server
 * (`/workbench/shell?state=automations/<id>`), in light and in dark, where axe finds nothing; what
 * opens in place; that Run now is sent and what is said of it; and, over the fixture home, a poll that is recorded
 * while the page is open, which appears without a reload. Every test ends by checking that the
 * policy was not violated and that every request was a GET (`shell-support.ts`): the made-up server
 * takes an act without a request. Each state is also
 * written as a picture to `test-output/ui-screenshots`, for a person to look at.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { PollRecord } from "../../../src/exec/poll-types.js";
import { Store } from "../../../src/exec/store.js";
import { FIXTURE_NOW } from "../../../src/ui/fixture/make-fixture-home.js";
import { SHOTS } from "../helpers.js";
import { axeFinds, mainText } from "./measure-support.js";
import { servedShell } from "./shell-support.js";
import { inEachScheme, settled } from "./support.js";

const { on, served, factory } = servedShell();

/** The fullest, the longest and the empty states, and those drawn in a way of their own. The page's own tests open the others. */
const STATES: [state: string, words: RegExp][] = [
  ["five", /Runner online · 3 of 5 fire by themselves/],
  ["run-now-refused", /Runner online/],
  ["none", /This factory has no automation yet/],
  ["long-names", /a-name-with-no-place-to-break/],
  ["one", /8 of 8 polls kept/],
  ["one-failing", /3 or more failed in a row/],
  ["one-asked", /runs at the runner's next look/],
  ["one-long-names", /a-name-with-no-place-to-break/],
  ["new", /Create automation\.md/],
  ["loading", /Loading the automations/],
  ["unavailable", /server does not answer/],
];

const stateOf = (state: string) =>
  `/workbench/shell?state=automations/${state}`;

/** What a person can press in the page that is not off, and the cursor over each that is no hand. */
const NOT_A_HAND = `[...document.querySelectorAll('main a[href], main button:not(:disabled):not([aria-disabled="true"]), main summary')]
  .filter((e) => getComputedStyle(e).cursor !== 'pointer')
  .map((e) => e.tagName + ' ' + e.textContent.trim().slice(0, 40))`;

describe("every state of the Automations page", () => {
  it.each(STATES)(
    "%s, in light and in dark: it says so, axe finds nothing, and no policy is broken",
    async (state, words) => {
      await on(stateOf(state), (page) =>
        inEachScheme(page, async (colorScheme) => {
          // High enough to see the whole page in the picture.
          await page.setViewportSize({ width: 1332, height: 2400 });
          await expect
            .poll(() => mainText(page), { timeout: 20_000 })
            .toMatch(words);
          // A state that is loading keeps its read open, by design.
          await settled(page, { reading: state.endsWith("loading") });
          mkdirSync(SHOTS, { recursive: true });
          await page.screenshot({
            path: join(SHOTS, `next-automations-${state}-${colorScheme}.png`),
          });
          expect(await axeFinds(page)).toEqual([]);
          // The window and the page area are no wider than they are seen.
          const wider = await page.evaluate<number[]>(
            "[document.documentElement, document.querySelector('main')].map((e) => e.scrollWidth - e.clientWidth)",
          );
          expect(wider.filter((width) => width > 0)).toEqual([]);
          expect(await page.evaluate<string[]>(NOT_A_HAND)).toEqual([]);
        }),
      );
    },
  );
});

describe("the switch of a card", () => {
  it("on a phone each card is whole, with its switch, and nothing scrolls sideways (AC7)", async () => {
    for (const state of ["five", "long-names"])
      await on(stateOf(state), (page) =>
        inEachScheme(page, async (colorScheme) => {
          await page.setViewportSize({ width: 390, height: 844 });
          await settled(page);
          await expect
            .poll(
              () =>
                page.evaluate<number[]>(
                  "[document.documentElement, document.querySelector('main')].map((e) => e.scrollWidth - e.clientWidth)",
                ),
              { message: state },
            )
            .toEqual([0, 0]);
          const cards = page.locator("main section[aria-label]");
          const switches = page.locator("main").getByRole("switch");
          expect(await switches.count()).toBe(await cards.count());
          for (const one of await switches.all()) {
            const box = await one.boundingBox();
            expect((box?.x ?? 390) + (box?.width ?? 0)).toBeLessThan(390);
          }
          await page.screenshot({
            path: join(
              SHOTS,
              `next-automations-${state}-phone-${colorScheme}.png`,
            ),
            fullPage: true,
          });
        }),
      );
  });

  it("the switch of a card asks before it writes, and shows what the file says then (AC5)", async () => {
    await on(stateOf("switched"), (page) =>
      inEachScheme(page, async (colorScheme) => {
        await page.setViewportSize({ width: 1332, height: 1100 });
        const card = page.getByRole("region", { name: "stale-branches" });
        const toggle = card.getByRole("switch");
        if (await toggle.isChecked()) return;
        await toggle.click();
        const dialog = page.getByRole("dialog");
        await dialog.waitFor();
        await page.screenshot({
          path: join(SHOTS, `next-automations-switch-${colorScheme}.png`),
        });
        await dialog.getByRole("button", { name: "Switch on" }).click();
        await expect.poll(() => toggle.isChecked()).toBe(true);
      }),
    );
  });
});

describe("the page over the made-up server", () => {
  it("a narrow window keeps every card inside it", async () => {
    for (const state of ["five", "long-names", "one", "one-long-names", "new"])
      await on(stateOf(state), async (page) => {
        await page.setViewportSize({ width: 720, height: 1200 });
        await settled(page);
        // The frame takes a moment to come to its narrow form.
        await expect
          .poll(
            () =>
              page.evaluate<number[]>(
                "[document.documentElement, document.querySelector('main')].map((e) => e.scrollWidth - e.clientWidth)",
              ),
            { message: state },
          )
          .toEqual([0, 0]);
      });
  });

  it("Run now says what becomes of the request, in light and in dark, with and without a runner", async () => {
    for (const [state, name, said] of [
      ["run-now", "Nightly scoring pass", /Nightly scoring pass runs soon/],
      ["run-now-no-runner", "Nightly scoring pass", /No runner is on/],
      ["run-now-refused", "stale-branches", /only a person runs/],
    ] as const)
      await on(stateOf(state), (page) =>
        inEachScheme(page, async (colorScheme) => {
          await page.setViewportSize({ width: 1332, height: 1500 });
          const card = page.getByRole("region", { name });
          await card.getByRole("button", { name: /^Run now/ }).click();
          const toasts = page.getByRole("region", { name: "Notifications" });
          await expect.poll(() => toasts.innerText()).toMatch(said);
          await page.screenshot({
            path: join(
              SHOTS,
              `next-automations-${state}-said-${colorScheme}.png`,
            ),
          });
          expect(await axeFinds(page)).toEqual([]);
        }),
      );
  });

  it("the list leads to one automation and to the form, and each leads back", async () => {
    // This state answers for the list and for one automation of it.
    await on(stateOf("one"), async (page) => {
      const title = () => page.locator("main h1").innerText();
      await page
        .locator("main")
        .getByRole("link", { name: "Automations" })
        .click();
      await expect.poll(title).toBe("Automations");
      await page
        .getByRole("link", { name: "Issues labelled factory", exact: true })
        .click();
      await expect.poll(title).toBe("Issues labelled factory");
      await expect.poll(() => mainText(page)).toMatch(/Poll history/);
      await page
        .locator("main")
        .getByRole("link", { name: "Automations" })
        .click();
      await expect.poll(title).toBe("Automations");
      await page.getByRole("link", { name: "New automation" }).click();
      await expect.poll(title).toBe("New automation");
      await page.getByRole("link", { name: "Cancel" }).click();
      await expect.poll(title).toBe("Automations");
    });
  });

  it("a failed poll opens in place: its output is plain text, cut to a height, and read whole by scrolling", async () => {
    await on(stateOf("one"), async (page) => {
      await page.getByRole("button", { name: /^Open .*:25$/ }).click();
      const output = page.getByLabel("The end of the command's output");
      await output.waitFor();
      expect(await output.innerText()).toContain("<b>not markup</b>");
      expect(await output.locator("b").count()).toBe(0);
      await settled(page);
      expect(await axeFinds(page)).toEqual([]);
    });
  });

  it("a poll that started a task names it, and the name leads to the task", async () => {
    await on(stateOf("one"), async (page) => {
      await page.getByRole("button", { name: /^Open .*:35$/ }).click();
      const task = page.getByRole("link", {
        name: "Export drops footnotes in nested lists",
      });
      await task.waitFor();
      expect(await task.getAttribute("href")).toMatch(/\/tasks\/t-88$/);
    });
  });

  it("older polls are asked for and stand under those that were there, which do not move", async () => {
    await on(stateOf("one-more"), async (page) => {
      const rows = page
        .getByRole("table", { name: "Poll history" })
        .locator("tbody tr");
      await expect.poll(() => rows.count()).toBe(8);
      // From the top of the page, so that scrolling to the button is no move.
      const top = () =>
        page.evaluate<number>(
          "document.querySelector('main tbody tr').getBoundingClientRect().y - document.querySelector('main h1').getBoundingClientRect().y",
        );
      const before = await top();
      await page.getByRole("button", { name: "Show older polls" }).click();
      await expect.poll(() => rows.count()).toBe(20);
      expect(await top()).toBe(before);
    });
  });
});

const FILE = `---
displayName: Items of the inbox
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      cron: "*/5 * * * *"
x-ofs:
  poll:
    run: node list.mjs
    maxItems: 3
---
Work on an item.
`;

/** The fixture's storefront as it is registered. */
function storefront() {
  const entry = served()
    .home.factories()
    .find(({ name }) => name === "storefront");
  if (entry === undefined) throw new Error("the fixture has no storefront");
  return entry;
}

/** The fixture has no automation: one poll trigger, written into this run's own copy of it. */
function addAutomation(): void {
  const dir = join(storefront().path, "automations", "inbox");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "automation.md"), FILE);
}

/** Records a poll the way the runner does (`Store.recordPoll`), `minutes` before the fixture's now. */
function recordPoll(minutes: number, more: Partial<PollRecord> = {}): void {
  const entry = storefront();
  const writer = Store.open(
    { name: entry.name, root: entry.path },
    { env: served().env, now: () => FIXTURE_NOW },
  );
  try {
    writer.recordPoll(
      {
        automation: "inbox",
        at: new Date(FIXTURE_NOW - minutes * 60_000).toISOString(),
        result: "ok",
        exitCode: 0,
        items: 2,
        new: 0,
        started: [],
        held: [],
        refused: [],
        ...more,
      },
      { keep: { days: 30, polls: 500 } },
    );
  } finally {
    writer.close();
  }
}

describe("over the fixture home", () => {
  it("a poll recorded while the page is open appears without a reload, on the list and on the automation's page", async () => {
    await on(
      `/${factory("storefront")}/automations`,
      async (page) => {
        const card = page.getByRole("region", { name: "Items of the inbox" });
        await expect.poll(() => card.innerText()).toMatch(/Last poll: Never/);
        expect(await mainText(page)).toMatch(/Runner offline/);
        // Lost by a reload, so that it is seen that there was none.
        await page.evaluate("window.__kept = true");
        recordPoll(3);
        await expect
          .poll(() => card.innerText(), { timeout: 20_000 })
          .toMatch(/Last poll: 3m ago · 2 items · 0 new · started 0/);

        await card.getByRole("link", { name: "Items of the inbox" }).click();
        const rows = page
          .getByRole("table", { name: "Poll history" })
          .locator("tbody tr");
        await expect.poll(() => rows.count()).toBe(1);
        recordPoll(1, {
          result: "failed",
          exitCode: 2,
          reason: "exit 2",
          items: 0,
          output: `${storefront().path}/list.mjs: no such file`,
        });
        await expect.poll(() => rows.count(), { timeout: 20_000 }).toBe(2);
        expect(await rows.first().innerText()).toMatch(/exit 2/);
        expect(await mainText(page)).toMatch(/1\s*of 2/);
        // What the command wrote names no folder of this machine.
        await rows.first().getByRole("button").click();
        const output = page.getByLabel("The end of the command's output");
        expect(await output.innerText()).toBe(
          "<factory>/list.mjs: no such file",
        );
        expect(await page.evaluate("window.__kept")).toBe(true);
        await settled(page);
        expect(await axeFinds(page)).toEqual([]);
      },
      { before: async () => addAutomation() },
    );
  });
});
