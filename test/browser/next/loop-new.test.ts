/**
 * A new self-improvement loop from the form, and its switch, in a real browser on the real server
 * over a scratch home: what stands in the factory's folder after each is what the page showed.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { type Browser, chromium } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import {
  AUTOMATION_CREATE_PATH,
  AUTOMATION_SWITCH_PATH,
} from "../../../src/app/act-automation-file.js";
import { registerFactory } from "../../../src/registry/registry.js";
import { PERSON, room } from "../../app/act-helpers.js";
import { personEnv, useTemp, writeFactory } from "../../runtime/helpers.js";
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

it("a person makes a loop, which is written off, and switches it on from its page", async () => {
  const home = temp("loop-home");
  const factory = writeFactory(temp("loop"), {
    name: "loop-factory",
    repositories: [],
  });
  await registerFactory(factory, { env: personEnv({ OFS_HOME: home }) });
  const file = join(factory, "automations/failed-checks/automation.md");
  const r = await room(home, PERSON, { webRoot: PAGE });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
  });
  try {
    const page = await context.newPage();
    await withExperimental(page);
    const sent: string[] = [];
    const errors: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET")
        sent.push(new URL(request.url()).pathname);
    });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(r.origin);
    await page.getByRole("link", { name: "Self-improvement" }).first().click();
    await page.getByRole("link", { name: "New loop" }).click();
    await page
      .getByRole("heading", { name: "New self-improvement loop" })
      .waitFor();

    const create = page.getByRole("button", { name: "Create loop" });
    await create.click();
    await page.getByText("A loop needs a name.").waitFor();
    expect(sent).toEqual([]);

    await page.getByRole("textbox", { name: "Name" }).fill("Failed checks");
    await page
      .getByRole("combobox", { name: "Problem", exact: true })
      .selectOption("Rejected output");
    await page
      .getByRole("textbox", { name: "What to tell it" })
      .fill("Find the cause.");
    await create.click();
    await page.getByRole("heading", { name: "Failed checks" }).waitFor();
    expect(new URL(page.url()).pathname).toMatch(
      /\/automations\/failed-checks$/,
    );
    const written = readFileSync(file, "utf8");
    expect(written).toContain("enabled: false");
    expect(written).toContain('problems: "output-rejected"');
    expect(written).toContain("Find the cause.");

    const toggle = page.getByRole("switch", {
      name: /^(On|Off): Failed checks$/,
    });
    expect(await toggle.isChecked()).toBe(false);
    await toggle.click();
    const dialog = page.getByRole("dialog", { name: /^Switch/ });
    await dialog.getByText("enabled: true").waitFor();
    await page.screenshot({ path: join(SHOTS, "next-loop-new-switch.png") });
    expect(readFileSync(file, "utf8")).toBe(written);
    await dialog.getByRole("button", { name: "Switch on" }).click();
    await page.getByText("Failed checks is switched on").first().waitFor();
    await expect.poll(() => toggle.isChecked()).toBe(true);
    expect(readFileSync(file, "utf8")).toBe(
      written.replace("enabled: false", "enabled: true"),
    );
    expect(sent).toEqual([AUTOMATION_CREATE_PATH, AUTOMATION_SWITCH_PATH]);
    expect(existsSync(join(home, "setting-changes.jsonl"))).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
