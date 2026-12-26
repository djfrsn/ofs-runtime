// @module-tag ordinary
/** The clock of the page: all that counts reads the same second, and what has ended stands still. */
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useClock } from "./clock.ts";

const START = Date.parse("2026-01-15T10:00:00.000Z");
const NOW = "2026-01-15T10:00:00.000Z";

beforeEach(() => void vi.useFakeTimers({ now: START }));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

function Count({ goes = true }: { readonly goes?: boolean }) {
  // The answer came with the first of them, however late the other is drawn.
  return <i>{(useClock(NOW, START, goes) - START) / 1000}</i>;
}

const said = (view: HTMLElement) =>
  [...view.querySelectorAll("i")].map((one) => one.textContent);

test("two places that began to count at different moments say the same second at every moment", async () => {
  const first = render(<Count />);
  await pass(600);
  const second = render(<Count />);
  for (let step = 0; step < 12; step += 1) {
    await pass(250);
    expect(said(second.container)).toEqual(said(first.container));
  }
  expect(said(first.container)).toEqual(["3"]);
});

test("what has ended does not go on, and no timer is left once nothing counts", async () => {
  const { container, unmount } = render(<Count goes={false} />);
  expect(vi.getTimerCount()).toBe(0);
  await pass(5000);
  expect(said(container)).toEqual(["0"]);
  unmount();
  const counting = render(<Count />);
  expect(vi.getTimerCount()).toBe(1);
  counting.unmount();
  expect(vi.getTimerCount()).toBe(0);
});
