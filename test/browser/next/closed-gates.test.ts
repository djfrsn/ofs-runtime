/**
 * A gate that did not open, on the page of a real task: a real browser on the real server over a
 * scratch home, where a task ran past a gate that its command kept closed. The page sends nothing
 * but GETs.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { registerFactory } from "../../../src/registry/registry.js";
import { room } from "../../app/act-helpers.js";
import {
  cli,
  fakeDrivers,
  personEnv,
  sampleRules,
  taskIdFrom,
  writeFactory,
} from "../../runtime/helpers.js";
import { SHOTS } from "../helpers.js";
import { openEarlier } from "./shell-support.js";
import { settled } from "./support.js";

/** The page as built (`npm run test:browser` builds first). */
const PAGE = join(import.meta.dirname, "../../../dist/app/page");

let browser: Browser;
const dirs: string[] = [];
beforeAll(async () => {
  const channel = process.env["OFS_UI_BROWSER"] ?? "chrome";
  browser = await chromium.launch(channel === "chromium" ? {} : { channel });
});
afterAll(async () => {
  await browser?.close();
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

it("the page of a task says of a gate its command kept closed that it was not opened, among the stages and on the path", async () => {
  const root = mkdtempSync(join(tmpdir(), "ofs-next-closed-gates-"));
  dirs.push(root);
  const home = join(root, "home");
  await registerFactory(
    writeFactory(join(root, "factory"), {
      name: "closed-gate-factory",
      repositories: [],
      shipGateXOfs: '            openIf:\n              run: "exit 3"\n',
    }),
    { env: personEnv({ OFS_HOME: home }) },
  );
  const started = await cli(
    ["run", "make a change", "--factory", "closed-gate-factory"],
    { home, driverFactory: fakeDrivers(sampleRules()).factory },
  );
  expect(started.code, started.err).toBe(0);
  const r = await room(home, undefined, { webRoot: PAGE });
  const context = await browser.newContext({
    viewport: { width: 1332, height: 1100 },
  });
  try {
    const page = await context.newPage();
    const changing: string[] = [];
    const errors: string[] = [];
    page.on("request", (request) => {
      if (request.method() !== "GET") changing.push(request.url());
    });
    page.on("console", (m) => {
      if (m.type() === "error") errors.push(m.text());
    });
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    await page.goto(`${r.origin}/#/task/${taskIdFrom(started.out)}`);
    await openEarlier(page);
    const line = page.locator(".ofs-gate-line");
    await line.waitFor();
    await settled(page);
    expect((await line.innerText()).replace(/\s+/g, " ")).toBe(
      "ship Not opened",
    );
    await line.locator(".ofs-says-more").hover();
    const card = page.getByRole("tooltip");
    await card.waitFor();
    expect((await card.innerText()).replace(/\s+/g, " ")).toBe(
      "After Implement Command exit 3 Exit code 3",
    );
    await page.mouse.move(0, 0);
    await card.waitFor({ state: "detached" });
    const step = page.locator('.ofs-path > li[data-state="closed"]');
    expect((await step.innerText()).replace(/\s+/g, " ")).toContain(
      "ship : passed without being opened not opened",
    );
    // Dashes, on the line and on the ring of its step: neither reads as an answer.
    const edge = (selector: string) =>
      page.evaluate(
        `getComputedStyle(document.querySelector(${JSON.stringify(selector)})).borderTopStyle`,
      );
    expect(await edge(".ofs-gate-line")).toBe("dashed");
    expect(
      await edge('.ofs-path > li[data-state="closed"] .ofs-path-dot'),
    ).toBe("dashed");
    await page.screenshot({ path: join(SHOTS, "next-closed-gate.png") });
    expect(changing).toEqual([]);
    expect(errors).toEqual([]);
  } finally {
    await context.close();
  }
});
