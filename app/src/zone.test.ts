/** The zone `app/vitest.config.ts` sets takes effect in the workers of this package. */
import { expect, it } from "vitest";

it("runs in UTC, in winter and in summer", () => {
  expect(new Date("2026-01-01T12:00:00Z").getTimezoneOffset()).toBe(0);
  expect(new Date("2026-07-01T12:00:00Z").getTimezoneOffset()).toBe(0);
});
