/** The Tasks page and the Dashboard in a state of the plans, for the tests of this folder. */
import { act, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import type { OpenStream } from "../data/live.ts";
import { madeUpId } from "../data/made-up.ts";
import type { PageState } from "../pages/bench.ts";
import { seededServer } from "../shell/seed.ts";
import { Shell } from "../shell/shell.tsx";
import { BOARD_STATES } from "./seed-board.ts";
import { DRAFT_STATES } from "./seed-drafts.ts";
import { PLAN_STATES, PLAN_WAY_STATES } from "./seed.ts";

export const FACTORY = madeUpId("storefront", 0);

export const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

const STATES = new Map([
  ...PLAN_STATES,
  ...PLAN_WAY_STATES,
  ...DRAFT_STATES,
  ...BOARD_STATES,
]);

export const stateOf = (id: string): PageState => {
  const state = STATES.get(id);
  if (state === undefined) throw new Error(`no state ${id}`);
  return state;
};

/** Opens a page in a state; `tell` says a message of the live stream. */
export async function open(page: "tasks" | "dashboard", given: PageState) {
  const server = seededServer(`${page}/it`, {
    [page]: new Map([["it", given]]),
  });
  if (server === undefined) throw new Error("no server");
  const streams: ReturnType<OpenStream>[] = [];
  const services = {
    ...server.services,
    openStream: () => {
      const stream = server.services.openStream();
      streams.push(stream);
      return stream;
    },
  };
  render(<Shell services={services} />);
  await act(() =>
    Promise.all([
      import("../pages/tasks/tasks.tsx"),
      import("../pages/dashboard/dashboard.tsx"),
    ]),
  );
  await pass();
  return {
    services,
    /** Every act the page sent: its path and its body. */
    sent: server.sent,
    tell: async (type: string, data: Readonly<Record<string, string>>) => {
      for (const stream of streams)
        act(
          () =>
            void stream.dispatchEvent(
              new MessageEvent(type, { data: JSON.stringify(data) }),
            ),
        );
      await pass();
    },
  };
}

export const main = () => screen.getByRole("main");
export const plans = () => within(screen.getByRole("list", { name: "Plans" }));
export const heads = () => [
  ...main().querySelectorAll<HTMLElement>("button.ofs-plans-head"),
];
export const button = (name: RegExp) => screen.getByRole("button", { name });
export const isOpen = (name: RegExp) =>
  button(name).getAttribute("aria-expanded") === "true";
/** The row of the task with that key. */
export const row = (key: string) => {
  const found = within(main()).getByText(key).closest("li");
  if (found === null) throw new Error(`no row ${key}`);
  return within(found);
};
