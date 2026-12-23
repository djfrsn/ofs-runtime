/**
 * The zone and the clock the root suite runs with. In this folder because its files run in both
 * projects of `vitest.config.ts`.
 */
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.unstubAllEnvs());

it("runs in UTC, in winter and in summer", async () => {
  expect(new Date("2026-01-01T12:00:00Z").getTimezoneOffset()).toBe(0);
  expect(new Date("2026-07-01T12:00:00Z").getTimezoneOffset()).toBe(0);
  // A machine in UTC, as CI is, passes the lines above without the configuration's help.
  vi.stubEnv("TZ", "Asia/Kathmandu");
  await import("../../vitest.config.js");
  expect(process.env["TZ"]).toBe("UTC");
});

it("starts at OFS_TEST_NOW when it is set, and at the machine's present otherwise", () => {
  const start = process.env["OFS_TEST_NOW"];
  // `performance` is not faked: it gives the machine's present whatever `Date` says.
  const present = start
    ? Date.parse(start)
    : performance.timeOrigin + performance.now();
  expect(Math.abs(Date.now() - present)).toBeLessThan(5 * 60_000);
});
