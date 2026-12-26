// @module-tag ordinary
/** What a row of the Tasks page says of an application's guarantees, over its made-up server. */
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";

beforeEach(() => {
  vi.useFakeTimers();
  // The test DOM lays nothing out: the page is given a height here, and each row its own.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(49);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const row = (name: string) =>
  within(screen.getByRole("main"))
    .getAllByRole("listitem")
    .findLast((one) => one.textContent.includes(name))?.textContent;

test("a row says what became of the guarantees between how often it went back and its state", async () => {
  const server = seededServer("tasks/guarantees");
  if (server === undefined) throw new Error("no state tasks/guarantees");
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./tasks.tsx"));
  await act(() => vi.advanceTimersByTimeAsync(1000));
  expect(row("order-export")).toMatch(
    /sent back 1× ?.*Guarantee broke ?.*Implement/,
  );
  // At work and all kept, or without an answer: nothing is said.
  for (const quiet of ["search-index", "address-book"]) {
    expect(row(quiet)).toBeDefined();
    expect(row(quiet)).not.toMatch(/kept|broke/);
  }
});
