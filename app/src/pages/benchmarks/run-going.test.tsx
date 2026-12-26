/** What the page of a run that waits, goes on or was cancelled says and does. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  BENCH_CANCEL_PATH,
  BENCH_NOW_PATH,
} from "../../../../src/app/act-bench.ts";
import type { BenchRunResponse } from "../../../../src/ui/server/api/bench-run-types.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { benchRunPath } from "./bench-reads.ts";
import { GOING_RUN } from "./run-seed.ts";
import { SHOP } from "./seed.ts";

const WIDE = window.innerWidth;
beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  window.innerWidth = WIDE;
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Opens a state; `tell` says that a run of the factory changed, after which the run is `next`. */
async function open(state: string) {
  const server = seededServer(`benchmarks/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const streams: EventTarget[] = [];
  let next: BenchRunResponse | undefined;
  render(
    <Shell
      services={{
        ...server.services,
        openStream: (...asked) => {
          const stream = server.services.openStream(...asked);
          if (stream instanceof EventTarget) streams.push(stream);
          return stream;
        },
        ask: (path, ...rest) =>
          next !== undefined && path === benchRunPath(GOING_RUN.runId)
            ? Promise.resolve(new Response(JSON.stringify(next)))
            : server.services.ask(path, ...rest),
      }}
    />,
  );
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./benchmarks.tsx"));
  await pass();
  return {
    sent: server.sent,
    tell: async (run: BenchRunResponse) => {
      next = run;
      const data = JSON.stringify({ factoryId: SHOP.id });
      for (const stream of streams)
        stream.dispatchEvent(new MessageEvent("bench", { data }));
      await pass();
    },
  };
}

const main = () => screen.getByRole("main");
const words = () => main().textContent ?? "";
const button = (name: string) => within(main()).queryByRole("button", { name });
const press = async (name: string, within_: HTMLElement = main()) => {
  fireEvent.click(within(within_).getByRole("button", { name }));
  await pass();
};

test("AC4: a run that goes on says how many trials ended and how, what it waits for and what it cost so far", async () => {
  await open("run-going");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "review-models",
  );
  expect(words()).toContain(
    "Finished39 of 12029 passed · 8 failed · 1 out of time · 1 not measured",
  );
  expect(words()).toContain("Running now5");
  expect(words()).toContain("~8h 00m left");
  expect(words()).toContain("76 trials wait for a place no real task needs.");
  expect(words()).toContain(
    "Cost so far≥ $74.10Local estimate, without 1 attempt whose cost was lost",
  );
  expect(words()).toContain(
    "Left out, because it had not passed every check: Print a label for a return (faults: 2 of 4 faults were not noticed).",
  );
  const bar = within(main()).getByRole("progressbar", { name: "Trials" });
  expect(bar.getAttribute("aria-valuetext")).toBe("39 of 120 ended, 5 running");
});

test("AC4: a run that waits says what for, in the runtime's words, and that no cost is known yet", async () => {
  await open("run-queued");
  expect(words()).toContain(
    "Waiting: no place is free: the tasks that wait come first",
  );
  expect(words()).toContain("Finished0 of 120None yet");
  expect(words()).toContain("Cost so farNone yetKnown when a trial ends");
  expect(words()).toContain("Queued Jan");
});

test("AC4: the page follows the run without a reload", async () => {
  const { tell } = await open("run-going");
  const trials = GOING_RUN.trials.map((trial): typeof trial =>
    trial.state === "running"
      ? {
          ...trial,
          state: "ended",
          outcome: "pass",
          ran: true,
          durationMs: 60_000,
        }
      : trial,
  );
  await tell({ ...GOING_RUN, trials, costUsd: 83.6 });
  expect(words()).toContain("Finished44 of 12034 passed");
  expect(words()).toContain("Running now0");
  expect(words()).toContain("Cost so far≥ $83.60");
});

test("every trial that started is a cell that leads to it; the tasks that wait are one line, opened on asking", async () => {
  await open("run-going");
  expect(
    within(main())
      .getByRole("link", {
        name: "Passed, 11m: Ask for push notifications once, high-quality, trial 1",
      })
      .getAttribute("href"),
  ).toBe(
    `/${SHOP.id}/benchmarks/checkout/b-r5going/high-quality/push-opt-in/1`,
  );
  expect(within(main()).getAllByRole("row")).toHaveLength(2 + 8);
  await press("12 more tasks · Waiting");
  expect(within(main()).getAllByRole("row")).toHaveLength(2 + 20);
});

test("Run now puts the run ahead of the tasks that wait, and is then gone", async () => {
  const { sent } = await open("run-hurried");
  await press("Run now");
  expect(sent).toEqual([[BENCH_NOW_PATH, { run: "b-r5going" }]]);
  expect(button("Run now")).toBeNull();
  expect(words()).toContain(
    "76 trials wait for a free place, ahead of the tasks that wait.",
  );
});

test("AC5: Cancel run asks first and says what becomes of the trials; kept, nothing is sent", async () => {
  const { sent } = await open("run-going");
  await press("Cancel run");
  const dialog = screen.getByRole("dialog");
  expect(dialog.textContent).toContain(
    "5 running trials finish. No other starts: 76 trials will not run. The results so far stay, marked incomplete.",
  );
  expect(sent).toEqual([]);
  await press("Keep it", dialog);
  expect(sent).toEqual([]);
  expect(button("Cancel run")).not.toBeNull();
});

test("AC5: confirmed, the run is cancelled: the page says so, and nothing hurries or cancels it again", async () => {
  const { sent } = await open("run-going");
  await press("Cancel run");
  await press("Cancel run", screen.getByRole("dialog"));
  expect(sent).toEqual([[BENCH_CANCEL_PATH, { run: "b-r5going" }]]);
  expect(words()).toContain(
    "Cancelled by sam. 5 running trials finish, and 76 trials will not run.",
  );
  expect(button("Cancel run")).toBeNull();
  expect(button("Run now")).toBeNull();
  // Its trials say what the notice says: none of them waits any more.
  expect(words()).toContain("tasks · Not run");
  expect(words()).not.toContain("Waiting");
});

test("AC5: a cancelled run keeps its results, says how many trials did not run, and leads to a new one", async () => {
  await open("run-cancelled");
  expect(words()).toContain(
    "Cancelled by sam. The results of the 8 trials that ended are kept and marked incomplete. 112 trials did not run.",
  );
  expect(words()).toContain("Finished8 of 1204 passed · 4 failed");
  expect(words()).toContain("ScoresNoneA cancelled run compares nothing");
  expect(words()).toContain("18 more tasks · Not run");
  expect(
    within(main()).getByRole("link", { name: "Re-run" }).getAttribute("href"),
  ).toBe(`/${SHOP.id}/benchmarks/checkout/new`);
});

test("AC7: who is not a person has no control of the run, and is told why", async () => {
  const { sent } = await open("run-delegate");
  expect(button("Run now")).toBeNull();
  expect(button("Cancel run")).toBeNull();
  expect(words()).toContain(
    "foreman-bot is a delegate, and only a person starts, hurries or cancels a benchmark run.",
  );
  expect(words()).toContain("Finished39 of 120");
  expect(sent).toEqual([]);
});

test("AC10: on a phone each task is a block and no table; its trials and the controls are there", async () => {
  window.innerWidth = 390;
  await open("run-going");
  expect(within(main()).queryByRole("table")).toBeNull();
  const link = within(main()).getByRole("link", {
    name: /^Running, .*: Round tax once for the whole order, high-quality, trial 1$/,
  });
  link.focus();
  expect(document.activeElement).toBe(link);
  expect(button("Cancel run")).not.toBeNull();
});
