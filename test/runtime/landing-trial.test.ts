/** A trial of the watch on main: this test fails on Windows on purpose and is taken out by it. */
import { expect, it } from "vitest";

it("runs on every system but Windows", () => {
  expect(process.platform).not.toBe("win32");
});
