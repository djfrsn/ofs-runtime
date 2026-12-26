/**
 * Changing settings by clicks, in a real browser on the real server over a scratch home: the
 * number of tasks at once, where the factory is read from, a plugin, and the browser's own notice
 * of a gate. What a click did is read back from the files of the home, and for the notice from the
 * browser's `Notification`. Nothing waits for a time.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { bindingsOf } from "../../../src/plugins/store.js";
import { readConfig } from "../../../src/registry/config.js";
import { PERSON, room } from "../../app/act-helpers.js";
import { NOTHING, rawPlugin, writePlugin } from "../../plugins/helpers.js";
import {
  factoryRepo,
  machine,
  register,
  started,
} from "../../runtime/factory-source-helpers.js";
import { personEnv, present, useTemp } from "../../runtime/helpers.js";
import { SHOTS } from "../helpers.js";
import { axeFinds } from "./measure-support.js";
import { inEachScheme, settled } from "./support.js";

const PAGE = join(import.meta.dirname, "../../../dist/app/page");
const PLUGIN = "example.counter";
const temp = useTemp();

let browser: Browser;
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
});
afterAll(() => browser?.close());

/** A home with one factory in git and one plugin that is enabled for it. */
async function home() {
  const m = machine(temp, "settings", "shop-factory");
  const repo = factoryRepo(temp("repo"), "shop-factory");
  expect((await register(m, repo)).code).toBe(0);
  const folder = writePlugin(temp("p"), PLUGIN, rawPlugin(NOTHING), {
    permissions: ["storage:own"],
  });
  for (const args of [
    ["link", folder],
    ["enable", PLUGIN, "--factory", "shop-factory"],
  ])
    expect((await m.run(["plugin", ...args])).code).toBe(0);
  const env = personEnv({ OFS_HOME: m.home });
  const { id } = present(readConfig(env).factories[0], "the factory");
  const file = join(m.home, "config.yaml");
  return { m, env, id, file };
}

/** The settings of a new home, in a browser that lets the page notify. */
async function atSettings(
  body: (at: {
    page: Page;
    origin: string;
    h: Awaited<ReturnType<typeof home>>;
  }) => Promise<void>,
): Promise<void> {
  const h = await home();
  const { origin } = await room(h.m.home, PERSON, { webRoot: PAGE });
  const context = await browser.newContext({
    viewport: { width: 1332, height: 900 },
  });
  await context.grantPermissions(["notifications"], { origin });
  try {
    await body({ page: await context.newPage(), origin, h });
  } finally {
    await context.close();
  }
}

/** Photographs what is open in both schemes, and holds it to axe. */
const looked = (page: Page, name: string) =>
  inEachScheme(page, async (scheme) => {
    await settled(page);
    await page.screenshot({
      path: join(SHOTS, `next-settings-act-${name}-${scheme}.png`),
    });
    expect(await axeFinds(page)).toEqual([]);
  });

it("a person changes the number of tasks and the source, and the rest of the file stays", async () => {
  await atSettings(async ({ page, origin, h }) => {
    const text = `# mine\n${readFileSync(h.file, "utf8")}`;
    writeFileSync(h.file, text);
    const { parallelRuns } = readConfig(h.env).limits;
    await page.goto(`${origin}/${h.id}/settings/machine`);
    await page.getByRole("button", { name: "One more" }).click();
    await expect
      .poll(() => readConfig(h.env).limits.parallelRuns)
      .toBe(parallelRuns + 1);

    // A number of its own; the machine's stays there to be changed.
    const slots = page.getByRole("region", { name: "Slots" });
    await slots
      .getByRole("button", { name: "Fewer slots for shop-factory" })
      .click();
    const total = slots.getByRole("row", { name: /^Total/ });
    await expect
      .poll(() => total.innerText())
      .toMatch(new RegExp(`0\\s+${parallelRuns}$`));
    // A step while the last one is not answered yet does nothing.
    await page
      .locator('.ofs-set-stepper[aria-busy="false"]')
      .getByText(`${parallelRuns + 1}`, { exact: true })
      .waitFor();
    await page.getByRole("button", { name: "One fewer" }).click();
    await expect
      .poll(() => readConfig(h.env).limits.parallelRuns)
      .toBe(parallelRuns);
    await looked(page, "slots");

    await page.getByRole("radio", { name: /^Branch/ }).click();
    const form = page.getByRole("form", { name: "Read from a branch" });
    await form.getByLabel("Branch").fill("main");
    await form.scrollIntoViewIfNeeded();
    expect(readConfig(h.env).factories[0]?.source).toBeUndefined();
    await looked(page, "source");
    await form.getByRole("button", { name: "Read from this branch" }).click();
    await form.waitFor({ state: "detached" });
    expect(readConfig(h.env).factories[0]?.source).toEqual({ branch: "main" });
    expect(readFileSync(h.file, "utf8")).toContain("# mine\n");
  });
});

it("a person disables a plugin and enables it again, after what it asks for", async () => {
  await atSettings(async ({ page, origin, h }) => {
    await page.goto(`${origin}/${h.id}/settings/integrations`);
    await page
      .getByRole("button", { name: /^Disable on this factory/ })
      .click();
    const enable = page.getByRole("button", {
      name: /^Enable on this factory/,
    });
    await enable.waitFor();
    expect(bindingsOf(PLUGIN, h.env)).toEqual([]);
    await looked(page, "disabled");

    await enable.click();
    const asked = page.getByRole("dialog");
    await asked.getByText("storage:own").waitFor();
    await looked(page, "enable");
    await asked.getByRole("button", { name: "Enable", exact: true }).click();
    await page
      .getByRole("button", { name: /^Disable on this factory/ })
      .waitFor();
    expect(bindingsOf(PLUGIN, h.env)).toHaveLength(1);
  });
});

it("tells the person through the browser when a gate opens, once they turned it on", async () => {
  await atSettings(async ({ page, origin, h }) => {
    const told: string[] = [];
    await page.exposeFunction("toldOf", (title: string) => told.push(title));
    // The browser's own, which also says what it was made with. Playwright's headless shell (CI's
    // browser) goes on saying `denied` in `permission` after it has answered `granted`, where any
    // other browser says what it answered: so does this one.
    await page.addInitScript(`
      let answered;
      window.Notification = class extends window.Notification {
        static get permission() { return answered ?? super.permission; }
        static async requestPermission() { return (answered = await super.requestPermission()); }
        constructor(title, options) { super(title, options); window.toldOf(title); }
      };`);
    await page.goto(`${origin}/${h.id}/settings/integrations`);
    const turned = page.getByRole("switch", {
      name: "Notify through the system",
    });
    await turned.click();
    await expect.poll(() => turned.getAttribute("aria-checked")).toBe("true");
    await started(h.m);
    // The server looks for events twice a second and the page gathers them before it reads.
    await expect.poll(() => told.length, { timeout: 10_000 }).toBe(1);
  });
});
