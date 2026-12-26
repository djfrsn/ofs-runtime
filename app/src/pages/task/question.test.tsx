/**
 * What a task waits for a person to say, in the place of the message box: that the box is not
 * beside it and is back with its words afterwards, what a plan and an agent's question are drawn
 * as, and two gates that wait. What an answer sends, and who may give one: `answer.test.tsx`;
 * where it stands and how high it gets: `test/browser/next/task-question.test.ts`.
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
import { askedWords } from "./asked-words.ts";
import { blockedPath } from "./blocked.tsx";
import { ACTING_STATES } from "./seed-acting.ts";
import { made, RUNNING, WAITING } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** Opens a state; `say` is what the server answers from then on, told by its stream. */
async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  let since: ReadonlyMap<string, object> = new Map();
  const { ask } = server.services;
  const services = {
    ...server.services,
    ask: async (path: string) => {
      const said = since.get(path);
      return said === undefined ? ask(path) : Response.json(said);
    },
  };
  render(<Shell services={services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass();
  const say = async (answers: ReadonlyMap<string, object>) => {
    since = answers;
    server.breakStream();
    server.returnStream();
    await pass();
  };
  return { say, sent: server.sent };
}

const box = () =>
  screen.queryByRole<HTMLTextAreaElement>("textbox", { name: /^Message to/ });
const during = () =>
  screen.getByRole("switch", { name: "Send during the turn" });
const question = (name: RegExp = /^Human gate/) =>
  screen.getByRole("region", { name });
const press = (name: string | RegExp) =>
  fireEvent.click(within(question()).getByRole("button", { name }));
const asks = () =>
  within(question()).getByRole("heading", { level: 2 }).textContent;
/** The names of the rows, in their order. */
const rows = () =>
  [
    ...question().querySelectorAll(
      ".ofs-question-row > :first-child, .ofs-line-fold-title",
    ),
  ].map((name) => name.textContent);

test("a question stands in the place of the message box, and takes no focus by itself", async () => {
  await open("waiting");
  expect(asks()).toBe("Ship this change?");
  expect(box()).toBeNull();
  expect(question().contains(document.activeElement)).toBe(false);
  // It is not among what happened as well.
  const happened = screen.getByRole("list", {
    name: "What happened, stage by stage",
  });
  expect(happened.contains(question())).toBe(false);
});

test("a plan has a row for each field, in words, and its JSON one press away", async () => {
  await open("question-plan");
  expect(rows().slice(0, 6)).toEqual([
    "Goal",
    "Steps",
    "Left out",
    "Risk",
    "Open questions",
    "JSON",
  ]);
  expect(question().textContent).not.toMatch(/[{}]|leftOut/);
  press("Steps");
  expect(within(question()).getAllByRole("listitem")[0]?.textContent).toContain(
    "Move the build to a nightly job.",
  );
  press("JSON");
  expect(question().querySelector("pre")?.textContent).toMatch(
    /^\{\s*"goal": /,
  );
});

test("a gate's text is shown as it was written, with its lines and the marks in its commands", async () => {
  const { say } = await open("waiting");
  const plan = [
    "Proof plan (sha256 4f1c09ab):",
    "- AC1: Given the night, when the job runs, then the index is built.",
    "    proof: test/nightly.test.ts",
    "",
    "The runtime will run these commands itself, in clean checkouts:",
    "  npx vitest run test/*.test.ts src/*.test.ts",
    "  npm run __checks__",
  ];
  const openGates = WAITING.openGates.map((one) => ({
    ...one,
    question: plan.join("\n"),
  }));
  await say(made({ ...WAITING, openGates }).answers);
  expect(asks()).toBe("Proof plan (sha256 4f1c09ab):");
  press("Context");
  expect(question().querySelector(".ofs-question-plain")?.textContent).toBe(
    plan.slice(1).join("\n"),
  );
});

const judged = (id: string, met: boolean) => ({
  id,
  text: id,
  review: { met, evidence: "read" },
});

test("criteria an answer may change still say which of them the review found not met", async () => {
  const { say } = await open("waiting-criteria");
  await say(
    new Map([
      ...ACTING_STATES.criteria.answers,
      [
        `/api/task/${WAITING.id}/evidence`,
        {
          criteria: [judged("AC1", true), judged("AC2", false)],
          criteriaFrom: "plan",
          plan: null,
          notProven: [],
          sheet: false,
          decisions: [],
          history: [],
        },
      ],
    ]),
  );
  expect(rows().filter((name) => name === "Criteria")).toHaveLength(1);
  expect(question().textContent).toContain("Criteria1/2 metwith Reject");
  press("Criteria");
  const list = within(question()).getAllByRole("listitem");
  expect(list.map((one) => one.textContent.includes("Not met: "))).toEqual([
    false,
    true,
  ]);
  // Words nobody has judged yet are not called unmet.
  press("Change AC2");
  fireEvent.change(
    within(question()).getByRole("textbox", { name: "The words of AC2" }),
    { target: { value: "Given a failed swap, nothing changes." } },
  );
  press("Done");
  expect(question().textContent).not.toContain("Not met: ");
});

test("an agent's question has its recommendation and its reasons in rows of their own", async () => {
  await open("question-parts");
  expect(asks()).toMatch(/^Should the nightly job build from orders/);
  expect(rows().slice(0, 2)).toEqual(["Recommended", "Why it stopped"]);
});

test("AC5: a ship gate the worker asked for early has the rows of a ship gate", async () => {
  const { say } = await open("question-ship");
  const openGates = WAITING.openGates.map((one) => ({
    ...one,
    stage: "implement",
    question:
      "Reason: Main had moved.\n\nThe landing failed and is mended. Ship it again?",
    presented: "",
  }));
  const task = `/api/task/${WAITING.id}`;
  await say(
    new Map([
      [task, made({ ...WAITING, openGates }).answers.get(task) ?? {}],
      // The server names only the gates that block, as `test/ui/blocked.test.ts` has it.
      [blockedPath(WAITING.id), { gates: [] }],
    ]),
  );
  expect(asks()).toBe("Ship it again?");
  expect(rows()).toEqual(
    expect.arrayContaining(["Context", "Review", "Criteria", "Checks"]),
  );
  expect(rows()).not.toContain("Reason");
});

test("an agent's question that is one text is shown as that, once, and is answered in words", async () => {
  const { sent } = await open("waiting-decision");
  expect(asks()).toMatch(/^Which index should the nightly job build from/);
  expect(question().textContent).toContain("I recommend orders");
  expect(rows()).toEqual([]);
  const said = screen.getByRole("main").textContent;
  expect(said.split("Which index should the nightly job")).toHaveLength(2);
  fireEvent.change(within(question()).getByRole("textbox"), {
    target: { value: "orders" },
  });
  press("Answer");
  await pass();
  expect(sent.map(([, body]) => body)).toEqual([
    expect.objectContaining({ text: "orders" }),
  ]);
});

test("of two gates one is shown and the other is one press away, with what was written in each kept", async () => {
  const { sent } = await open("waiting-two");
  const gate = () => question().getAttribute("aria-label");
  const note = () =>
    within(question()).getByRole<HTMLTextAreaElement>("textbox");
  expect(gate()).toBe("Human gate: ship, after Review");
  expect(question().textContent).toContain("1 of 2");
  fireEvent.change(note(), { target: { value: "of the first" } });
  press("The next one");
  expect(gate()).toBe("Human gate: docs, after Review");
  // The button that was pressed is gone with its box: the focus is on the one that came.
  expect(document.activeElement).toBe(question());
  expect(question().textContent).toContain("2 of 2");
  expect(note().value).toBe("");
  press("The next one");
  expect(note().value).toBe("of the first");
  expect(document.activeElement).toBe(question());
  press("The one before");
  press("Approve");
  await pass();
  expect(sent.map(([, body]) => body)).toEqual([
    { gate: "g-docs1", choice: "approve" },
  ]);
});

test("a failed task asks for its two answers in the same place, with what was tried", async () => {
  const { sent } = await open("failed-person");
  const failed = question(/^Task failed$/);
  expect(box()).toBeNull();
  expect(failed.textContent).toContain("unit-tests failed in Unit tests");
  expect(failed.textContent).toContain("3 of 3 attempts");
  within(failed).getByRole("button", { name: "Mark resolved" });
  fireEvent.click(within(failed).getByRole("button", { name: /^Retry/ }));
  await pass();
  expect(sent.map(([path]) => path)).toEqual(["/api/act/task/retry"]);
});

test("a gate opens over a message half written: the box is back with its words after the answer", async () => {
  const { say } = await open("running-person");
  const TYPED = "Log how long the build took.";
  fireEvent.change(screen.getByRole("textbox", { name: /^Message to/ }), {
    target: { value: TYPED },
  });

  const at = { ...WAITING, id: RUNNING.id };
  const rights = [...ACTING_STATES.waiting.answers].filter(([path]) =>
    path.includes("gate"),
  );
  await say(new Map([...made(at).answers, ...rights]));
  expect(asks()).toBe("Ship this change?");
  expect(box()).toBeNull();

  await say(made(RUNNING).answers);
  expect(screen.queryByRole("region", { name: /^Human gate/ })).toBeNull();
  expect([box()?.value, box()?.readOnly]).toEqual([TYPED, false]);
});

test("whom a message goes to and when are still as they were chosen after a question, with the words", async () => {
  const { say, sent } = await open("running-person");
  const TYPED = "The slow query is known.";
  const choose = async (name: RegExp) => {
    fireEvent.click(screen.getByRole("button", { name: /^To / }));
    await pass();
    fireEvent.click(screen.getByRole("menuitemradio", { name }));
    await pass();
  };
  fireEvent.click(during());
  await choose(/^Review worker/);
  const words = box();
  if (words === null) throw new Error("no box");
  fireEvent.change(words, { target: { value: TYPED } });

  await say(made({ ...WAITING, id: RUNNING.id }).answers);
  expect(box()).toBeNull();
  await say(made(RUNNING).answers);
  expect(box()?.getAttribute("aria-label")).toBe("Message to Review worker");
  expect(box()?.value).toBe(TYPED);

  await choose(/^Implement worker/);
  expect(during().getAttribute("aria-checked")).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Send the message" }));
  await pass();
  expect(sent.map(([, body]) => body)).toEqual([
    {
      task: RUNNING.id,
      to: "implement-worker",
      text: TYPED,
      way: "after-turn",
    },
  ]);
});

test("a task that asks nothing has the message box", async () => {
  for (const state of ["running-person", "held-person"]) {
    await open(state);
    expect(box(), state).not.toBeNull();
    cleanup();
  }
});

test("what is asked is told from what leads to it, and a long text is never cut without the whole of it", () => {
  expect(askedWords("Nothing blocks. Ship this change?", false)).toEqual({
    title: "Ship this change?",
    rest: "Nothing blocks.",
    parts: [],
  });
  expect(askedWords("Approve the plan. It has three steps.", false)).toEqual({
    title: "Approve the plan.",
    rest: "It has three steps.",
    parts: [],
  });
  // A point inside of a word ends no sentence.
  for (const last of [
    "Should the job build from `orders.v2`?",
    "Should it build from a table, e.g. orders?",
  ])
    expect(askedWords(`I read both tables. ${last}`, true)).toEqual({
      title: last,
      rest: "I read both tables.",
      parts: [],
    });
  // The lines under the first keep how far they are set in.
  expect(askedWords("Run these:\n\n  a *.ts\n    b\n", false).rest).toBe(
    "  a *.ts\n    b",
  );
  const long = `Which of them ${"and which ".repeat(20)}is it?`;
  expect(askedWords(long, false).rest).toBe(long);
  const written = "Which?\n\nRecommended: a.\n\n**Why it stopped**\nBoth fit.";
  expect(askedWords(written, true).parts).toEqual([
    { label: "Recommended", text: "a." },
    { label: "Why it stopped", text: "Both fit." },
  ]);
  // A gate of the blueprint is not read for parts.
  expect(askedWords(written, false).parts).toEqual([]);
  // A text that begins with a part is the text it is.
  expect(askedWords("Reason: it is late.", true)).toEqual({
    title: "Reason: it is late.",
    rest: "",
    parts: [],
  });
});

test("what is known of a question is behind one press, which the page has on a phone", async () => {
  await open("waiting");
  const details = within(question()).getByRole("button", { name: "Details" });
  const facts = document.getElementById(
    details.getAttribute("aria-controls") ?? "",
  );
  expect(details.getAttribute("aria-expanded")).toBe("false");
  expect(facts?.hasAttribute("data-open")).toBe(false);
  fireEvent.click(details);
  expect(details.getAttribute("aria-expanded")).toBe("true");
  expect(facts?.hasAttribute("data-open")).toBe(true);
});
