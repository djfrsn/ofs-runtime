/** The zone `vitest.browser.config.ts` sets takes effect in the process of the browser tests. */
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

it("runs in UTC, in winter and in summer", async () => {
  expect(new Date("2026-01-01T12:00:00Z").getTimezoneOffset()).toBe(0);
  expect(new Date("2026-07-01T12:00:00Z").getTimezoneOffset()).toBe(0);
  // A machine in UTC, as CI is, passes the lines above without the configuration's help.
  vi.stubEnv("TZ", "Asia/Kathmandu");
  await import("../../vitest.browser.config.js");
  expect(process.env["TZ"]).toBe("UTC");
});
