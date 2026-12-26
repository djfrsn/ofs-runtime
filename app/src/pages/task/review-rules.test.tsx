// @module-tag ordinary
/** A review by a factory's own rules, in the frame over the made-up server (docs/review.md). */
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
import { openEarlier } from "./earlier.testing.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

test("a finding of a kind this page has no words for stands under its own name", async () => {
  const server = seededServer("task/review-loop");
  if (server === undefined) throw new Error("no such state");
  const ask = async (path: string) => {
    const answer = await server.services.ask(path);
    if (!path.endsWith("/course")) return answer;
    const text = await answer.text();
    return new Response(
      text.replaceAll('"blocks":"criterion"', '"blocks":"missing-test"'),
    );
  };
  render(<Shell services={{ ...server.services, ask }} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await act(() => vi.advanceTimersByTimeAsync(1000));
  openEarlier();
  const [review] = screen.getAllByRole("button", { name: "Review" });
  if (review === undefined) throw new Error("no review");
  fireEvent.click(review);
  expect(screen.getByRole("main").textContent).toContain(
    "High · blocks missing-test",
  );
});
