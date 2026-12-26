/**
 * The label walk by keys, in a real browser on the real server over a copy of the fixture home:
 * a person labels every sample of a scorer, the verdicts come after the last label of the walk, the
 * labels and the agreement record are written, and a server that only reads takes none.
 */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "playwright";
import { chromium, type Browser } from "playwright";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { LABEL_PATH } from "../../../src/app/act-label.js";
import { PERSON, room } from "../../app/act-helpers.js";
import { closeHolders } from "../../runtime/helpers.js";
import { FIXTURE_HOOK_MS } from "../../ui/helpers.js";
import { browserFixture, SHOTS, withExperimental } from "../helpers.js";

/** The page as built (`npm run test:browser` builds first). */
const PAGE = join(import.meta.dirname, "../../../dist/app/page");

let browser: Browser;
let fixture: Awaited<ReturnType<typeof browserFixture>>;
let docs: string;
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
  fixture = await browserFixture();
  docs = fixture.manifest.factories["docs"]?.id ?? "";
}, FIXTURE_HOOK_MS);
afterEach(closeHolders);
afterAll(async () => {
  await browser?.close();
  if (fixture !== undefined)
    rmSync(fixture.dir, { recursive: true, force: true });
});

const kept = (scorer: string, file: string) =>
  join(fixture.manifest.home, "factories", docs, "scorers", scorer, file);

async function onWalk(
  scorer: string,
  readOnly: boolean,
  body: (
    page: Page,
    seen: { changing: string[]; errors: string[] },
  ) => Promise<void>,
) {
  const r = await room(fixture.manifest.home, PERSON, {
    webRoot: PAGE,
    readOnly,
  });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 960 },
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
    await page.goto(`${r.origin}/${docs}/scorers/${scorer}/label`);
    await page.locator("main h1").waitFor();
    await body(page, { changing, errors });
  } finally {
    await context.close();
  }
}

const shot = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `next-label-walk-${name}.png`) });
const main = (page: Page) => page.locator("main").innerText();

describe("the label walk, by keys", () => {
  it("a control room that only reads shows the sample and takes no label", async () => {
    await onWalk("docs-quality", true, async (page, { changing }) => {
      await page.getByRole("radio").first().waitFor();
      expect(await page.getByRole("radio").first().isDisabled()).toBe(true);
      await page.keyboard.press("1");
      expect(await main(page)).toContain("ofs score agreement docs-quality");
      expect(await main(page)).not.toContain("The judge said");
      await shot(page, "read-only");
      expect(changing).toEqual([]);
    });
    expect(existsSync(kept("docs-quality", "labels.json"))).toBe(false);
  });

  it("a person labels both samples of a scorer by keys; two of the twenty it needs are no whole walk, so no verdict shows", async () => {
    await onWalk("clarity", false, async (page, { changing, errors }) => {
      await page.getByRole("radio").first().waitFor();
      expect(await main(page)).toContain("0 of 20 labelled");
      expect(await main(page)).toContain("Task 1 of 2");
      expect(await main(page)).not.toContain("The judge said");
      await shot(page, "asked");
      await page.keyboard.press("1");
      await page.getByText("Saved as your label: sam · in this app.").waitFor();
      expect(await main(page)).toContain("1 more to label.");
      expect(await main(page)).not.toMatch(/You (dis)?agree/);
      await shot(page, "answered");
      // The way on has the focus: Enter goes to the next sample.
      await page.keyboard.press("Enter");
      await page.getByText("Task 2 of 2").waitFor();
      expect(await main(page)).not.toMatch(/You (dis)?agree/);
      await page.keyboard.press("2");
      await page
        .getByText("What the judge said shows once 20 have one.")
        .waitFor();
      expect(await main(page)).not.toMatch(/You (dis)?agree/);
      await page.keyboard.press("Enter");
      await page.getByText(/2 of the 20 its validation needs/).waitFor();
      await shot(page, "too-few");
      expect(changing).toEqual([`POST ${LABEL_PATH}`, `POST ${LABEL_PATH}`]);
      expect(errors).toEqual([]);
    });
    const { labels } = z
      .object({
        labels: z.record(
          z.string(),
          z.object({
            label: z.string(),
            channel: z.string(),
            actor: z.unknown(),
          }),
        ),
      })
      .parse(JSON.parse(readFileSync(kept("clarity", "labels.json"), "utf8")));
    const given = Object.values(labels);
    expect(given.map(({ label }) => label).toSorted()).toEqual([
      "clear",
      "unclear",
    ]);
    for (const one of given) {
      expect(one.channel).toBe("control-room");
      expect(one.actor).toEqual({
        kind: "person",
        name: "sam",
        via: "control-room",
      });
    }
    expect(existsSync(kept("clarity", "agreement.json"))).toBe(false);
  });

  it("the label that completes a walk writes the agreement record, and the page says what it says", async () => {
    await onWalk("docs-quality", false, async (page, { errors }) => {
      await page.getByRole("radio").first().waitFor();
      // The scorer is validated, and all the same nothing shows before the last label.
      expect(await main(page)).toContain("0 of 2 labelled");
      await page.getByRole("radio", { name: /solid/ }).click();
      await page.getByText("1 more to label.").waitFor();
      expect(await main(page)).not.toMatch(/You (dis)?agree/);
      await page.getByRole("button", { name: "Next task" }).click();
      await page.getByText("Task 2 of 2").waitFor();
      await page.getByRole("radio", { name: /solid/ }).click();
      const said = page.getByRole("table", { name: "The judge's verdicts" });
      await said.waitFor();
      expect(await said.getByText(/^You (dis)?agree$/).count()).toBe(2);
      await shot(page, "over");
      await page.getByRole("button", { name: "Done" }).click();
      await page
        .getByText("The walk is over: 2 samples have your label.")
        .waitFor();
      expect(await main(page)).toMatch(
        /You are on the judge's side for \d of \d tasks it failed and \d of \d it passed/,
      );
      await shot(page, "done");
      expect(errors).toEqual([]);
    });
    const record = JSON.parse(
      readFileSync(kept("docs-quality", "agreement.json"), "utf8"),
    );
    expect(record.n).toBe(2);
  });
});
