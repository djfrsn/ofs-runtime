/** The zone `vitest.browser.config.ts` sets takes effect in the process of the browser tests. */
import { expect, it } from "vitest";

it("runs in UTC, in winter and in summer", () => {
  expect(new Date("2026-01-01T12:00:00Z").getTimezoneOffset()).toBe(0);
  expect(new Date("2026-07-01T12:00:00Z").getTimezoneOffset()).toBe(0);
});
