/**
 * A proposal that `ofs improve` really made (three tasks that failed a check, one session of the
 * scripted agent; no model), in a real browser on the real server over its scratch home: the page
 * shows the change line by line and the signals behind it, a person's click dismisses it, and a
 * server that only reads gives the command. What was written is read from the proposal's record.
 * Its page sends more than a GET, as those of `act.test.ts` and `benchmarks-act.test.ts` do.
 */
import { join } from "node:path";
import type { Page } from "playwright";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DISMISS_PATH } from "../../../src/app/act-improve.js";
import { PERSON, room } from "../../app/act-helpers.js";
import {
  type Proposed,
  proposalsOf,
  proposed,
} from "../../app/act-improve-helpers.js";
import { SHOTS, withExperimental } from "../helpers.js";

/** The page as built (`npm run test:browser` builds first). */
const PAGE = join(import.meta.dirname, "../../../dist/app/page");

let browser: Browser;
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
});
afterAll(() => browser?.close());

interface Opened {
  page: Page;
  /** Every request of the page that was not a GET: its method and path. */
  changing: string[];
  errors: string[];
}

/** The proposal's own page, on a control room started in `started`. */
async function atProposal(
  p: Proposed,
  body: (opened: Opened) => Promise<void>,
  readOnly = false,
): Promise<void> {
  const r = await room(p.home, PERSON, { webRoot: PAGE, readOnly });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1800 },
  });
  try {
    const page = await context.newPage();
    await withExperimental(page);
    const changing: string[] = [];
    const errors: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET")
        changing.push(`${request.method()} ${new URL(request.url()).pathname}`);
    });
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    await page.goto(`${r.origin}/${p.factoryId}/improvement/${p.proposal}`);
    await answer(page).waitFor();
    await body({ page, changing, errors });
  } finally {
    await context.close();
  }
}

const answer = (page: Page) =>
  page.getByRole("region", { name: "Your answer" });
const main = (page: Page) => page.locator("main").innerText();
const shot = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `next-act-improve-${name}.png`) });

describe("a proposal that ofs improve made, on its page", () => {
  it("shows the change line by line, what was checked, and each signal with its task", async () => {
    const p = await proposed();
    await atProposal(p, async ({ page, changing, errors }) => {
      const change = page.getByRole("region", { name: "The change" });
      await change.getByRole("table").first().waitFor();
      // The lines are the repository's own diff of the proposal's commit.
      const rows = change.getByRole("row");
      expect(await rows.count()).toBeGreaterThan(1);
      expect(await change.innerText()).toMatch(
        /\d+ files? · \d+ lines? put in/,
      );
      expect(
        await change.locator('[data-kind="added"]').count(),
      ).toBeGreaterThan(0);
      const checks = await page
        .getByRole("list", { name: "What was checked of the change" })
        .innerText();
      expect(checks).toMatch(/No control loosened[\s\S]*factory validates/);
      // Three tasks failed a check: each is a row that leads to its event.
      const signals = page.getByRole("list", {
        name: "The signals behind the proposal",
      });
      expect(await signals.getByRole("link").count()).toBe(3);
      expect(await signals.innerText()).toMatch(/check failed/);
      expect(
        await page
          .getByRole("list", {
            name: "What happened to the proposal, newest first",
          })
          .innerText(),
      ).toMatch(/Proposed[\s\S]*Started/);
      // Nothing on the page names a folder of this machine.
      const text = await main(page);
      expect(text).not.toContain(p.home);
      expect(text).not.toMatch(/(^|\s)\/(Users|home|private|tmp|var)\//);
      await shot(page, "open");
      expect(changing).toEqual([]);
      expect(errors).toEqual([]);
    });
  });

  it("a click on Reject dismisses it as the person who started the control room", async () => {
    const p = await proposed();
    await atProposal(p, async ({ page, changing, errors }) => {
      // The form is there before the server has said who the page acts as: its words come after.
      await answer(page)
        .getByText(/dismisses the proposal, as you\./)
        .waitFor();
      expect(await answer(page).innerText()).not.toContain("Locked");
      await answer(page).getByRole("tab", { name: "Reject" }).click();
      await answer(page)
        .getByRole("textbox", { name: "Why (optional)" })
        .fill("applied by hand");
      await expect
        .poll(() => answer(page).innerText())
        .toContain(
          `ofs improve dismiss ${p.proposal} --reason 'applied by hand' --factory ${p.factoryId}`,
        );
      await shot(page, "reject");
      await answer(page)
        .getByRole("button", { name: "Reject the proposal" })
        .click();
      // The form goes when the proposal was read again; the record's words stand in its place.
      await expect
        .poll(() => answer(page).innerText())
        .toMatch(/Dismissed by sam: applied by hand\./);
      expect(await main(page)).toMatch(
        /Dismissed\s+sam · now · applied by hand/,
      );
      await shot(page, "dismissed");
      expect(changing).toEqual([`POST ${DISMISS_PATH}`]);
      expect(errors).toEqual([]);
    });
    const [record] = proposalsOf(p);
    expect(record?.current).toBe("dismissed");
    expect(record?.dismissed).toMatchObject({
      by: "sam",
      reason: "applied by hand",
    });
  });

  it("a control room that only reads shows it locked, with the command, and sends nothing", async () => {
    const p = await proposed({ git: false });
    await atProposal(
      p,
      async ({ page, changing }) => {
        // The mark is drawn once the server has said that the page acts as nobody.
        await answer(page).getByText("Locked", { exact: true }).waitFor();
        expect(await answer(page).innerText()).toMatch(
          /Locked[\s\S]*--read-only/,
        );
        // Outside git the change is a patch: its lines are shown all the same.
        await page
          .getByRole("region", { name: "The change" })
          .getByRole("table")
          .first()
          .waitFor();
        await answer(page).getByRole("tab", { name: "Reject" }).click();
        const button = answer(page).getByRole("button", {
          name: /Reject the proposal/,
        });
        expect(await button.getAttribute("aria-disabled")).toBe("true");
        await button.click({ force: true });
        expect(await answer(page).innerText()).toContain(
          `ofs improve dismiss ${p.proposal} --factory ${p.factoryId}`,
        );
        await shot(page, "locked");
        expect(changing).toEqual([]);
      },
      true,
    );
    expect(proposalsOf(p)[0]?.current).toBe("open");
  });
});
