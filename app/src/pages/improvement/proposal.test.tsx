/** What one proposal's page says and does, in the frame over its made-up server. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { SESSION_PATH } from "../../../../src/app/act.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { dismissCommand } from "./dismiss.ts";
import { Signals } from "./evidence.tsx";
import { FACTORY, OPEN, proposal } from "./seed.ts";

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

const main = () => screen.getByRole("main").textContent;
const card = (name: string) => screen.getByRole("region", { name });
const off = (element: HTMLElement) => element.getAttribute("aria-disabled");
const steps = (list: string) =>
  within(screen.getByRole("list", { name: list }))
    .getAllByRole("listitem")
    .map((row) => row.textContent);

async function reject(reason = "") {
  const answer = card("Your answer");
  fireEvent.click(within(answer).getByRole("tab", { name: "Reject" }));
  await pass();
  if (reason !== "")
    fireEvent.change(within(answer).getByLabelText("Why (optional)"), {
      target: { value: reason },
    });
  return answer;
}

const button = (answer: HTMLElement) =>
  within(answer).getByRole("button", { name: /Reject the proposal/ });

test("a proposal has a page of its own: where it is, the way back, and what its record says", async () => {
  await open("proposal-open");
  expect(
    screen.getAllByRole("heading", { level: 1 }).map((one) => one.textContent),
  ).toEqual(["Tell the implementer to run the tests before it finishes."]);
  const crumbs = within(
    screen.getByRole("navigation", { name: "Where you are" }),
  ).getAllByRole("listitem");
  expect(crumbs.slice(-2).map((step) => step.textContent)).toEqual([
    "Self-improvement",
    "p-1a2b3c4d-1",
  ]);
  expect(
    screen
      .getAllByRole("link", { name: "Self-improvement" })
      .map((link) => link.getAttribute("href")),
  ).toContain(`/${FACTORY.id}/improvement`);
  expect(main()).toContain("started by release-desk at a terminal (cli)");
  expect(main()).toContain("3 signals in 3 taskscheck failed: tests");
  expect(card("What it found").textContent).toBe(
    "What it foundThree tasks ended with the tests failing after the implementer had said it was done. The worker's instructions did not ask for a run of the tests.",
  );
  expect(card("Changes").textContent).toContain(
    "Expected to prevent: a check that fails on work reported as done",
  );
  expect(card("Compare on the benchmark").textContent).toContain(
    "ofs improve compare p-1a2b3c4d-1",
  );
});

test("the change is shown line by line, with what was put in and taken away", async () => {
  await open("proposal-open");
  const change = card("The change");
  expect(change.textContent).toContain("1 file · 4 lines put in, 1 taken away");
  expect(change.textContent).toContain("workers/implementer/worker.md");
  const rows = within(
    within(change).getByRole("table", {
      name: "The lines of workers/implementer/worker.md",
    }),
  ).getAllByRole("row");
  expect(rows).toHaveLength(8);
  expect(rows[2]?.textContent).toBe(
    "13−taken away: - Say that you are done when the change is made.",
  );
  expect(rows[3]?.textContent).toBe(
    "13+put in: - Run the tests of what you changed before you finish.",
  );
  expect(rows[7]?.textContent).toBe(
    "1417- Keep the change to what the spec names.",
  );
});

test("a change that is cut, gone or not served gives the command that prints it", async () => {
  await open("change-cut");
  expect(card("The change").textContent).toContain(
    "2 files · 7 lines put in, 1 taken away",
  );
  expect(card("The change").textContent).toContain(
    "Only its first lines are shown. The command prints it in your terminal, from any folder.",
  );
  expect(card("Signals").textContent).toContain("And 2 more signals.");
  cleanup();
  await open("change-gone");
  expect(card("The change").textContent).toContain(
    "its branch or its commit is not in the repository any more. The command prints it in your terminal, from any folder.",
  );
  expect(card("The change").textContent).toContain(
    "ofs improve diff p-1a2b3c4d-1",
  );
  cleanup();
  await open("no-detail");
  expect(card("The change").textContent).toContain(
    "This server did not send the lines of the change. The command prints it",
  );
  // The signals are then their ids alone, each a link into its task.
  expect(
    within(card("Signals"))
      .getByRole("link", { name: "Task t-k3m9qa" })
      .getAttribute("href"),
  ).toBe(`/${FACTORY.id}/tasks/t-k3m9qa/events/e-000041`);
});

test("each signal names its task, what it is and what the log says, and leads to its event", async () => {
  await open("proposal-open");
  const signals = card("Signals");
  const link = within(signals).getByRole("link", {
    name: "Show the delivery date in the cart",
  });
  expect(link.getAttribute("href")).toBe(
    `/${FACTORY.id}/tasks/t-k3m9qa/events/e-000041`,
  );
  expect(signals.textContent).toContain(
    "check failedstage implementworker implementertests: exit 1From the log: FAIL test/cart/delivery.test.ts",
  );
  expect(signals.textContent).toContain("judge not validated");
});

test("a signal a plugin gave leads to its task, is in the plugin's words, and shows its evidence", async () => {
  await open("proposal-of-plugin");
  const signals = card("Signals");
  const href = (name: string | RegExp) =>
    within(signals).getByRole("link", { name }).getAttribute("href");
  // It is no event of the log, so there is none to open.
  expect(href("Show the delivery date")).toBe(`/${FACTORY.id}/tasks/t-k3m9qa`);
  expect(
    within(signals)
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href")?.includes("/events/")),
  ).toEqual([]);
  expect(signals.textContent).toContain(
    "From the plugin example.pull-requests: The pull request was closed without being merged.",
  );
  expect(signals.textContent).not.toContain("From the log");
  expect(signals.textContent).toContain(
    "The signals of a plugin the proposal is made from.",
  );
  const outside = "https://example.com/storefront/pull/41";
  expect(href(/pull\/41/)).toBe(outside);
  expect(signals.textContent).toContain(`Evidence: ${outside}`);
  const inside = `/${FACTORY.id}/tasks/t-p7wd2c`;
  expect(href(inside)).toBe(inside);
});

test("from a server that sends ids alone, a plugin's signal leads to its task too", () => {
  const { container } = render(
    <Signals
      factory={FACTORY.id}
      detail={null}
      data={proposal(OPEN, {
        events: [{ eventId: "s-00000000000000a1", taskId: "t-k3m9qa" }],
      })}
    />,
  );
  expect(container.querySelector("a")?.getAttribute("href")).toBe(
    `/${FACTORY.id}/tasks/t-k3m9qa`,
  );
  expect(container.textContent).toContain("They are no events of the log");
});

test("the checks are what the runtime checked, and the one it does not is off", async () => {
  await open("proposal-open");
  const rows = within(
    screen.getByRole("list", { name: "What was checked of the change" }),
  ).getAllByRole("listitem");
  expect(rows.map((row) => row.textContent?.slice(0, 22))).toEqual([
    "No control loosenedThe",
    "The changed factory va",
    "Merges cleanly: not bu",
  ]);
  expect(rows.map(off)).toEqual([null, null, "true"]);
});

test("the history is the record's: started, proposed, and what became of it", async () => {
  await open("proposal-open");
  const history = "What happened to the proposal, newest first";
  expect(steps(history)).toEqual([
    "Proposedforeman · in 1 turn",
    "Startedrelease-desk · at a terminal · 12m ago",
  ]);
  cleanup();
  await open("proposal-dismissed");
  expect(steps(history)[0]).toBe("Dismissedrelease-desk · 4d ago · applied");
  cleanup();
  await open("proposal-merged");
  expect(steps(history)[0]).toContain(
    "Who merged it, and when, is not recorded",
  );
  expect(card("Before and after").textContent).toContain("Not built yet.");
  expect(card("Compare on the benchmark").textContent).toContain(
    "Compared. Suite smoke: as it is on ",
  );
});

test("what the design draws and the runtime does not record keeps its place, off", async () => {
  await open("proposal-open");
  for (const [title, name] of [
    ["Request", /Open the request/],
    ["Tasks the merge holds", /Send back to the task/],
    ["Tasks the merge holds", /^Merge/],
    ["Compare on the benchmark", /Open the comparison/],
    ["Your answer", /Approve and merge/],
  ] as const)
    expect(off(within(card(title)).getByRole("button", { name }))).toBe("true");
  const tabs = within(card("Your answer")).getAllByRole("tab");
  expect(tabs.map((tab) => tab.textContent)).toEqual([
    "Approve",
    "Send back: Not built yet",
    "Reject",
  ]);
  expect(tabs.map(off)).toEqual(["false", "true", "false"]);
});

test("who cannot act sees why, the button off, and the command with the reason typed", async () => {
  const server = await open("answer-read-only");
  const answer = await reject("it's applied");
  expect(answer.textContent).toContain("Locked");
  expect(answer.textContent).toContain("was started with --read-only");
  expect(off(button(answer))).toBe("true");
  fireEvent.click(button(answer));
  await pass();
  expect(server.sent).toEqual([]);
  expect(answer.textContent).toContain(
    `ofs improve dismiss p-1a2b3c4d-1 --reason 'it'\\''s applied' --factory ${FACTORY.id}`,
  );
  cleanup();
  await open("answer-delegate");
  expect(card("Your answer").textContent).toContain(
    "foreman-bot is a delegate, and only a person dismisses a proposal.",
  );
});

test("until the server has said who is here, the form claims neither a person nor a lock, and sends nothing", async () => {
  const server = seededServer("improvement/answer-read-only");
  if (server === undefined) throw new Error("no state answer-read-only");
  const held: (() => void)[] = [];
  const said = new Promise<void>((resolve) => held.push(resolve));
  const ask = async (path: string) => {
    if (path === SESSION_PATH) await said;
    return server.services.ask(path);
  };
  render(<Shell services={{ ...server.services, ask }} />);
  await act(() => import("./improvement.tsx"));
  await pass();
  const answer = await reject();
  expect(answer.textContent).toContain("Rejecting dismisses the proposal.");
  expect(answer.textContent).not.toMatch(/as you|Locked|does the same/);
  expect(off(button(answer))).toBe("true");
  fireEvent.click(button(answer));
  await pass();
  expect(server.sent).toEqual([]);
  for (const say of held) say();
  await pass();
  expect(answer.textContent).toContain("Locked");
  expect(answer.textContent).toContain("was started with --read-only");
});

test("a person rejects: the dismissal is sent once, and the page shows what the server then says", async () => {
  const server = await open("answer-dismisses");
  const answer = await reject("applied by hand");
  expect(answer.textContent).toContain("dismisses the proposal, as you.");
  expect(answer.textContent).toContain("it does the same");
  expect(answer.textContent).not.toContain("Locked");
  fireEvent.click(button(answer));
  await pass();
  expect(server.sent).toEqual([
    [
      "/api/act/improve/dismiss",
      {
        factory: FACTORY.id,
        proposal: "p-1a2b3c4d-1",
        reason: "applied by hand",
      },
    ],
  ]);
  expect(card("Your answer").textContent).toBe(
    "Your answerDismissed by sam: applied by hand.",
  );
  expect(main()).toContain("Dismissedsam · now · applied by hand");
});

test("while it is sent the button works and takes no second click", async () => {
  const server = await open("answer-sending");
  const answer = await reject();
  fireEvent.click(button(answer));
  await pass();
  const busy = within(answer).getByRole("button", { name: /Rejecting/ });
  expect(busy.getAttribute("aria-busy")).toBe("true");
  fireEvent.click(busy);
  await pass();
  expect(server.sent).toHaveLength(1);
  // Without a reason none is sent.
  expect(server.sent[0]?.[1]).toEqual({
    factory: FACTORY.id,
    proposal: "p-1a2b3c4d-1",
  });
});

test("a dismissal the server did not take says why, with the command, and can be sent again", async () => {
  const server = await open("answer-refused");
  const answer = await reject();
  fireEvent.click(button(answer));
  await pass();
  const alert = within(answer).getByRole("alert");
  expect(alert.textContent).toContain("the dismissal could not be recorded");
  expect(answer.textContent).toContain(
    `ofs improve dismiss p-1a2b3c4d-1 --factory ${FACTORY.id}`,
  );
  fireEvent.click(button(answer));
  await pass();
  expect(server.sent).toHaveLength(2);
});

test("a proposal somebody else dismissed first is shown as dismissed, with the server's words", async () => {
  await open("answer-too-late");
  const answer = await reject();
  fireEvent.click(button(answer));
  await pass();
  expect(card("Your answer").textContent).toBe(
    "Your answerDismissed by sam: applied by hand.",
  );
  expect(document.body.textContent).toContain(
    "proposal p-1a2b3c4d-1 is not open: it is dismissed",
  );
});

test("a proposal that is answered has nothing to answer it by", async () => {
  await open("proposal-dismissed");
  const answer = card("Your answer");
  expect(within(answer).queryByRole("tab")).toBeNull();
  expect(answer.textContent).not.toContain("Locked");
  expect(main()).toContain("Patch fileproposal.patch");
  expect(card("The change").textContent).toContain(
    "ofs improve diff p-6a6b6c6d-1",
  );
});

test("a refused proposal says what was refused, turn by turn, and has no change", async () => {
  await open("proposal-refused");
  expect(card("Why it was refused").textContent).toContain("Turn 2permission");
  expect(card("Your answer").textContent).toContain("Refused by the runtime.");
  expect(screen.queryByRole("region", { name: "The change" })).toBeNull();
  expect(screen.queryByRole("region", { name: "Checks" })).toBeNull();
  expect(steps("What happened to the proposal, newest first")[0]).toBe(
    "Refused by the runtime2 turns refused; nothing was kept",
  );
});

test("the command that dismisses, with each word safe for a shell", () => {
  const asked = { factory: "f-1", proposal: "p-1a2b3c4d-1" };
  expect(dismissCommand({ ...asked, reason: "  " })).toBe(
    "ofs improve dismiss p-1a2b3c4d-1 --factory f-1",
  );
  expect(dismissCommand({ ...asked, reason: "$(rm -rf) `x`" })).toBe(
    "ofs improve dismiss p-1a2b3c4d-1 --reason '$(rm -rf) `x`' --factory f-1",
  );
});
