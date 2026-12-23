/**
 * The zone and the clock the root suite runs with. In this folder because its files run in both
 * projects of `vitest.config.ts`.
 */
import { expect, it } from "vitest";

it("runs in UTC, in winter and in summer", () => {
  expect(new Date("2026-01-01T12:00:00Z").getTimezoneOffset()).toBe(0);
  expect(new Date("2026-07-01T12:00:00Z").getTimezoneOffset()).toBe(0);
});

it("starts at OFS_TEST_NOW when it is set, and at the machine's present otherwise", () => {
  const start = process.env["OFS_TEST_NOW"];
  // `performance` is not faked: it gives the machine's present whatever `Date` says.
  const present = start
    ? Date.parse(start)
    : performance.timeOrigin + performance.now();
  expect(Math.abs(Date.now() - present)).toBeLessThan(5 * 60_000);
});
