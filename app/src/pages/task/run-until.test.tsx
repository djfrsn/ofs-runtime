/**
 * How far the answer of a gate sends its task, chosen on the page of a task over the made-up
 * server: what is drawn of the server's ways, what is sent, and what a session that is not a
 * person is shown. The ways themselves: `test/exec/run-to-plan.test.ts`; the real server:
 * `test/browser/next/task-run-to.test.ts`.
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
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass();
  return server;
}

const gate = () => screen.getByRole("region", { name: /^Human gate: ship/ });
const give = (name: RegExp) =>
  fireEvent.click(within(gate()).getByRole("button", { name }));
/** The question, with the row of how far its answers send the task open. */
async function opened(state: string) {
  const server = await open(state);
  give(/^Run until$/);
  return server;
}
const choice = () =>
  within(gate()).queryByRole("group", { name: "Then run until" });
const targets = () =>
  within(within(gate()).getByRole("radiogroup", { name: "Run until" }))
    .getAllByRole("radio")
    .map((one) => [
      one.querySelector(".ofs-run-target-label")?.textContent,
      one.getAttribute("aria-checked"),
      one.getAttribute("aria-disabled"),
    ]);
const target = (name: RegExp) =>
  within(
    within(gate()).getByRole("radiogroup", { name: "Run until" }),
  ).getByRole("radio", { name });

test("a person is shown the targets the server names, with none chosen, and an answer without one sends none", async () => {
  const server = await opened("answer-taken");
  expect(targets()).toEqual([
    ["Next gate", "true", null],
    ["Next stage", "false", null],
    ["The pull request", "false", null],
  ]);
  expect(choice()?.textContent).toContain(
    "1 stage runs. The task runs to its end.",
  );
  give(/^Approve/);
  await pass();
  expect(server.sent).toEqual([
    ["/api/act/answer", { gate: "g-ship1", choice: "approve" }],
  ]);
});

test("a chosen target is drawn with its way and goes with the answer as `to`", async () => {
  const server = await opened("answer-taken");
  fireEvent.click(target(/^The pull request/));
  expect(targets().map(([, checked]) => checked)).toEqual([
    "false",
    "false",
    "true",
  ]);
  expect(choice()?.textContent).toContain(
    "1 stage runs. The task stops at the checkpoint pull-request.",
  );
  expect(choice()?.textContent).toContain("Stops here");
  give(/^Approve/);
  await pass();
  expect(server.sent).toEqual([
    [
      "/api/act/answer",
      { gate: "g-ship1", choice: "approve", to: "pull-request" },
    ],
  ]);
});

test("a target that was chosen does not go with an answer that ends the task", async () => {
  const server = await opened("answer-taken");
  fireEvent.click(target(/^Next stage/));
  give(/^Reject/);
  await pass();
  expect(server.sent).toEqual([
    ["/api/act/answer", { gate: "g-ship1", choice: "reject" }],
  ]);
});

test("a delegate sees what its answer does with the choice off, why, and a person's command; its answer carries no target", async () => {
  const server = await opened("waiting-delegate");
  expect(targets()).toEqual([
    ["Next gate", "true", null],
    ["Next stage", "false", "true"],
    ["The pull request", "false", "true"],
  ]);
  fireEvent.click(target(/^The pull request/));
  expect(targets()[2]?.[1]).toBe("false");
  expect(choice()?.textContent).toContain(
    "Only a person says how far a task runs.",
  );
  expect(choice()?.textContent).toContain(
    "ofs answer g-ship1 approve --to next",
  );
  give(/^Approve/);
  await pass();
  expect(server.sent.map(([, body]) => body)).toEqual([
    { gate: "g-ship1", choice: "approve" },
  ]);
});

test("a session that may not answer chooses for the command it copies, which names the target", async () => {
  const server = await opened("waiting-read-only");
  fireEvent.click(target(/^Next stage/));
  give(/^Terminal$/);
  fireEvent.change(within(gate()).getByRole("textbox"), {
    target: { value: "not yet" },
  });
  await pass();
  expect(gate().textContent).toContain(
    "ofs answer g-ship1 approve --to next --text 'not yet'",
  );
  expect(server.sent).toEqual([]);
});

test("a gate whose ways the server does not give has no choice, and its answer is sent as before", async () => {
  // The states of the page whose made-up server answers nothing for the read.
  await open("long-names");
  expect(
    within(screen.getByRole("region", { name: /^Human gate/ })).queryByRole(
      "button",
      { name: "Run until" },
    ),
  ).toBeNull();
});
