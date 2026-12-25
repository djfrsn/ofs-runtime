/**
 * Checkpoints on the page of a task, over the made-up server: the card of a task that stopped at
 * one and its answers, the lines for what an answer approved ahead, how far a task runs, and that
 * a task without any has none of it. What the server says: `test/ui/checkpoints.test.ts`; the real
 * one with a real page: `test/browser/next/checkpoints.test.ts`.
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

const card = () =>
  screen.getByRole("region", { name: "Reached checkpoint: reviewed" });
const press = async (name: RegExp) => {
  fireEvent.click(within(card()).getByRole("button", { name }));
  await pass();
};
const fact = (label: string) =>
  screen.queryByText(label, { selector: "dt" })?.nextElementSibling
    ?.textContent;
const lines = () =>
  [...document.querySelectorAll(".ofs-gate-line, .ofs-checkpoint-line")].map(
    (line) => line.textContent,
  );
/** The steps of the path, with those one line folds opened. */
const path = () => {
  const rest = screen.queryByRole("button", {
    name: /more stages/,
    expanded: false,
  });
  if (rest !== null) fireEvent.click(rest);
  return [...document.querySelectorAll(".ofs-path > li[data-state]")].map(
    (step) => [step.getAttribute("data-state"), step.textContent],
  );
};

test("a task that stopped at a checkpoint shows what ran and what is ahead, in place of the gate's card", async () => {
  await open("at-checkpoint");
  expect(card().textContent).toContain("Stopped 12m ago");
  expect(card().textContent).toContain("Implement, Unit tests and Review ran.");
  expect(card().textContent).toContain(
    "Still aheadDelivercan run after you continue",
  );
  expect(screen.queryByRole("region", { name: /^Human gate/ })).toBeNull();
  expect(fact("Run to")).toBe("reviewed · said at approve-plan · reached");
  expect(fact("Checkpoints")).toBe("built passed, reviewed stopped here");
});

test.each([
  [/^Continue to the pull request$/, { to: "pull-request" }],
  [/^Continue to next stage$/, { to: "next" }],
])(
  "%s sends the answer with its target, and the task goes on",
  async (name, to) => {
    const server = await open("at-checkpoint");
    await press(name);
    expect(server.sent).toEqual([
      ["/api/act/answer", { gate: "g-stop1", choice: "continue", ...to }],
    ]);
    expect(
      screen.queryByRole("region", { name: /^Reached checkpoint/ }),
    ).toBeNull();
    expect(fact("Stage")).toBe("Deliver");
    // What was approved ahead is nobody's answer, there too.
    expect(fact("Gate answers")).toBe(
      "approve-plan · approve by sam, run-to · continue by sam",
    );
  },
);

test("iterate asks for a note, sends it once it is written, and sends nothing before", async () => {
  const server = await open("at-checkpoint");
  await press(/^Iterate at Review/);
  const dialog = screen.getByRole("dialog", { name: "Run Review again?" });
  const send = () =>
    within(dialog).getByRole("button", { name: /^Iterate at Review/ });
  expect(send().getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(send());
  expect(server.sent).toEqual([]);
  fireEvent.change(within(dialog).getByRole("textbox"), {
    target: { value: "Read the swap of the two indexes again." },
  });
  fireEvent.click(send());
  await pass();
  expect(server.sent).toEqual([
    [
      "/api/act/answer",
      {
        gate: "g-stop1",
        choice: "iterate",
        text: "Read the swap of the two indexes again.",
      },
    ],
  ]);
});

test("who is looking at the gate, and what they say, stands on the card before anybody continues", async () => {
  await open("at-checkpoint-looked-at");
  expect(card().textContent).toContain(
    "foreman-bot is looking at it · 2m agoReading the review before anybody continues.",
  );
});

test("the way to the question puts the focus on no button that gives an answer", async () => {
  const server = await open("at-checkpoint");
  fireEvent.click(screen.getByRole("button", { name: "Go to the question" }));
  expect(document.activeElement).toBe(
    within(card()).getByRole("button", { name: "Every answer and target" }),
  );
  expect(server.sent).toEqual([]);
});

test("every answer and target opens the gate's own form in the same place", async () => {
  await open("at-checkpoint");
  await press(/^Every answer and target$/);
  const form = screen.getByRole("region", { name: /^Human gate: run-to/ });
  expect(
    within(form).getByRole("group", { name: "Then run until" }),
  ).toBeDefined();
  expect(form.contains(document.activeElement)).toBe(true);
});

test("a session that may not answer has the buttons off and the commands; a delegate names no target and gives only its answers; a refusal says why", async () => {
  const names = () =>
    within(card())
      .getAllByRole("button", { name: /^(Continue|Iterate)/ })
      .map((one) => [one.textContent, one.getAttribute("aria-disabled")]);
  await open("at-checkpoint-read-only");
  expect(names().map(([, off]) => off)).toEqual(["true", "true", "true"]);
  expect(card().textContent).toContain(
    "ofs answer g-stop1 continue --to pull-request",
  );
  expect(card().textContent).toContain("ofs answer g-stop1 iterate");
  cleanup();
  const server = await open("at-checkpoint-delegate");
  expect(names()).toEqual([
    [expect.stringContaining("foreman-bot may not give this answer"), "true"],
    [expect.stringMatching(/^Continue/), null],
  ]);
  await press(/^Continue$/);
  expect(server.sent).toEqual([
    ["/api/act/answer", { gate: "g-stop1", choice: "continue" }],
  ]);
  cleanup();
  await open("at-checkpoint-refused");
  await press(/^Continue to the pull request$/);
  expect(card().textContent).toContain("the answer could not be recorded");
});

test("a gate an answer approved ahead is listed as that, once, and leads to the answer; a checkpoint passed has its line", async () => {
  await open("at-checkpoint");
  openEarlier();
  expect(lines()).toEqual([
    "Passed checkpointbuilt· kept going: the answer at approve-plan sent it to reviewed",
    "shipPre-approvedby the answer at approve-plan · task to reviewedShow the answer that approved ship",
  ]);
  // The row of an answer is somebody's: only the gate that was answered by a person has one.
  const listed = screen.getByRole("list", {
    name: "What happened, stage by stage",
  }).textContent;
  expect(listed).toContain("approve-plan approve by sam");
  expect(listed).not.toContain("ship approve");
  const link = screen.getByRole("link", {
    name: "Show the answer that approved ship",
  });
  expect(link.getAttribute("href")).toMatch(/t-stop2\/.*e-plan-answer$/);
  expect(path()).toEqual(
    expect.arrayContaining([
      ["preapproved", expect.stringMatching(/^ship.*pre-approved$/)],
      ["done", expect.stringMatching(/^built.*checkpoint$/)],
      ["stopped", expect.stringMatching(/^reviewed.*stopped here$/)],
    ]),
  );
});

test("a task told to run to a checkpoint says how far while it runs", async () => {
  await open("running-to-checkpoint");
  expect(fact("Run to")).toBe("reviewed · said at approve-plan");
  expect(fact("Checkpoints")).toBe("None reached yet");
  expect(path()).toEqual(
    expect.arrayContaining([
      ["ahead", expect.stringMatching(/^built.*checkpoint$/)],
      ["ahead", expect.stringMatching(/^reviewed.*checkpoint$/)],
    ]),
  );
});

test("a task of a factory without checkpoints has its gate's plain card, no fact, no line and no mark", async () => {
  for (const state of ["answer-taken", "running", "complete"]) {
    await open(state);
    expect([fact("Run to"), fact("Checkpoints")]).toEqual([
      undefined,
      undefined,
    ]);
    expect(lines()).toEqual([]);
    expect(screen.getByRole("main").textContent).not.toMatch(/checkpoint/i);
    expect(path().map(([kind]) => kind)).not.toContain("preapproved");
    cleanup();
  }
  await open("answer-taken");
  expect(
    screen.getByRole("region", { name: /^Human gate: ship/ }),
  ).toBeDefined();
});
