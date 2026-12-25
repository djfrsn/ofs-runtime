/**
 * Starting and stopping the runner from the page, over the made-up server: what is sent, what the
 * buttons show while the server has not answered and after it has, what is asked before a runner is
 * stopped, and what a session that gives no command is shown. The real server and real runners:
 * `test/app/act-runner.test.ts` and `test/browser/next/runner-act.test.ts`.
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { RUNNER_ACT_PATH, SESSION_PATH } from "../../../src/app/act.ts";
import { seededServer } from "./seed.ts";
import { Shell } from "./shell.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`dashboard/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("../pages/dashboard/dashboard.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const inMain = (name: string | RegExp) =>
  within(main()).queryByRole("button", { name });
const press = async (button: HTMLElement | null) => {
  if (button === null) throw new Error("no such button");
  fireEvent.click(button);
  await pass();
};
const question = (name: string | RegExp) =>
  screen.getByRole("dialog", { name });

test("a person starts the runner with one click; the strip says it runs only once the server does", async () => {
  const server = await open("runner-start");
  expect(main().textContent).toContain("Runner not running");
  await press(inMain("Start runner"));
  expect(server.sent).toEqual([[`${RUNNER_ACT_PATH}/start`, {}]]);
  expect(main().textContent).toContain("Runner running");
  expect(inMain("Start runner")).toBeNull();
  // It can be stopped from where it was started.
  expect(inMain("Stop runner")).not.toBeNull();
});

test("while the server has not answered the button works, and a second click sends nothing", async () => {
  const server = await open("runner-starting");
  await press(inMain("Start runner"));
  const button = within(main()).getByRole("button", { name: /Start/ });
  expect(button.getAttribute("aria-busy")).toBe("true");
  expect(main().textContent).toContain("Runner not running");
  await press(button);
  expect(server.sent).toHaveLength(1);
});

test("until the server says who may, Start runner is the same button and cannot be pressed", async () => {
  const server = seededServer("dashboard/runner-start");
  if (server === undefined) throw new Error("no such state");
  const { ask } = server.services;
  const waiting: (() => void)[] = [];
  const said = new Promise<void>((done) => {
    waiting.push(done);
  });
  const services = {
    ...server.services,
    ask: async (...given: Parameters<typeof ask>) => {
      if (given[0] === SESSION_PATH) await said;
      return ask(...given);
    },
  };
  render(<Shell services={services} />);
  await act(() => import("../pages/dashboard/dashboard.tsx"));
  await pass();
  const early = inMain("Start runner");
  expect(early?.getAttribute("aria-disabled")).toBe("true");
  await press(early);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(server.sent).toEqual([]);
  for (const answer of waiting) answer();
  await pass();
  expect(inMain("Start runner")).toBe(early);
  await press(early);
  expect(server.sent).toEqual([[`${RUNNER_ACT_PATH}/start`, {}]]);
});

test("a start the server refuses is said with its reason and the command, and nothing is drawn as started", async () => {
  await open("runner-start-refused");
  await press(inMain("Start runner"));
  const said = screen.getByRole("region", { name: "Notifications" });
  expect(said.textContent).toContain("The runner was not started");
  expect(said.textContent).toContain("is stopping");
  expect(said.textContent).toContain("ofs start");
  expect(main().textContent).toContain("Runner not running");
});

test("a delegate is shown why, and the command to copy; nothing is sent", async () => {
  const server = await open("runner-start-delegate");
  await press(inMain("Start runner"));
  const shown = question("Start the runner");
  expect(shown.textContent).toContain(
    "acts as the delegate foreman-bot, and starting and stopping the runner are a person's commands",
  );
  expect(within(shown).getByText("ofs start").tagName).toBe("CODE");
  expect(server.sent).toEqual([]);
});

test("before a runner is stopped the page asks, says what runs, and stops it after its running steps", async () => {
  const server = await open("runner-stop");
  await press(inMain("Stop runner"));
  const asked = question("Stop the runner?");
  // Which runner it is, wherever it was started: its process and since when.
  expect(asked.textContent).toMatch(
    /The runner \(process 48213, started \d+ \w+ \d\d:\d\d\) runs 2 tasks now\./,
  );
  expect(asked.textContent).not.toContain("served by that runner");
  expect(server.sent).toEqual([]);
  await press(
    within(asked).getByRole("button", { name: "Stop after running steps" }),
  );
  expect(server.sent).toEqual([[`${RUNNER_ACT_PATH}/drain`, {}]]);
  // The runner is still alive, and the button says what it was asked.
  expect(main().textContent).toContain("Runner running");
  expect(inMain("Stopping after steps")).not.toBeNull();
});

test("Not now sends nothing", async () => {
  const server = await open("runner-stop");
  await press(inMain("Stop runner"));
  await press(
    within(question("Stop the runner?")).getByRole("button", {
      name: "Not now",
    }),
  );
  expect(server.sent).toEqual([]);
  expect(inMain("Stop runner")).not.toBeNull();
});

test("a runner that serves this page is stopped only after the page said that it goes with it", async () => {
  const server = await open("runner-stop-serves");
  await press(inMain("Stop runner"));
  const asked = question("Stop the runner?");
  expect(asked.textContent).toContain(
    "This control room is served by that runner (ofs start --serve). When the runner has stopped, the page stops with it",
  );
  expect(asked.textContent).toContain("ofs start --serve");
  expect(server.sent).toEqual([]);
  await press(within(asked).getByRole("button", { name: "Stop at once" }));
  expect(server.sent).toEqual([[`${RUNNER_ACT_PATH}/stop`, {}]]);
  // And it stays said, for when the server that could say it is gone.
  expect(
    screen.getByRole("region", { name: "Notifications" }).textContent,
  ).toContain("This page stops with the runner");
});

test("a runner that ends after its steps can be stopped at once, and one that quits has nothing to press", async () => {
  const server = await open("runner-stopping");
  await press(inMain("Stopping after steps"));
  const asked = question("Stop the runner at once?");
  expect(
    within(asked).queryByRole("button", { name: "Stop after running steps" }),
  ).toBeNull();
  await press(within(asked).getByRole("button", { name: "Stop at once" }));
  expect(server.sent).toEqual([[`${RUNNER_ACT_PATH}/stop`, {}]]);
  const button = within(main()).getByRole("button", { name: /Stop/ });
  expect(button.getAttribute("aria-busy")).toBe("true");
  await press(button);
  expect(server.sent).toHaveLength(1);
});

test("a server that only reads gives both commands to copy", async () => {
  const server = await open("runner-stop-read-only");
  await press(inMain("Stop runner"));
  const shown = question("Stop the runner");
  expect(shown.textContent).toContain("--read-only");
  expect(within(shown).getByText("ofs stop").tagName).toBe("CODE");
  expect(within(shown).getByText("ofs stop --now").tagName).toBe("CODE");
  expect(server.sent).toEqual([]);
});

test("the top bar's runner starts and stops it too", async () => {
  const server = await open("runner-start");
  await press(screen.getByRole("button", { name: "Runner offline" }));
  const detail = question("Local runner");
  await press(within(detail).getByRole("button", { name: "Start runner" }));
  expect(server.sent).toEqual([[`${RUNNER_ACT_PATH}/start`, {}]]);
  expect(screen.getByRole("button", { name: "Runner online" })).toBeTruthy();
  // The same place, still shown, then says which runner it is, and stops it.
  expect(question("Local runner").textContent).toMatch(
    /process 48213, started/,
  );
  expect(
    within(question("Local runner")).getByRole("button", {
      name: "Stop runner",
    }),
  ).toBeTruthy();
});
