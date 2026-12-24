/**
 * A failing test put on main on purpose, on 2026-12-24, to time how long the factory takes to
 * notice a red main and put its revert in. The factory removes it by reverting this commit.
 */
import { expect, it } from "vitest";

it("main is green (this fails on purpose: a timed trial of the watch on main)", () => {
  expect("red").toBe("green");
});
