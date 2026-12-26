// @module-tag ordinary
/**
 * `npm run check:browser`, which `ofs doctor` runs, starts the browser these tests start and names
 * it. That it cannot is in `test/runtime/doctor-browser.test.ts`.
 */
import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

it("names the browser the browser tests use", () => {
  const ran = spawnSync(process.execPath, ["scripts/check-browser.mjs"], {
    encoding: "utf8",
  });
  expect(ran.stdout).toMatch(
    /^(Google Chrome|Microsoft Edge|Playwright's Chromium) \d[\d.]+\n$/,
  );
  expect(ran.status).toBe(0);
});
