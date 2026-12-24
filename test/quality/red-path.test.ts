import { expect, it } from "vitest";

// Temporary: shows on CI that one failed test fails both required checks. Reverted next.
it("fails on purpose", () => {
  expect(1).toBe(2);
});
