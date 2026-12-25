/**
 * Answering a gate from the page of a task, over the made-up server: what is sent, what the page
 * shows while the server has not answered, after it took the answer and after it refused it, and
 * what a session that may not answer is shown. The real server: `test/browser/next/act.test.ts`.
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
import { openEarlier } from "./earlier.testing.ts";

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
const button = () => within(gate()).getByRole("button", { name: /^Answer/ });
/** The gate's own answers; how far one sends the task is chosen under them (`run-until.test.tsx`). */
const answers = () =>
  within(within(gate()).getByRole("group", { name: /^Your answer/ }));

test("a person's form has every answer, no command and no mark that it only reads", async () => {
  await open("waiting");
  expect(
    answers()
      .getAllByRole("radio")
      .map((one) => one.hasAttribute("disabled")),
  ).toEqual([false, false]);
  expect(button().getAttribute("aria-disabled")).toBeNull();
  expect(gate().textContent).not.toContain("ofs answer");
  expect(gate().textContent).not.toContain("Read only");
  // What the runtime cannot do is drawn, off.
  const back = within(gate()).getByRole("button", { name: /^Send back to/ });
  expect(back.getAttribute("aria-disabled")).toBe("true");
});

test("an answer is sent with the chosen answer and the note, and the gate is answered by what the server says next", async () => {
  const server = await open("answer-taken");
  fireEvent.click(within(gate()).getByRole("radio", { name: "reject" }));
  fireEvent.change(within(gate()).getByRole("textbox"), {
    target: { value: "not yet: the swap has no test" },
  });
  fireEvent.click(button());
  await pass();
  expect(server.sent).toEqual([
    [
      "/api/act/answer",
      {
        gate: "g-ship1",
        choice: "reject",
        text: "not yet: the swap has no test",
      },
    ],
  ]);
  // The made-up server answers for the task as it is after the answer: no open gate.
  expect(screen.queryByRole("region", { name: /^Human gate/ })).toBeNull();
  expect(screen.getByRole("main").textContent).toContain("deliver");
});

const row = () => screen.getByRole("button", { name: /^ship approve by sam/ });
const item = () =>
  screen.queryByText("The old index is there until the new one is whole.");

test("the note of an answer is a part of its row: open while it is the newest, and its first words once the next stage begins", async () => {
  const server = await open("answer-noted");
  expect(row().getAttribute("aria-expanded")).toBe("true");
  expect(item()?.closest("ul")?.children).toHaveLength(2);
  const words = "Keep it to the index. The search page can wait";
  expect(row().textContent).not.toContain(words);

  await server.services.send("/api/act/any", "made-up", {});
  await pass();
  openEarlier();
  expect(row().getAttribute("aria-expanded")).toBe("false");
  expect(row().textContent).toContain(words);
  expect(item()).toBeNull();
});

test("a note of blanks is not sent, and a second click while the server has not answered sends nothing", async () => {
  const server = await open("answering");
  fireEvent.change(within(gate()).getByRole("textbox"), {
    target: { value: "   " },
  });
  fireEvent.click(button());
  await pass();
  expect(button().getAttribute("aria-busy")).toBe("true");
  fireEvent.click(button());
  await pass();
  expect(server.sent).toEqual([
    ["/api/act/answer", { gate: "g-ship1", choice: "approve" }],
  ]);
  // Nothing is shown as answered on a guess.
  expect(gate().textContent).toContain("Your answer");
});

test("an answer the server refuses shows its reason and its command, and the form stays as it was", async () => {
  const server = await open("answer-refused");
  fireEvent.click(button());
  await pass();
  const said = within(gate()).getByRole("alert");
  expect(said.textContent).toContain("The answer was not recorded");
  expect(said.textContent).toContain("the answer could not be recorded");
  expect(said.textContent).toContain("ofs answer g-ship1 approve");
  expect(button().getAttribute("aria-busy")).toBeNull();
  expect(answers().getAllByRole("radio")).toHaveLength(2);
  expect(server.sent).toHaveLength(1);
});

test("an answer that comes too late says why in a toast, and the gate is shown as it was answered", async () => {
  const server = await open("answer-too-late");
  fireEvent.click(button());
  await pass();
  expect(server.sent).toHaveLength(1);
  // The server's reason stays after the form has gone.
  expect(document.body.textContent).toContain("The answer was not recorded");
  expect(document.body.textContent).toContain(
    "gate g-ship1 was already answered",
  );
  expect(screen.queryByRole("region", { name: /^Human gate/ })).toBeNull();
});

test("with no runner alive, an answer that was taken says when the task goes on", async () => {
  await open("answer-no-runner");
  fireEvent.click(button());
  await pass();
  expect(document.body.textContent).toContain("No runner is alive");
  expect(document.body.textContent).toContain("ofs start");
});

test("a delegate is named, and an answer it may not give cannot be chosen", async () => {
  const server = await open("waiting-delegate");
  expect(gate().textContent).toContain("As foreman-bot, a delegate");
  const reject = within(gate()).getByRole("radio", { name: /^reject/ });
  expect(reject.hasAttribute("disabled")).toBe(true);
  expect(gate().textContent).toContain("foreman-bot may not give this answer.");
  fireEvent.click(button());
  await pass();
  expect(server.sent.map(([, body]) => body)).toEqual([
    { gate: "g-ship1", choice: "approve" },
  ]);
});

test("a session that may not answer has the form, switched off, the server's reason and the command", async () => {
  const server = await open("waiting-read-only");
  expect(gate().textContent).toContain("Read only");
  expect(button().getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(button());
  fireEvent.click(within(gate()).getByRole("radio", { name: "reject" }));
  fireEvent.change(within(gate()).getByRole("textbox"), {
    target: { value: "not yet" },
  });
  await pass();
  expect(server.sent).toEqual([]);
  expect(gate().textContent).toContain(
    "ofs answer g-ship1 reject --text 'not yet'",
  );
  expect(gate().textContent).toContain("was started with --read-only");
});

test("a server that says nothing of acting is one the page cannot answer through", async () => {
  // The states of the page before it could act: no session, no rights.
  await open("long-names");
  const form = screen.getByRole("region", { name: /^Human gate/ });
  expect(form.textContent).toContain("Read only");
  expect(form.textContent).toContain("This control room's server cannot act.");
});

const criteria = () =>
  within(gate()).queryByRole("group", { name: "Acceptance criteria" });
const press = (name: string) =>
  fireEvent.click(within(gate()).getByRole("button", { name }));

test("the criteria stand in the form only under an answer that may change them, as the server says", async () => {
  await open("waiting-criteria");
  // `approve` is chosen first, and may change none.
  expect(criteria()).toBeNull();
  fireEvent.click(within(gate()).getByRole("radio", { name: "reject" }));
  expect(criteria()?.textContent).toContain(
    "AC1Given two indexes, the swap is atomic.",
  );
  expect(criteria()?.textContent).toContain("They stay as they are.");
  fireEvent.click(within(gate()).getByRole("radio", { name: "approve" }));
  expect(criteria()).toBeNull();
  // A gate whose rights name no criteria has none in its form, whatever is chosen.
  cleanup();
  await open("waiting");
  fireEvent.click(within(gate()).getByRole("radio", { name: "reject" }));
  expect(criteria()).toBeNull();
});

test("one criterion removed, one changed and one added go with the answer as single changes", async () => {
  const server = await open("waiting-criteria");
  fireEvent.click(within(gate()).getByRole("radio", { name: "reject" }));
  press("Remove AC1");
  press("Change AC2");
  fireEvent.change(within(gate()).getByLabelText("The words of AC2"), {
    target: {
      value: " Given a failed swap, the old index answers and says so. ",
    },
  });
  press("Done");
  fireEvent.change(within(gate()).getByLabelText("Add a criterion"), {
    target: { value: "Given a swap, the log names both indexes." },
  });
  press("Add");
  expect(criteria()?.textContent).toContain("3 changes go with the answer.");
  expect(criteria()?.textContent).toContain("· removed");
  expect(criteria()?.textContent).toContain("says so.· changed");
  fireEvent.click(button());
  await pass();
  expect(server.sent).toEqual([
    [
      "/api/act/answer",
      {
        gate: "g-ship1",
        choice: "reject",
        removeCriteria: ["AC1"],
        changeCriteria: [
          {
            id: "AC2",
            text: "Given a failed swap, the old index answers and says so.",
          },
        ],
        addCriteria: ["Given a swap, the log names both indexes."],
      },
    ],
  ]);
});

test("a change that is taken back is not sent, nor one made under an answer that may carry none", async () => {
  const server = await open("waiting-criteria");
  fireEvent.click(within(gate()).getByRole("radio", { name: "reject" }));
  press("Remove AC1");
  press("Keep AC1");
  press("Change AC2");
  // The same words, and then no words: neither is a change.
  press("Done");
  press("Change AC2");
  fireEvent.change(within(gate()).getByLabelText("The words of AC2"), {
    target: { value: "  " },
  });
  press("Done");
  fireEvent.change(within(gate()).getByLabelText("Add a criterion"), {
    target: { value: "Given a swap, it is logged." },
  });
  press("Add");
  press("Remove the new criterion 1");
  expect(criteria()?.textContent).toContain("They stay as they are.");
  press("Remove AC2");
  // The answer is changed to one that may carry no criteria: the change stays here.
  fireEvent.click(within(gate()).getByRole("radio", { name: "approve" }));
  fireEvent.click(button());
  await pass();
  expect(server.sent).toEqual([
    ["/api/act/answer", { gate: "g-ship1", choice: "approve" }],
  ]);
});

test("a note half written is there after a reload, for its gate alone, and gone once the gate was answered", async () => {
  const note = () =>
    within(gate()).getByRole<HTMLTextAreaElement>("textbox", {
      name: /^Note to/,
    });
  await open("answer-taken");
  fireEvent.change(note(), { target: { value: "not yet" } });
  cleanup();
  await open("answer-taken");
  expect(note().value).toBe("not yet");
  expect(Object.keys(localStorage)).toEqual([
    "ofs-app-draft:gate:storefront-00000001:g-ship1:note",
  ]);
  fireEvent.click(button());
  await pass();
  cleanup();
  expect(localStorage).toHaveLength(0);
  await open("answer-taken");
  expect(note().value).toBe("");
});
