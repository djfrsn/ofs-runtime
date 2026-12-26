/**
 * Drafting and publishing a scorer, in a real browser on the real server. The factory is in a
 * scratch git repository whose remote is a bare repository in a temporary folder, and `gh` is the
 * tests' fake (`test/app/draft-scratch.ts`): the branch goes nowhere else and no pull request is
 * opened anywhere.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  DRAFT_CHECK_PATH,
  DRAFT_PUBLISH_PATH,
} from "../../../src/app/act-draft.js";
import { PERSON, room } from "../../app/act-helpers.js";
import { DRAFT_PR_URL, scratch } from "../../app/draft-scratch.js";
import { gitIn, useTemp } from "../../runtime/helpers.js";
import { SHOTS, withExperimental } from "../helpers.js";

/** The page as built (`npm run test:browser` builds first). */
const PAGE = join(import.meta.dirname, "../../../dist/app/page");

const temp = useTemp();
let browser: Browser;
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
});
afterAll(() => browser?.close());

const shot = (page: Page, name: string) =>
  page.screenshot({ path: join(SHOTS, `next-scorer-new-${name}.png`) });
const main = (page: Page) => page.locator("main").innerText();

describe("a new scorer, drafted and published from the page", () => {
  it("the form writes the file, the runtime validates the factory with it, and publishing is one commit on a branch with a pull request", async () => {
    const s = await scratch(temp, "draft-browser");
    const before = {
      head: gitIn(s.repo, "rev-parse", "HEAD"),
      branch: gitIn(s.repo, "branch", "--show-current"),
      status: gitIn(s.repo, "status", "--porcelain"),
    };
    const r = await room(s.home, { ...PERSON, ...s.gh.env }, { webRoot: PAGE });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1500 },
    });
    try {
      const page = await context.newPage();
      await withExperimental(page);
      const changing: string[] = [];
      const errors: string[] = [];
      page.on("request", (request) => {
        if (request.method() !== "GET")
          changing.push(new URL(request.url()).pathname);
      });
      page.on("pageerror", (e) => errors.push(e.message));
      await page.goto(r.origin);
      await page.getByRole("link", { name: "Scorers" }).first().click();
      await page.getByRole("link", { name: "New scorer" }).click();
      await page.getByRole("heading", { name: "New scorer" }).waitFor();
      await shot(page, "blank");

      await page.getByRole("textbox", { name: "Name" }).fill("change-quality");
      await page
        .getByRole("textbox", { name: "Description" })
        .fill("Whether the change does what was asked.");
      await page
        .getByRole("textbox", { name: "What it grades" })
        .fill("Pass when the change does what the request asks, and no more.");
      await page.getByRole("radio", { name: "50%" }).check();
      // A stage the blueprint does not have cannot be picked: the form lists the blueprint's own.
      await page.getByRole("checkbox", { name: "Implement" }).check();
      const file = page.getByRole("region", {
        name: "scorers/change-quality/scorer.md",
      });
      expect(await file.innerText()).toContain("samplingRate: 50");
      expect(changing).toEqual([]);

      await page.getByRole("button", { name: "Validate" }).click();
      await page.getByText("The factory validates with this file.").waitFor();
      await shot(page, "validated");
      expect(changing).toEqual([DRAFT_CHECK_PATH]);
      // Validating wrote nothing.
      expect(existsSync(join(s.repo, "scorers"))).toBe(false);
      expect(gitIn(s.repo, "branch", "--list", "ofs/*")).toBe("");

      await page
        .getByRole("button", { name: "Publish as a pull request" })
        .click();
      const link = page.getByRole("link", { name: /^Pull request \d+, Open/ });
      await link.waitFor();
      await shot(page, "published");
      expect(await link.getAttribute("href")).toBe(DRAFT_PR_URL);
      expect(changing).toEqual([DRAFT_CHECK_PATH, DRAFT_PUBLISH_PATH]);
      const said = await main(page);
      expect(said).toContain("on the branch ofs/draft-scorer-change-quality");
      expect(said).not.toContain(s.repo);
      expect(said).not.toContain(s.home);
      expect(errors).toEqual([]);
    } finally {
      await context.close();
    }
    // The remote has the branch: one commit on main, which adds the one file.
    const remote = s.remote ?? "";
    const branch = "refs/heads/ofs/draft-scorer-change-quality";
    expect(gitIn(remote, "diff", "--name-status", `${branch}~1`, branch)).toBe(
      "A\tscorers/change-quality/scorer.md",
    );
    expect(gitIn(remote, "rev-parse", `${branch}~1`)).toBe(before.head);
    expect(gitIn(remote, "rev-parse", "refs/heads/main")).toBe(before.head);
    // The person's working copy is as it was.
    expect({
      head: gitIn(s.repo, "rev-parse", "HEAD"),
      branch: gitIn(s.repo, "branch", "--show-current"),
      status: gitIn(s.repo, "status", "--porcelain"),
    }).toEqual(before);
    expect(s.gh.calls().map(({ args }) => args.slice(0, 2))).toEqual([
      ["pr", "create"],
    ]);
  });
});
