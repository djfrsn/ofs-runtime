/** What the Self-improvement page says, in the frame over its made-up server; its look: `test/browser/next/`. */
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
import { IMPROVEMENT_BENCH } from "./improvement.bench.ts";
import { FACTORY } from "./seed.ts";
import {
  caseRow,
  inRecord,
  inRepository,
  leftOut,
  meterOf,
  nameOf,
  namesPath,
  sessionsCost,
  startCommand,
  stateOf,
} from "./words.ts";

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
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./improvement.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main").textContent;
const card = (name: string) => screen.getByRole("region", { name });
const off = (element: HTMLElement) => element.getAttribute("aria-disabled");
const rowsOf = (list: string) =>
  within(screen.getByRole("list", { name: list }))
    .getAllByRole("listitem")
    .filter((row) => row.classList.contains("kit-case"))
    .map((row) => ({
      title: row.querySelector(".kit-case-title")?.textContent,
      state: row.querySelector(".kit-pill")?.textContent,
      lines: [...row.querySelectorAll(".kit-fact-line")].map(
        (line) => line.textContent,
      ),
      end: row.querySelector(".kit-case-end")?.textContent,
    }));

test.each([
  ["to-review", "Tell the implementer to run the tests before it finishes."],
  ["proposal-open", "This page only reads."],
  ["proposal-refused", "the change would allow git push for every worker"],
  ["proposal-dismissed", "Dismissed by release-desk: applied"],
  ["proposal-missing", "The record of this proposal cannot be read."],
  ["proposal-merged", "its commit is in the repository's current branch"],
  ["nothing-to-review", "Nothing to review"],
  ["empty", "No proposal has been started in this factory yet"],
  ["many", "Show all 23 patterns"],
  ["files-unreadable", "the runtime's defaults are shown: factory.yaml"],
  ["cannot-be-read", "its state was written by a newer version of the runtime"],
  ["long-names", "with-a-name-that-does-not-fit"],
  ["fields-absent", "superseded"],
  ["loading", "Loading the proposals"],
  ["unavailable", "The control room's server does not answer"],
])("the state %s says %j, and React reports nothing", async (state, words) => {
  const reported = vi.spyOn(console, "error").mockReturnValue();
  await open(state);
  await pass(3000);
  expect(main()).toContain(words);
  expect(reported.mock.calls).toEqual([]);
  reported.mockRestore();
});

test("no state of the workbench is missing from the test above", () => {
  expect(IMPROVEMENT_BENCH.size).toBe(15);
});

test("the page draws its own title, and the top bar says where it is", async () => {
  await open("to-review");
  const titles = screen.getAllByRole("heading", { level: 1 });
  expect(titles.map((title) => title.textContent)).toEqual([
    "Self-improvement",
  ]);
  const steps = within(
    screen.getByRole("navigation", { name: "Where you are" }),
  ).getAllByRole("listitem");
  expect(steps.at(-1)?.textContent).toBe("Self-improvement");
  expect(steps.at(-1)?.getAttribute("aria-current")).toBe("page");
  // What is so of the loop: the schedule is not built, and says so.
  expect(main()).toContain("a person starts each proposal");
  expect(main()).toContain("11 signals counted in the log");
  expect(off(screen.getByText("Schedule: not built yet"))).toBe("true");
});

test("the proposals that wait for a person come first, each with what stands behind it", async () => {
  await open("to-review");
  expect(card("To review").textContent).toContain("2 to review");
  expect(rowsOf("Proposals to review")).toEqual([
    {
      title: "Tell the implementer to run the tests before it finishes.",
      state: "Waiting for you: A person has not merged or dismissed it yet",
      lines: [
        "Factory3 signals in 3 taskscheck failed: tests",
        "branch ofs/improve-p-1a2b3c4d-112m ago",
      ],
      end: "Review",
    },
    {
      title: "Ask for the acceptance criteria in the spec before work starts.",
      state: "Waiting for you: A person has not merged or dismissed it yet",
      lines: [
        "Factory5 signals in 4 taskssent back to spec",
        "branch ofs/improve-p-3c3d3e3f-1yesterday",
      ],
      end: "Review",
    },
  ]);
  // The name of a row and its button both lead to the proposal's own page.
  const to = `/${FACTORY.id}/improvement/p-1a2b3c4d-1`;
  const row = within(screen.getByRole("list", { name: "Proposals to review" }));
  expect(
    row
      .getAllByRole("link")
      .slice(0, 2)
      .map((link) => link.getAttribute("href")),
  ).toEqual([to, to]);
});

test("Done has what was merged, dismissed and refused, each with its word and no button", async () => {
  await open("to-review");
  const rows = rowsOf("Proposals that are merged, dismissed or refused");
  expect(rows.map(({ state }) => state?.split(":")[0])).toEqual([
    "Merged",
    "Dismissed",
    "Refused",
  ]);
  // A refused proposal said nothing: it goes by its pattern.
  expect(rows[2]?.title).toBe("permission denied: git push");
  expect(rows[2]?.lines).toEqual([
    "Factory3 signals in 3 tasks",
    "nothing kept9d ago",
  ]);
  expect(rows.map(({ end }) => end)).toEqual([undefined, undefined, undefined]);
});

test("what the runtime cannot do is drawn off: Settings, In flight and the benchmarks' cost", async () => {
  await open("to-review");
  expect(off(screen.getByRole("button", { name: /^Settings/ }))).toBe("true");
  expect(off(screen.getByRole("button", { name: /^Open the task/ }))).toBe(
    "true",
  );
  expect(card("In flight").textContent).toContain("Not built yet.");
  const costs = card("What the loop costs");
  expect(costs.textContent).toContain("Proposal sessions≥ $0.14lower bound");
  expect(costs.textContent).toContain("Reading the log$0no model");
  expect(
    costs.querySelector('.kit-amount[aria-disabled="true"]')?.textContent,
  ).toBe("Benchmarks–not built yet");
});

test("each pattern says how far it is towards a proposal", async () => {
  await open("to-review");
  const next = card("Next proposals");
  expect(next.textContent).toContain(
    "A pattern is a candidate with at least 3 signals from 2 different tasks",
  );
  expect(next.textContent).toContain(
    "Not counted: 3 signals used by a merged or dismissed proposal.",
  );
  const rows = within(next)
    .getAllByRole("listitem")
    .map((row) => row.textContent);
  expect(rows).toEqual([
    "stage implementpermission-denied6 signals, 3 needed4 tasks, 2 neededA candidate: Run now starts a proposalpermission denied, every kind together",
    "stage implementcheck-failed3 signals, 3 needed3 tasks, 2 neededNothing to startcheck failed: tests. Its signals are in proposal p-1a2b3c4d-1, which waits for you.",
    "stage implementpermission-denied2 signals, 3 needed2 tasks, 2 neededUnder the thresholdpermission denied: git push",
  ]);
});

test("Run now gives the command for what is chosen, and starts nothing", async () => {
  await open("to-review");
  fireEvent.click(screen.getByRole("button", { name: "Run now" }));
  await pass();
  const dialog = screen.getByRole("dialog", { name: "Start a proposal" });
  expect(dialog.textContent).toContain(
    "ofs improve --pattern p-5e6f7a8b --factory storefront",
  );
  fireEvent.click(within(dialog).getByRole("checkbox"));
  expect(dialog.textContent).toContain(
    "ofs improve --pattern p-5e6f7a8b --include-unvalidated --factory storefront",
  );
  const task = within(dialog).getByRole("textbox");
  fireEvent.change(task, { target: { value: "X-checkout" } });
  expect(dialog.textContent).toContain(
    "ofs improve --task X-checkout --include-unvalidated --factory storefront",
  );
  fireEvent.change(task, { target: { value: "two words" } });
  expect(dialog.textContent).not.toContain("ofs improve");
  expect(dialog.textContent).toContain("has no space in it");
  expect(
    off(within(dialog).getByRole("button", { name: /^Start the proposal/ })),
  ).toBe("true");
});

test("without a candidate Run now still opens, for a task named by hand", async () => {
  await open("empty");
  fireEvent.click(screen.getByRole("button", { name: "Run now" }));
  await pass();
  const dialog = screen.getByRole("dialog", { name: "Start a proposal" });
  expect(dialog.textContent).toContain("No pattern is a candidate");
  expect(dialog.textContent).not.toContain("ofs improve");
});

test("only the first rows are shown until all are asked for", async () => {
  await open("many");
  expect(rowsOf("Proposals to review")).toHaveLength(10);
  fireEvent.click(
    screen.getByRole("button", { name: "Show all 12 to review" }),
  );
  await pass();
  expect(rowsOf("Proposals to review")).toHaveLength(12);
  const meters = () =>
    within(card("Next proposals")).getAllByRole("listitem").length;
  expect(meters()).toBe(5);
  fireEvent.click(screen.getByRole("button", { name: "Show all 23 patterns" }));
  await pass();
  expect(meters()).toBe(23);
});

test("a proposal has a page of its own: where it is, the way back, and what its record says", async () => {
  await open("proposal-open");
  expect(
    screen.getAllByRole("heading", { level: 1 }).map((one) => one.textContent),
  ).toEqual(["Tell the implementer to run the tests before it finishes."]);
  const steps = within(
    screen.getByRole("navigation", { name: "Where you are" }),
  ).getAllByRole("listitem");
  expect(steps.slice(-2).map((step) => step.textContent)).toEqual([
    "Self-improvement",
    "p-1a2b3c4d-1",
  ]);
  const back = `/${FACTORY.id}/improvement`;
  expect(
    screen
      .getAllByRole("link", { name: "Self-improvement" })
      .map((link) => link.getAttribute("href")),
  ).toContain(back);
  expect(main()).toContain("started by release-desk at a terminal (cli)");
  expect(main()).toContain("3 signals in 3 taskscheck failed: tests");
  // The title is the first line of what the agent said; the card has the rest.
  expect(card("What it found").textContent).toBe(
    "What it foundThree tasks ended with the tests failing after the implementer had said it was done. The worker's instructions did not ask for a run of the tests.",
  );
  expect(card("Changes").textContent).toContain(
    "on branch ofs/improve-p-1a2b3c4d-1 of storefront",
  );
  expect(card("Changes").textContent).toContain(
    "Expected to prevent: a check that fails on work reported as done",
  );
  // Each signal behind it leads to its event in the timeline of its task.
  expect(
    within(card("Signals"))
      .getByRole("link", { name: "Task t-k3m9qa" })
      .getAttribute("href"),
  ).toBe(`/${FACTORY.id}/tasks/t-k3m9qa/events/e-000041`);
  expect(card("Diff").textContent).toContain(
    "Read it in your terminal, in the repository's folder:",
  );
  expect(card("Compare on the benchmark").textContent).toContain(
    `yours to start, in the folder of the proposal's record (factories/${FACTORY.id}/improve/p-1a2b3c4d-1 under the runtime's home):`,
  );
});

test("the answer to an open proposal: merge it yourself with git, or the command that dismisses it", async () => {
  await open("proposal-open");
  const answer = card("Your answer");
  expect(answer.textContent).toContain("Read only");
  const tabs = within(answer).getAllByRole("tab");
  expect(tabs.map((tab) => tab.textContent)).toEqual([
    "Approve",
    "Send back: Not built yet",
    "Reject",
  ]);
  expect(tabs.map(off)).toEqual(["false", "true", "false"]);
  expect(answer.textContent).toContain(
    "merge branch ofs/improve-p-1a2b3c4d-1 with git",
  );
  fireEvent.click(within(answer).getByRole("tab", { name: "Reject" }));
  await pass();
  expect(answer.textContent).toContain(
    "ofs improve dismiss p-1a2b3c4d-1 --factory storefront",
  );
});

test("a proposal that is answered has nothing to answer it by", async () => {
  await open("proposal-dismissed");
  const answer = card("Your answer");
  expect(within(answer).queryByRole("tab")).toBeNull();
  expect(answer.textContent).not.toContain("Read only");
  // A patch goes by its name, and is read in the folder of the record.
  expect(main()).toContain("Patch fileproposal.patch");
  expect(card("Diff").textContent).toContain(
    `Read it in your terminal, in the folder of the proposal's record (factories/${FACTORY.id}/improve/p-6a6b6c6d-1 under the runtime's home):`,
  );
  expect(card("Diff").textContent).toContain("cat proposal.patch");
});

test("a refused proposal says what was refused, turn by turn", async () => {
  await open("proposal-refused");
  const why = card("Why it was refused");
  expect(why.textContent).toContain("Turn 2permission");
  expect(card("Your answer").textContent).toContain("Refused by the runtime.");
});

test("the words of a row, a meter and a sum", () => {
  expect(stateOf("superseded")).toEqual({ state: "none", word: "superseded" });
  expect(stateOf("constructor").word).toBe("constructor");
  const row = {
    id: "p-1",
    state: "open",
    pattern: { id: "p", label: "" },
    createdAt: "",
    where: { kind: "none" },
    cost: "",
    summary: " ",
  } as const;
  expect(caseRow(row, "shop")).toMatchObject({
    title: "p-1",
    to: "/shop/improvement/p-1",
    facts: ["", ""],
    start: "nothing kept",
    at: null,
    action: "Review",
  });
  const pattern = {
    id: "p-2",
    label: "",
    kind: "error",
    signals: 1,
    tasks: 1,
    candidate: false,
    openProposals: [],
    firstAt: "",
    lastAt: "",
  };
  expect(meterOf(pattern, { minSignals: 4, minTasks: 2 })).toMatchObject({
    name: "error",
    kind: "error",
    bar: { done: 1, total: 4, start: "1 signal, 4 needed" },
    line: "Under the threshold",
    note: "",
  });
  const excluded = { used: 1, beforeSince: 2, otherTasks: 3 };
  expect(leftOut({ excluded })).toBe(
    "Not counted: 1 signal used by a merged or dismissed proposal, 2 signals from before the time asked for, 3 signals of other tasks.",
  );
  const cost = (text: string) => ({ ...row, cost: text });
  expect(sessionsCost([])).toEqual({ label: "Proposal sessions", value: "$0" });
  expect(sessionsCost([cost("not reported")]).value).toBe("not reported");
  expect(sessionsCost([cost("$1.5"), cost("$0.25")]).value).toBe("$1.75");
  expect(sessionsCost([cost("$1.5"), cost("")])).toMatchObject({
    value: "≥ $1.50",
    note: "lower bound",
  });
});

test("the command that starts a proposal, with each word safe for a shell", () => {
  const chosen = {
    factory: "my shop",
    pattern: "p-1",
    task: "",
    unvalidated: false,
  };
  expect(startCommand(chosen)).toBe(
    "ofs improve --pattern p-1 --factory 'my shop'",
  );
  expect(startCommand({ ...chosen, task: "it's" })).toBe(
    "ofs improve --task 'it'\\''s' --factory 'my shop'",
  );
});

test("a command that names a place on the server's machine is known, and a place has a name", () => {
  expect(namesPath("git diff 1f0a...ofs/improve-p-1")).toBe(false);
  expect(namesPath("ofs improve dismiss p-1 --factory docs-site")).toBe(false);
  expect(namesPath("ofs bench core --factory /work/shop --out x.md")).toBe(
    true,
  );
  expect(namesPath("ofs register '/work/my shop'")).toBe(true);
  expect(namesPath("cat --file=C:\\work\\p.patch")).toBe(true);
  expect(namesPath("cat ~/p.patch")).toBe(true);
  expect(nameOf("/work/storefront/")).toBe("storefront");
  expect(nameOf("C:\\work\\shop")).toBe("shop");
  expect(nameOf("shop")).toBe("shop");
  expect(inRepository(undefined)).toBe("");
  expect(inRecord({})).toBe(", in the folder of the proposal's record");
});
