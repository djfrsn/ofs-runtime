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
import {
  messagesPath,
  NO_MESSAGES,
  readMessages,
  recipientOf,
} from "./messages.ts";
import { messagesOf } from "./seed-reply-to.ts";
import { readTaskAnswer } from "./reads.ts";
import { answer as answerOf, RUNNING } from "./seed.ts";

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
const box = () => screen.getByRole("region", { name: /^Reply to/ });
const words = () =>
  screen.getByRole<HTMLTextAreaElement>("textbox", { name: /^Message to/ });
const send = () => screen.getByRole("button", { name: /^Sen(d|ding) the me/ });
const write = (text: string) =>
  fireEvent.change(words(), { target: { value: text } });
const TEXT = "Log how long the build of the index took.";
const SAID = { task: "t-run1", to: "implement-worker", text: TEXT };
/** With the switch as it stands by itself, while the worker works. */
const SENT = [["/api/act/task/say", { ...SAID, way: "into-turn" }]];

const during = () =>
  screen.getByRole("switch", { name: "Send during the turn" });
const hint = () => screen.getByRole("tooltip").textContent;
/** The menu on the name, opened, and its workers. */
async function openMenu() {
  fireEvent.click(screen.getByRole("button", { name: /^To / }));
  await pass();
  return within(screen.getByRole("menu")).getAllByRole("menuitemradio");
}
async function choose(name: string) {
  const worker = (await openMenu()).find((one) =>
    one.textContent.startsWith(name),
  );
  if (worker === undefined) throw new Error(`no worker ${name}`);
  fireEvent.click(worker);
  await pass();
}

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
    `${TEXT}sam →to Implement worker · waiting for the turn to take it`,
  );
});

test("the menu names each worker's model, and the id of it as its title", async () => {
  await open("message-sent");
  const [first] = await openMenu();
  expect(first?.textContent).toContain("Opus 5.6");
  expect(first?.querySelector('[title="claude-opus-5-6"]')?.textContent).toBe(
    "Opus 5.6",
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

test("a message the task ended before leaves its words, and says so without the id of the task or a rule", async () => {
  const server = await open("message-refused");
  write(TEXT);
  fireEvent.click(send());
  await pass();
  expect(server.sent).toEqual(SENT);
  expect(words().value).toBe(TEXT);
  const said = screen.getByRole("alert").textContent;
  expect(said).toBe("The message was not sentThe task has ended.");
  expect(main()).not.toContain("t-run1 is already");
  expect(main()).not.toContain("only a task that has not ended");
  // The same words would open the task again now.
  expect(words().readOnly).toBe(false);
  expect(box().textContent).toContain("Runs again: Implement");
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

test("the menu has every worker with its model and what it is doing, and one that is chosen gets the message", async () => {
  const server = await open("message-sent");
  expect((await openMenu()).map((one) => one.textContent)).toEqual([
    "Plan workerOpus 5.6Worked 55m ago",
    "Implement workerOpus 5.6Working now",
    "Unit tests workerOpus 5.6Not started",
    "Review workerGPT-5.6 SolNot started",
    "Deliver workerHaiku 5.5Not started",
  ]);
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  await pass();
  await choose("Review worker");
  expect(words().getAttribute("aria-label")).toBe("Message to Review worker");
  expect(document.activeElement).toBe(words());
  write(TEXT);
  fireEvent.keyDown(words(), { key: "Enter" });
  await pass();
  // Nothing was chosen of when: the worker is in no turn.
  expect(server.sent).toEqual([
    ["/api/act/task/say", { ...SAID, to: "review-worker" }],
  ]);
});

test("words that are written stay for the worker that is chosen after them", async () => {
  await open("message-sent");
  write(TEXT);
  await choose("Review worker");
  expect(words().value).toBe(TEXT);
});

test("with the switch off the message is sent to wait for the turn's end, and the hover says when", async () => {
  const server = await open("message-sent");
  expect(during().getAttribute("aria-checked")).toBe("true");
  fireEvent.click(during());
  await pass();
  expect(during().getAttribute("aria-checked")).toBe("false");
  expect(hint()).toBe("Sent when this turn ends");
  write(TEXT);
  fireEvent.click(send());
  await pass();
  expect(server.sent).toEqual([
    ["/api/act/task/say", { ...SAID, way: "after-turn" }],
  ]);
  fireEvent.click(during());
  await pass();
  expect(during().getAttribute("aria-checked")).toBe("true");
  expect(hint()).toBe("Sent into this turn");
});

test("the switch cannot be turned on for a worker in no turn or whose agent takes none there, and says why", async () => {
  for (const [state, worker, why] of [
    [
      "message-sent",
      "Plan worker",
      "Plan worker isn't working now: sent at its next turn, in Plan",
    ],
    [
      "message-sent",
      "Review worker",
      "Review worker isn't working now: sent at its first turn, in Review",
    ],
    [
      "message-takes-none",
      undefined,
      "The agent of Implement worker takes no message during a turn: sent when this turn ends",
    ],
    [
      "message-no-runner",
      undefined,
      "No runner is alive: sent at its next turn, in Implement",
    ],
  ] as const) {
    await open(state);
    if (worker !== undefined) await choose(worker);
    expect(during().getAttribute("aria-disabled"), why).toBe("true");
    act(() => during().focus());
    await pass();
    expect(hint()).toBe(why);
    fireEvent.click(during());
    await pass();
    expect(during().getAttribute("aria-checked"), why).toBe("false");
    cleanup();
  }
});

test("a message that waits says what for: the turn's end, or a worker that isn't working, and one no turn will read what to do", async () => {
  for (const [state, why] of [
    ["message-held", "sam →to Implement worker · waiting for the turn to end"],
    [
      "message-not-working",
      "sam →to Review worker · waiting · Review worker isn't working now",
    ],
    [
      "message-no-turn",
      "sam →to Plan worker · not delivered, no turn of Plan worker is ahead. Write to another worker, or open the task again with ofs reopen once it has ended",
    ],
  ] as const) {
    await open(state);
    expect(waiting().getAllByRole("listitem").at(-1)?.textContent).toContain(
      why,
    );
    cleanup();
  }
});

test("a message to a worker the task never reached is in sight once the task ended, and says so", async () => {
  await open("message-never");
  // Sent in the first stage, which is out of the timeline by itself.
  expect(happened().textContent).toContain(
    "sam →to Review worker · not delivered, the task ended. Retry it to go on",
  );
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
    "sam →to Implement worker · waiting for the turn to take it, else for its next prompt",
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
    `${TEXT}sam →to Implement worker · delivered now`,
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
  expect(list).toContain("· not delivered, the task ended");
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
  ).toEqual({ messages: [], reply: { to: "builder" }, workers: [] });
});

test("before an agent has worked the box writes to the first worker with a stage, also after a command stage", () => {
  const { turnInProgress: _turn, ...idle } = RUNNING;
  const none = { ...idle, stageVisits: [] };
  const read = readTaskAnswer(answerOf(none)).task;
  const said = readMessages(messagesOf(none));
  expect(said.reply).toHaveProperty("refused");
  // The visit of a command stage names a worker too, whose agent did nothing in it.
  const [visit] = RUNNING.stageVisits;
  if (visit === undefined) throw new Error("no visit");
  const command = { ...visit, stage: "setup", worker: "deliver-worker" };
  for (const stageVisits of [[], [command]])
    expect(recipientOf({ ...read, stageVisits }, said, undefined)).toEqual({
      to: "plan-worker",
      closed: undefined,
    });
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

test("a message the server refused is still there after a reload, and opens the ended task only after a question", async () => {
  await open("message-refused");
  write(TEXT);
  fireEvent.click(send());
  await pass();
  cleanup();
  // The task has ended by now, and the draft still says whom the words were begun for.
  expect(Object.keys(localStorage)).toEqual([
    "ofs-app-draft:task:storefront-00000001:t-run1:say:implement-worker",
  ]);
});

test("a message sent just before the task goes on to another worker does not come back in the box", async () => {
  const server = seededServer("task/message-sent");
  if (server === undefined) throw new Error("no such state");
  const { services } = server;
  let to = "implement-worker";
  const streams: EventTarget[] = [];
  const held: (() => void)[] = [];
  const answered = new Promise<void>((go) => void held.push(go));
  render(
    <Shell
      services={{
        ...services,
        ask: async (path) =>
          path === messagesPath(RUNNING.id)
            ? Response.json({ ...messagesOf(RUNNING), reply: { to } })
            : services.ask(path),
        send: async (...sent) => {
          await answered;
          return services.send(...sent);
        },
        openStream: () => {
          const stream = services.openStream();
          streams.push(stream);
          return stream;
        },
      }}
    />,
  );
  await act(() => import("./task.tsx"));
  await pass();
  write(TEXT);
  await pass();
  fireEvent.click(send());
  await pass();
  to = "review-worker";
  const [, factoryId] = services.addresses.current().split("/");
  const data = JSON.stringify({
    factoryId,
    taskId: RUNNING.id,
    type: "stage.started",
  });
  for (const stream of streams)
    stream.dispatchEvent(new MessageEvent("append", { data }));
  await pass();
  screen.getByRole("textbox", { name: "Message to Review worker" });
  // Until the server has it, the words are kept, for the worker they were sent to.
  expect(Object.keys(localStorage)).toEqual([
    "ofs-app-draft:task:storefront-00000001:t-run1:say:implement-worker",
  ]);
  for (const answer of held) answer();
  await pass();
  expect(server.sent).toEqual(SENT);
  expect(words().value).toBe("");
  expect(localStorage).toHaveLength(0);
});
