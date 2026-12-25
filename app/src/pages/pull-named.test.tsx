/** A pull request is named by the same mark on every page that lists tasks, and no page asks more for it. */
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../shell/seed.ts";
import { Shell } from "../shell/shell.tsx";

beforeEach(() => {
  vi.useFakeTimers();
  // The test DOM lays nothing out, and the list of tasks draws the rows that are in view.
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(900);
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(49);
  document.documentElement.style.setProperty("--ofs-size-long-row", "48px");
});

afterEach(() => {
  cleanup();
  document.documentElement.removeAttribute("style");
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const pass = () => act(() => vi.advanceTimersByTimeAsync(1000));

async function open(state: string) {
  const server = seededServer(state);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { services } = server;
  const asked: string[] = [];
  const ask: typeof services.ask = (path, ...rest) => {
    asked.push(path);
    return services.ask(path, ...rest);
  };
  render(<Shell services={{ ...services, ask }} />);
  await act(() =>
    Promise.all([
      import("./tasks/tasks.tsx"),
      import("./inbox/inbox.tsx"),
      import("./dashboard/dashboard.tsx"),
    ]),
  );
  await pass();
  await pass();
  return asked;
}

const PAGES = [
  ["tasks/one-of-each", "Pull request 145, Ready to merge", "/api/tasks"],
  ["tasks/board", "Pull request 145, Ready to merge", "/api/tasks"],
  ["inbox/waiting", "Pull request 145, Ready to merge", "/api/inbox"],
  ["inbox/answered", "Pull request 146, Merged", "/api/inbox"],
  ["dashboard/one-of-each", "Pull request 144, Checks failed", "/api/overview"],
] as const;

test.each(PAGES)(
  "%s names one by its mark, in the one answer it reads",
  async (state, name, path) => {
    const asked = await open(state);
    const mark = screen.getByRole("link", {
      name: `${name} (opens in a new tab)`,
    });
    expect(mark.querySelector(".ofs-pull-mark-sign")).not.toBeNull();
    expect(mark.closest("li")?.querySelector(".ofs-pull-tally")).not.toBeNull();
    // A link holds no link: the row's own is beside it.
    expect(mark.parentElement?.closest("a")).toBeNull();
    expect(asked.filter((one) => one.startsWith(path)).length).toBe(1);
    expect(asked.filter((one) => one.includes("pull"))).toEqual([]);
  },
);
