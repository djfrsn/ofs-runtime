/**
 * A message to a worker written on the page of a task, over the made-up server: what is sent and
 * when, what the page shows once the server took it, refused it or has not answered, and what the
 * box says where nothing can be sent.
 */
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { NO_MESSAGES, readMessages } from "./messages.ts";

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

const main = () => screen.getByRole("main").textContent;
const words = () =>
  screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Message to/ });
const send = () => screen.getByRole("button", { name: /^Sen(d|ding) the me/ });
const write = (text: string) =>
  fireEvent.change(words(), { target: { value: text } });
const TEXT = "Log how long the build of the index took.";
const SENT = [
  ["/api/act/task/say", { task: "t-run1", to: "implement-worker", text: TEXT }],
];

test("Enter sends the words to the worker the box names, and they show where they wait once the server took them", async () => {
  const server = await open("message-sent");
  expect(send().getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(send());
  fireEvent.keyDown(words(), { key: "Enter" });
  write("  \n");
  fireEvent.keyDown(words(), { key: "Enter" });
  await pass();
  expect(server.sent).toEqual([]);

  write(TEXT);
  expect(send().getAttribute("aria-disabled")).toBeNull();
  // Shift+Enter is the text's own, and so is the Enter that ends a word of an input method.
  for (const other of [{ shiftKey: true }, { isComposing: true }]) {
    const key = createEvent.keyDown(words(), { key: "Enter", ...other });
    fireEvent(words(), key);
    expect(key.defaultPrevented).toBe(false);
  }
  expect(server.sent).toEqual([]);
  fireEvent.keyDown(words(), { key: "Enter" });
  await pass();
  expect(server.sent).toEqual(SENT);
  expect(words().value).toBe("");
  expect(main()).toContain(`${TEXT}Queued · sam to implement-worker`);
});

test("while it is sent the button works, the words stay as they are, and no second one goes", async () => {
  const server = await open("message-sending");
  write(TEXT);
  fireEvent.click(send());
  await pass();
  expect(send().getAttribute("aria-busy")).toBe("true");
  expect(words().readOnly).toBe(true);
  fireEvent.click(send());
  fireEvent.keyDown(words(), { key: "Enter" });
  await pass();
  expect(server.sent).toEqual(SENT);
  expect(words().value).toBe(TEXT);
});

test("a refusal leaves the words and says the server's own, once, with the command", async () => {
  const server = await open("message-refused");
  write(TEXT);
  fireEvent.click(send());
  await pass();
  expect(server.sent).toEqual(SENT);
  expect(words().value).toBe(TEXT);
  const said = screen.getByRole("alert").textContent;
  expect(said).toContain("task t-run1 is already completed");
  expect(said).toContain("ofs say t-run1 --to implement-worker");
  expect(main().split("only a task that has not ended")).toHaveLength(2);
  expect(words().readOnly).toBe(true);
});

test("where nothing can be sent the box is off and says why, from the server", async () => {
  for (const [state, why] of [
    ["complete", "task t-done1 is already completed"],
    ["fields-absent", "does not say whether this task takes a message"],
  ] as const) {
    await open(state);
    expect([state, words().readOnly]).toEqual([state, true]);
    expect(send().getAttribute("aria-disabled"), state).toBe("true");
    expect(main(), state).toContain(why);
    cleanup();
  }
});

test("a session that may send none has the command to copy, with the server's reason", async () => {
  for (const [state, why] of [
    ["message-read-only", "started with --read-only"],
    [
      "message-delegate",
      'no rule of delegate "foreman-bot" gives it say in factory storefront',
    ],
  ] as const) {
    const server = await open(state);
    expect(words().readOnly, state).toBe(true);
    expect(main(), state).toContain("may not send a message");
    fireEvent.click(
      screen.getByRole("button", { name: "Send from a terminal" }),
    );
    await pass();
    const shown = screen.getByRole("dialog").textContent;
    expect(shown, state).toContain(why);
    expect(shown, state).toContain("ofs say t-run1 --to implement-worker ");
    expect(server.sent, state).toEqual([]);
    cleanup();
  }
});

test("a delegate the machine config gives say writes in the box as a person does", async () => {
  const server = await open("running-delegate-given");
  expect(
    screen.queryByRole("button", { name: "Send from a terminal" }),
  ).toBeNull();
  write(TEXT);
  fireEvent.click(send());
  await pass();
  expect(server.sent).toEqual(SENT);
});

test("the box says when a message reaches the worker, by where the task stands", async () => {
  for (const [state, when] of [
    [
      "message-sent",
      "Goes into the turn under way where the agent can take it",
    ],
    ["waiting", "if the task gives it one."],
    ["message-no-runner", "No runner is alive"],
  ] as const) {
    await open(state);
    expect(main(), state).toContain(when);
    cleanup();
  }
});

test("a message the agent has says so and cannot be taken back; one it has not is queued", async () => {
  await open("message-taken");
  const said = main();
  expect(said).toContain(
    "Received · foreman-bot (delegate) for sam to implement-worker · it has it, in the turn under way",
  );
  expect(said).toContain(
    "Queued · sam to implement-worker · goes into its turn where it can take it, else with its next prompt",
  );
  // The way back is drawn, off, only beside the one that still waits.
  expect(said.split("Cancel")).toHaveLength(
    1 + screen.getAllByRole("button", { name: /^Cancel/ }).length,
  );
  const taken = document.querySelector(".ofs-queued[data-taken]");
  expect(taken?.querySelector("button")).toBeNull();
});

test("a delivered message stands among what happened, and one the task ended before says so", async () => {
  await open("message-ended");
  const list = screen.getByRole("list", {
    name: "What happened, stage by stage",
  }).textContent;
  expect(list).toContain("sam to implement-worker · delivered 41m ago");
  expect(list).toContain("not delivered: the task ended first");
  expect(main()).not.toContain("Queued ·");
  expect(list?.indexOf("Keep the old index")).toBeLessThan(
    list?.indexOf("The nightly job") ?? 0,
  );
});

test("a message that arrived during a turn says so, with when", async () => {
  await open("message-during");
  expect(
    screen.getByRole("list", { name: "What happened, stage by stage" })
      .textContent,
  ).toContain("sam to implement-worker · delivered 41m ago, during the turn");
  expect(main()).not.toContain("Queued ·");
});

test("an answer this version cannot read is one that takes no message, and one message it cannot is left out", () => {
  expect(readMessages({ messages: "no" })).toBe(NO_MESSAGES);
  expect(
    readMessages({ messages: [{ id: 1 }], reply: { to: "builder" } }),
  ).toEqual({ messages: [], reply: { to: "builder" } });
});

test("a message half written is there after a reload, for its task and its worker, and gone once it was sent", async () => {
  await open("message-sent");
  write(TEXT);
  cleanup();
  await open("message-sent");
  expect(words().value).toBe(TEXT);
  expect(Object.keys(localStorage)).toEqual([
    "ofs-app-draft:task:storefront-00000001:t-run1:say:implement-worker",
  ]);
  fireEvent.click(send());
  await pass();
  expect(words().value).toBe("");
  cleanup();
  await open("message-sent");
  expect(words().value).toBe("");
});

test("a message the server refused is still there after a reload", async () => {
  await open("message-refused");
  write(TEXT);
  fireEvent.click(send());
  await pass();
  cleanup();
  await open("message-refused");
  expect(words().value).toBe(TEXT);
});
