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
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { openEarlier } from "./earlier.testing.ts";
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
  expect(main()).toContain(
    `${TEXT}sam →to implement-worker · waiting for the turn to take it`,
  );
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

/** The messages that are on their way, over the box. */
const waiting = () =>
  within(screen.getByRole("list", { name: "Messages on their way" }));
const happened = () =>
  screen.getByRole("list", { name: "What happened, stage by stage" });

test("a message that has not arrived says that it waits, and one the agent has that it was received", async () => {
  await open("message-taken");
  const [older, newest] = waiting().getAllByRole("listitem");
  expect(older?.textContent).toMatch(/received$/);
  expect(older?.dataset["stand"]).toBe("arrived");
  expect(newest?.textContent).toContain(
    "sam →to implement-worker · waiting for the turn to take it, else for its next prompt",
  );
  expect(newest?.dataset["stand"]).toBe("waits");
  // Each has a shape of its own beside its words.
  const icons = [older, newest].map((one) =>
    one?.querySelector("[data-icon='check'], [data-icon='clock']"),
  );
  expect(icons.map((icon) => icon?.getAttribute("data-icon"))).toEqual([
    "check",
    "clock",
  ]);
  // Nothing here does nothing.
  expect(document.querySelector("li [aria-disabled='true']")).toBeNull();
});

test("a message that is delivered changes without a reload, and goes among what happened", async () => {
  const server = await open("message-arrives");
  expect(waiting().getByRole("listitem").textContent).toContain("waiting for");
  await server.services.send("/api/act/any", "made-up", {});
  await pass();
  expect(
    screen.queryByRole("list", { name: "Messages on their way" }),
  ).toBeNull();
  const said = [...happened().children].at(-1);
  expect(said?.textContent).toBe(
    `${TEXT}sam →to implement-worker · delivered now`,
  );
  expect(said?.querySelector("[data-icon='check']")).not.toBeNull();
});

test("a message is drawn as Markdown, and markup in it is words", async () => {
  await open("message-long");
  const said = [...happened().children].at(-1);
  expect(
    [...(said?.querySelectorAll("ul > li") ?? [])].map((li) => li.textContent),
  ).toContain("Leave search.ts as it is; it reads whichever is there.");
  expect(said?.querySelector("pre > code")?.textContent).toContain(
    "index-2026-03-04.db",
  );
  expect(said?.querySelector("strong")?.textContent).toBe("in one step");
  expect(said?.querySelector("a")?.getAttribute("href")).toBe(
    "https://example.com/notes",
  );
  expect(said?.querySelector("script, img")).toBeNull();
  expect(said?.textContent).toContain("<script>document.title");
});

test("a message with a newer entry after it is one line, delivered or not, and opens on a press", async () => {
  await open("message-older");
  const [settled] = [...happened().children].slice(-1);
  const [older, newest] = waiting().getAllByRole("listitem");
  for (const one of [settled, older]) {
    if (!(one instanceof HTMLElement)) throw new Error("a message is missing");
    const line = within(one).getByRole("button");
    expect(line.getAttribute("aria-expanded")).toBe("false");
    expect(line.textContent).toContain(
      "Two things, from reading the first build: Swap the two indexes in one step",
    );
    expect(one.querySelector("ul")).toBeNull();
    fireEvent.click(line);
    expect(line.getAttribute("aria-expanded")).toBe("true");
    expect(one.querySelector("ul")).not.toBeNull();
    fireEvent.click(line);
    expect(one.querySelector("ul")).toBeNull();
  }
  expect(newest && within(newest).queryByRole("button")).toBeNull();
});

test("a delivered message stands among what happened, and one the task ended before says so", async () => {
  await open("message-ended");
  openEarlier();
  const list = happened().textContent;
  expect(list).toContain("delivered 41m ago");
  fireEvent.click(
    screen.getByRole("button", { name: /The nightly job .* not delivered$/ }),
  );
  screen.getByText("not delivered: the task ended first");
  expect(
    screen.queryByRole("list", { name: "Messages on their way" }),
  ).toBeNull();
  expect(list?.indexOf("Keep the old index")).toBeLessThan(
    list?.indexOf("The nightly job") ?? 0,
  );
});

test("a message that arrived during a turn says so, with when", async () => {
  await open("message-during");
  openEarlier();
  fireEvent.click(
    within(happened()).getByRole("button", { name: /delivered 41m ago$/ }),
  );
  screen.getByText("delivered 41m ago, during the turn");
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
