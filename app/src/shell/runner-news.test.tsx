// @module-tag ordinary
/** That what is shown is read again when a runner starts or stops: no event of a task tells of it. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { useRunnerNews } from "./runner-news.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function watched(first: boolean | undefined) {
  const client = new QueryClient();
  const read = vi.spyOn(client, "invalidateQueries");
  const wrapper = ({ children }: { readonly children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { rerender } = renderHook(
    ({ alive }: { readonly alive: boolean | undefined }) =>
      useRunnerNews(
        alive === undefined ? undefined : { machine: { runtimeAlive: alive } },
      ),
    { wrapper, initialProps: { alive: first } },
  );
  return { read, say: (alive: boolean | undefined) => rerender({ alive }) };
}

test("the first answer is no news", () => {
  const { read, say } = watched(undefined);
  say(true);
  say(true);
  expect(read).not.toHaveBeenCalled();
});

test("a runner that stopped is read of at once, and again when what it held is free", () => {
  const { read, say } = watched(true);
  say(false);
  expect(read).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(65_000);
  expect(read).toHaveBeenCalledTimes(2);
});

test("one that is back before that is read of once more, and not later", () => {
  const { read, say } = watched(true);
  say(false);
  say(true);
  expect(read).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(120_000);
  expect(read).toHaveBeenCalledTimes(2);
});
