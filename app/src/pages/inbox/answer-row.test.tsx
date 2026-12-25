/**
 * Answering a gate from its card in the Inbox, over the made-up server: what is sent, what the
 * card shows while the server has not answered, after it took the answer and after it refused it,
 * and what a session that may not answer is shown. The real server:
 * `test/browser/next/inbox-act.test.ts`.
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
  const server = seededServer(`inbox/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./inbox.tsx"));
  await pass();
  return server;
}

const cards = () =>
  within(screen.getByRole("list", { name: "What waits on you" })).getAllByRole(
    "listitem",
  );
const form = () =>
  screen.getByRole("group", {
    name: "Answer the gate scope of checkout-limits",
  });
const noForm = () => screen.queryByRole("group", { name: /^Answer the gate/ });
const toggle = (task: string) =>
  screen.getByRole("button", { name: new RegExp(`^Answer\\s*: ${task}$`) });
const button = () => within(form()).getByRole("button", { name: /^Answer/ });
const count = () => screen.getByRole("tab", { name: /Open/ }).textContent;

test("a card has a button that shows the form of its gate under it, one form at a time, and the address keeps which", async () => {
  const server = await open("waiting");
  expect(noForm()).toBeNull();
  expect(toggle("checkout-limits").getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(toggle("checkout-limits"));
  await pass();
  expect(toggle("checkout-limits").getAttribute("aria-expanded")).toBe("true");
  expect(within(form()).getAllByRole("radio")).toHaveLength(2);
  expect(server.services.addresses.current()).toContain("answer=g-open0");
  // The card still leads to the task: the form is no part of the link.
  const [first] = cards();
  expect(first?.querySelector("a")?.getAttribute("href")).toContain(
    "/tasks/t-open0",
  );
  expect(form().closest("a")).toBeNull();
  fireEvent.click(toggle("gift-message"));
  await pass();
  expect(
    screen.getAllByRole("group", { name: /^Answer the gate/ }),
  ).toHaveLength(1);
  expect(server.services.addresses.current()).toContain("answer=g-open1");
  fireEvent.click(toggle("gift-message"));
  await pass();
  expect(noForm()).toBeNull();
  expect(server.services.addresses.current()).not.toContain("answer=");
});

test("a person's form has every answer, no command and no mark that it only reads", async () => {
  await open("answer");
  expect(
    within(form())
      .getAllByRole("radio")
      .map((one) => one.hasAttribute("disabled")),
  ).toEqual([false, false]);
  expect(button().getAttribute("aria-disabled")).toBeNull();
  expect(form().textContent).not.toContain("ofs answer");
  expect(form().textContent).not.toContain("Read only");
});

test("an answer is sent with the chosen answer and the note; the card leaves and the count changes by what the server says next", async () => {
  const server = await open("answer-taken");
  expect(count()).toContain("2");
  fireEvent.click(within(form()).getByRole("radio", { name: "reject" }));
  fireEvent.change(within(form()).getByRole("textbox"), {
    target: { value: "not yet: say what happens at 51 items" },
  });
  // The reader is at the card, where rows otherwise hold still.
  fireEvent.pointerEnter(form());
  fireEvent.click(button());
  await pass();
  expect(server.sent).toEqual([
    [
      "/api/act/answer",
      {
        gate: "g-open0",
        choice: "reject",
        text: "not yet: say what happens at 51 items",
      },
    ],
  ]);
  expect(noForm()).toBeNull();
  expect(cards()).toHaveLength(1);
  expect(cards()[0]?.textContent).toContain("gift-message");
  expect(count()).toContain("1");
  expect(server.services.addresses.current()).not.toContain("answer=");
});

test("a note of blanks is not sent, and a second click while the server has not answered sends nothing", async () => {
  const server = await open("answering");
  fireEvent.change(within(form()).getByRole("textbox"), {
    target: { value: "   " },
  });
  fireEvent.click(button());
  await pass();
  expect(button().getAttribute("aria-busy")).toBe("true");
  fireEvent.click(button());
  await pass();
  expect(server.sent).toEqual([
    ["/api/act/answer", { gate: "g-open0", choice: "approve" }],
  ]);
  // Nothing leaves on a guess.
  expect(cards()).toHaveLength(2);
});

test("an answer the server refuses shows its reason and its command, and the form stays as it was", async () => {
  const server = await open("answer-refused");
  fireEvent.click(button());
  await pass();
  const said = within(form()).getByRole("alert");
  expect(said.textContent).toContain("The answer was not recorded");
  expect(said.textContent).toContain("the answer could not be recorded");
  expect(said.textContent).toContain("ofs answer g-open0 approve");
  expect(button().getAttribute("aria-busy")).toBeNull();
  expect(cards()).toHaveLength(2);
  expect(server.sent).toHaveLength(1);
});

test("an answer that comes too late says why in a toast, and the card leaves", async () => {
  const server = await open("answer-too-late");
  fireEvent.pointerEnter(form());
  fireEvent.click(button());
  await pass();
  expect(server.sent).toHaveLength(1);
  expect(document.body.textContent).toContain("The answer was not recorded");
  expect(document.body.textContent).toContain(
    "gate g-open0 was already answered",
  );
  expect(cards()).toHaveLength(1);
});

test("with no runner alive, an answer that was taken says when the task goes on", async () => {
  await open("answer-no-runner");
  fireEvent.click(button());
  await pass();
  expect(document.body.textContent).toContain("No runner is alive");
  expect(document.body.textContent).toContain("ofs start");
});

test("a delegate is named, and an answer it may not give cannot be chosen", async () => {
  const server = await open("answer-delegate");
  expect(form().textContent).toContain("As foreman-bot, a delegate");
  const reject = within(form()).getByRole("radio", { name: /^reject/ });
  expect(reject.hasAttribute("disabled")).toBe(true);
  expect(form().textContent).toContain("foreman-bot may not give this answer.");
  fireEvent.click(button());
  await pass();
  expect(server.sent.map(([, body]) => body)).toEqual([
    { gate: "g-open0", choice: "approve" },
  ]);
});

test("a session that may not answer has the form, switched off, the server's reason and the command", async () => {
  const server = await open("answer-read-only");
  expect(form().textContent).toContain("Read only");
  expect(button().getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(button());
  fireEvent.click(within(form()).getByRole("radio", { name: "reject" }));
  fireEvent.change(within(form()).getByRole("textbox"), {
    target: { value: "not yet" },
  });
  await pass();
  expect(server.sent).toEqual([]);
  expect(form().textContent).toContain(
    "ofs answer g-open0 reject --text 'not yet'",
  );
  expect(form().textContent).toContain("was started with --read-only");
});

test("a server that says nothing of acting is one the page cannot answer through", async () => {
  await open("waiting");
  fireEvent.click(toggle("checkout-limits"));
  await pass();
  expect(form().textContent).toContain("Read only");
  expect(form().textContent).toContain(
    "This control room's server cannot act.",
  );
});

test("an answer that may change the criteria leads to the form on the task's page, and sent from here it carries none", async () => {
  const server = await open("answer-criteria");
  const way = () =>
    within(form()).queryByRole("link", {
      name: "Change the criteria on the task's page",
    });
  // `approve` is chosen first, and may change them.
  expect(way()?.getAttribute("href")).toContain("/tasks/t-open0");
  expect(form().textContent).toContain(
    "Sent from here it leaves them as they are.",
  );
  expect(
    within(form()).queryByRole("group", { name: "Acceptance criteria" }),
  ).toBeNull();
  fireEvent.click(within(form()).getByRole("radio", { name: "reject" }));
  expect(way()).toBeNull();
  fireEvent.click(within(form()).getByRole("radio", { name: "approve" }));
  fireEvent.click(button());
  await pass();
  expect(server.sent).toEqual([
    ["/api/act/answer", { gate: "g-open0", choice: "approve" }],
  ]);
});

test("a note half written is there after a reload, not at another gate, and gone once the gate was answered", async () => {
  const note = () => within(form()).getByRole<HTMLTextAreaElement>("textbox");
  await open("answer-taken");
  fireEvent.change(note(), { target: { value: "not yet" } });
  fireEvent.click(toggle("gift-message"));
  await pass();
  expect(
    within(
      screen.getByRole("group", { name: /^Answer the gate/ }),
    ).getByRole<HTMLTextAreaElement>("textbox").value,
  ).toBe("");
  cleanup();
  await open("answer-taken");
  expect(note().value).toBe("not yet");
  fireEvent.click(button());
  await pass();
  cleanup();
  expect(localStorage).toHaveLength(0);
});
