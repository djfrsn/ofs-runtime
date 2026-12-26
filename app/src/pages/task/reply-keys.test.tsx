// @module-tag ordinary
/**
 * The menu of the workers in the box of a message, by keys that come faster than the page draws.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = () => act(() => vi.advanceTimersByTimeAsync(1000));

/** A key where the focus is. What is due at once is done; no timer and no frame passes. */
const press = (key: string) =>
  act(async () => {
    const at = document.activeElement ?? document.body;
    // The browser makes a click of Enter on a button; the menu does so on its own items.
    if (fireEvent.keyDown(at, { key }) && key === "Enter")
      if (at instanceof HTMLButtonElement) fireEvent.click(at);
    await Promise.resolve();
  });

test("a worker is chosen by keys that are faster than the page's next frame, and the words have the focus", async () => {
  const server = seededServer("task/message-sent");
  if (server === undefined) throw new Error("no state message-sent");
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass();
  act(() => screen.getByRole("button", { name: /^To / }).focus());
  await press("Enter");
  await press("r");
  await press("e");
  await press("v");
  await press("Enter");
  await pass();
  expect(screen.queryByRole("menu")).toBeNull();
  const words = screen.getByRole("textbox", { name: /^Message to/ });
  expect(words.getAttribute("aria-label")).toBe("Message to Review worker");
  expect(document.activeElement).toBe(words);
});
