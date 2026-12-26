// @module-tag ordinary
/** The groups a factory's file names, on the page: opened, closed, and what is chosen in one. */
import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  boxes,
  chosen,
  main,
  node,
  open,
  panel,
  press,
} from "./blueprint.testing.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const ids = () => boxes().map((one) => one.dataset["id"]);

test("a closed group says its name, its stages, the tasks in it and that a person decides; opening brings them back", async () => {
  await open("groups");
  const before = ids();
  expect(before).toEqual(
    expect.arrayContaining(["group:implement", "group:ship", "stage:ship"]),
  );
  await press(node(/^Group Land$/));
  const land = node(
    /^Group Land, 3 stages, 1 waiting on a person, a person decides inside$/,
  );
  expect(land.getAttribute("aria-expanded")).toBe("false");
  for (const name of ["ship", "land", "merge"])
    expect(ids()).not.toContain(`stage:${name}`);
  await press(node(/^Group Build$/));
  // No person decides in it: its gate asks only when the agent needs it.
  expect(node(/^Group Build, 2 stages, 3 tasks here$/)).toBeTruthy();
  await press(land);
  await press(node(/^Group Build, /));
  expect(ids()).toEqual(before);
});

test("a stage outside its group says the group's name; one without a label says nothing", async () => {
  await open("groups");
  expect(node(/^Stage Mended, .*group Repair main$/)).toBeTruthy();
  expect(node(/^Stage Criteria, /).textContent).not.toMatch(/group/i);
});

test("a stage chosen in the panel opens its group, and closing the group lets go of it", async () => {
  await open("groups");
  await press(node(/^Group Land$/));
  await press(within(panel()).getByRole("button", { name: /^Land/ }));
  expect(chosen()).toEqual(["stage:land"]);
  expect(node(/^Group Land$/).getAttribute("aria-expanded")).toBe("true");
  await press(node(/^Group Land$/));
  expect(chosen()).toEqual([]);
  expect(panel().getAttribute("aria-label")).toBe("About the blueprint");
});

test("a blueprint without labels has no box, and nothing on the page speaks of one", async () => {
  await open("landing");
  expect(ids().filter((id) => id?.startsWith("group:"))).toEqual([]);
  expect(
    main().querySelector(".kit-diagram-frame, .kit-diagram-tag"),
  ).toBeNull();
  expect(screen.getByRole("main").textContent).not.toMatch(/\b(group|label)/i);
});
