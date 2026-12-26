/** What the page of a proposal that is a task says and does, in the frame over its made-up server. */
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
import { FACTORY } from "./seed.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`improvement/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  await act(() => import("./improvement.tsx"));
  await pass();
  return server;
}

const card = (name: string) => screen.getByRole("region", { name });
const words = (name: string) => card(name).textContent;
const main = () => screen.getByRole("main").textContent;
const titles = (list: string) =>
  [
    ...screen
      .getByRole("list", { name: list })
      .querySelectorAll(".kit-case-line"),
  ].map((line) => line.textContent);
const history = () =>
  within(
    screen.getByRole("list", {
      name: "What happened to the proposal, newest first",
    }),
  )
    .getAllByRole("listitem")
    .map((row) => row.textContent);

const press = async (name: string | RegExp) => {
  fireEvent.click(within(card("Your answer")).getByRole("button", { name }));
  await pass();
};
const choose = async (name: string) => {
  fireEvent.click(within(card("Your answer")).getByRole("tab", { name }));
  await pass();
};
const type = async (label: string, value: string) => {
  fireEvent.change(within(card("Your answer")).getByLabelText(label), {
    target: { value },
  });
  await pass();
};

test("the list has each proposal where it stands: to review, in flight, or done", async () => {
  await open("asked-list");
  expect(titles("Proposals to review")).toEqual([
    "Have the implementer run the tests before it finishesWaiting for you: It goes on when a person answers",
    "Sign in to the package registry againWaiting for you: It goes on when a person answers",
    "Have the implementer run the tests before it finishesWaiting for you: It goes on when a person answers",
  ]);
  expect(titles("Proposals in flight")).toEqual([
    "check failed: testsProposing",
    "Have the implementer run the tests before it finishesSent back: The agent is at work on your note",
    "Have the implementer run the tests before it finishesIn flight: Its task makes the change",
    "Have the implementer run the tests before it finishesAt the ship gate: Its task waits for your answer",
  ]);
  expect(titles("Proposals that are done")).toEqual([
    "Have the implementer run the tests before it finishesMerged: The change of its task",
    "Name the test commandRejected",
    "check failed: testsNothing in common",
  ]);
  expect(words("In flight")).toContain("Not known yet3 signals in 3 tasks");
});

test("a proposal that waits says what it found, what it asks for and which tasks show it", async () => {
  await open("asked-waiting");
  expect(
    screen.getAllByRole("heading", { level: 1 }).map((one) => one.textContent),
  ).toEqual(["Have the implementer run the tests before it finishes"]);
  expect(words("What it found")).toContain("Three tasks failed the check");
  expect(words("Request")).toContain("For a task in storefront.");
  expect(words("Request")).toContain("Tell the implementer to run the tests");
  const problems = within(card("Tasks with this problem"));
  expect(
    problems.getAllByRole("link").map((link) => link.getAttribute("href")),
  ).toEqual([
    `/${FACTORY.id}/tasks/t-k3m9qa/events/e-000041`,
    `/${FACTORY.id}/tasks/t-p7wd2c/events/e-000067`,
    `/${FACTORY.id}/tasks/t-x4hn8s/events/e-000102`,
  ]);
  // Called by its title with the ticket under it, by the start of its request, or by its id alone.
  expect(problems.getAllByRole("link").map((link) => link.textContent)).toEqual(
    [
      "Show the delivery date in the basket SHOP-218",
      "Round prices to the currency's smallest unit",
      "Task t-x4hn8s",
    ],
  );
  expect(problems.getAllByRole("listitem")[2]?.textContent).toContain(
    "does not show the finding",
  );
  expect(
    screen
      .getByRole("link", { name: "Open the task that proposes" })
      .getAttribute("href"),
  ).toBe(`/${FACTORY.id}/tasks/t-w4it1n`);
  expect(history()).toEqual([
    "ProposedHave the implementer run the tests before it finishes · 9m ago",
    "StartedPerson: sam · CLI · 12m ago",
  ]);
});

test("a proposal a loop started names the loop (AC9)", async () => {
  await open("asked-proposing");
  const page = screen.getByRole("main");
  expect(page.textContent).toContain(
    "started by Automation: repeated-problems",
  );
  expect(history()).toEqual(["StartedAutomation: repeated-problems · 12m ago"]);
  const named = within(page).getAllByTitle(
    "Started by the loop repeated-problems",
  );
  expect(
    named.map((one) => one.querySelectorAll("[data-start=automation]").length),
  ).toEqual([1, 1]);
});

test("a task without a title says that it has none yet at the focus, and one with a title says nothing twice", async () => {
  await open("asked-waiting");
  const [titled, standsIn] = within(
    card("Tasks with this problem"),
  ).getAllByRole("link");
  act(() => titled?.focus());
  await pass();
  expect(screen.queryByRole("tooltip")).toBeNull();
  act(() => standsIn?.focus());
  await pass();
  expect(screen.getByRole("tooltip").textContent).toBe(
    "Round prices to the currency's smallest unit\nNo title yet: this is from its request",
  );
});

test("a person approves: the answer is sent once, and the page shows the task it started", async () => {
  const server = await open("asked-approves");
  await press("Approve and start the task");
  expect(server.sent).toEqual([
    ["/api/act/answer", { gate: "g-7k2m9q", choice: "approve" }],
  ]);
  expect(words("Your answer")).toContain("Its task makes the change.");
  const link = within(card("Its task")).getByRole("link");
  expect(link.getAttribute("href")).toBe(`/${FACTORY.id}/tasks/t-c7h2ng`);
  expect(link.textContent).toBe(
    "Have the implementer run the tests before it finishes",
  );
});

test("a person changes the request before approving, and the changed one is sent", async () => {
  const server = await open("asked-approves");
  await press("Change the request first");
  await type("The request of the task", " ");
  await press(/^Approve and start the task/);
  expect(server.sent).toEqual([]);
  await type("The request of the task", "Run npm test first.");
  await press("Approve and start the task");
  expect(server.sent).toEqual([
    [
      "/api/act/answer",
      { gate: "g-7k2m9q", choice: "approve", request: "Run npm test first." },
    ],
  ]);
});

test("sending back and rejecting need words, and send them", async () => {
  for (const [tab, label, button, choice] of [
    ["Send back", "What to change", "Send it back", "send-back"],
    ["Reject", "Why", "Reject the proposal", "reject"],
  ] as const) {
    const server = await open("asked-approves");
    await choose(tab);
    await press(new RegExp(`^${button}`));
    expect(server.sent).toEqual([]);
    await type(label, "Name the command.");
    await press(button);
    expect(server.sent).toEqual([
      [
        "/api/act/answer",
        { gate: "g-7k2m9q", choice, text: "Name the command." },
      ],
    ]);
    cleanup();
  }
});

test("something to do on this machine is a command and a mark that it is done", async () => {
  await open("asked-machine");
  expect(words("What to do")).toContain("Only you can do this.");
  expect(words("What to do")).toContain("npm login");
  expect(words("Your answer")).toContain("it starts no task");
  expect(words("Your answer")).not.toContain("Change the request");
  within(card("Your answer")).getByRole("button", { name: "Mark done" });
});

test("who may not answer sees why, and the command with the words typed", async () => {
  const server = await open("asked-locked");
  expect(words("Your answer")).toContain("Locked");
  expect(words("Your answer")).toContain("was started with --read-only");
  expect(words("Your answer")).toContain("ofs answer g-7k2m9q approve");
  await choose("Reject");
  await type("Why", "Too dear.");
  await press(/^Reject the proposal/);
  expect(server.sent).toEqual([]);
  expect(words("Your answer")).toContain(
    "ofs answer g-7k2m9q reject --text 'Too dear.'",
  );
});

test("an approval the server did not take says why", async () => {
  await open("asked-refused");
  await press("Approve and start the task");
  expect(within(card("Your answer")).getByRole("alert").textContent).toContain(
    "no task was started",
  );
});

test("an approved request that was changed stands beside the proposed one", async () => {
  await open("asked-in-flight");
  expect(words("Request")).toContain("which you had changed");
  expect(words("Request")).toContain("The command is npm test.");
  expect(words("Request")).toContain("As the agent proposed it:");
  expect(history()[0]).toBe("Approved, task startedsam · 4m ago");
});

test("the history of a rejected proposal has its versions, the note and the reason", async () => {
  await open("asked-rejected");
  expect(history().map((step) => step?.split(" · ")[0])).toEqual([
    "Rejectedsam",
    "Proposed againName the test command",
    "Sent backsam",
    "ProposedHave the implementer run the tests before it finishes",
    "StartedPerson: sam",
  ]);
  expect(history()[0]).toContain("The check already does this");
});

test("grades that are hidden now are counted and not listed", async () => {
  await open("asked-hidden");
  const problems = card("Tasks with this problem");
  expect(within(problems).queryByRole("link")).toBeNull();
  expect(problems.textContent).toContain("None of its signals is shown");
  expect(problems.textContent).toContain(
    "3 signals hidden: grades of a scorer that is not validated.",
  );
  expect(problems.textContent).not.toContain("more it was not given");
});

test.each([
  ["asked-proposing", "The agent still reads the tasks below."],
  ["asked-sent-back", "The agent is at work on your note."],
  ["asked-at-limit", "Its task waits for you at another gate."],
  ["asked-at-gate", "It waits for your answer at a gate."],
  ["asked-merged", "Approved, and its change is merged."],
  ["asked-nothing", "the problems have nothing in common"],
])("%s says %j and asks for no answer", async (state, said) => {
  await open(state);
  expect(main()).toContain(said);
  expect(within(card("Your answer")).queryByRole("tab")).toBeNull();
});
