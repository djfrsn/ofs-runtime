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
import { BENCH } from "./improvement.bench.ts";
import { FACTORY } from "./seed.ts";
import {
  caseRow,
  countedText,
  judgesLeftOut,
  kindText,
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

test("a kind of signal is in words, and a plugin's names the plugin", () => {
  expect(kindText("check-failed")).toBe("check failed");
  expect(kindText("example.pull-requests/pull-request")).toBe(
    "pull request, from the plugin example.pull-requests",
  );
});

test.each([
  ["to-review", "Tell the implementer to run the tests before it finishes."],
  ["proposal-open", "This control room's server cannot act."],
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
  ["asked-list", "Nothing in common"],
  ["asked-waiting", "Approve and start the task"],
  ["asked-machine", "Only you can do this."],
  ["asked-locked", "was started with --read-only"],
  ["asked-approves", "Approve and start the task"],
  ["asked-refused", "Approve and start the task"],
  ["asked-proposing", "The agent still reads the tasks below."],
  ["asked-sent-back", "The agent is at work on your note."],
  ["asked-at-limit", "Its task waits for you at another gate."],
  ["asked-rejected", "The check already does this"],
  ["asked-in-flight", "which you had changed"],
  ["asked-at-gate", "It waits for your answer at a gate."],
  ["asked-merged", "its change is merged"],
  ["asked-nothing", "Each task failed for a reason of its own"],
  ["asked-hidden", "3 signals hidden: grades of a scorer"],
  ["loading", "Loading the proposals"],
  ["unavailable", "The control room's server does not answer"],
  ["answer-person", "Rejecting dismisses the proposal, as you."],
  ["answer-delegate", "foreman-bot is a delegate, and only a person"],
  ["answer-read-only", "was started with --read-only"],
  ["answer-sending", "Approve and merge"],
  ["answer-refused", "Approve and merge"],
  ["answer-too-late", "Approve and merge"],
  ["answer-dismisses", "Approve and merge"],
  ["change-cut", "Only its first lines are shown."],
  ["change-gone", "its branch or its commit is not in the repository any more"],
  ["no-detail", "Task t-k3m9qa"],
  ["plugin-signals", "11 signals counted in the log, 3 given by plugins"],
  ["proposal-of-plugin", "From the plugin example.pull-requests: "],
  [
    "plugins-unreadable",
    "The signals of plugins cannot be read, so none is counted: file is not a database.",
  ],
  ["new-loop", "What it watches"],
  ["new-loop-taken", "What it watches"],
  ["new-loop-invalid", "What it watches"],
  ["new-loop-delegate", "acts as the delegate foreman-bot"],
  ["new-loop-read-only", "was started with --read-only"],
  ["new-loop-branch", "is read from the branch main"],
  ["loops", "Needs a validated scorer"],
  ["loops-delegate", "Needs a validated scorer"],
  ["loops-no-runner", "No runner"],
  ["loops-none", "Agents' complaints"],
  ["loops-not-read", "The loops are not known"],
])("the state %s says %j, and React reports nothing", async (state, words) => {
  const reported = vi.spyOn(console, "error").mockReturnValue();
  await open(state);
  await pass(3000);
  expect(main()).toContain(words);
  expect(reported.mock.calls).toEqual([]);
  reported.mockRestore();
});

test("no state of the workbench is missing from the test above", () => {
  expect(BENCH.size).toBe(54);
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
  expect(main()).toContain("a person switches each loop on");
  expect(main()).toContain("11 signals counted in the log");
});

test("what repeats is of the factory, as a plugin's signals are not in its log", async () => {
  await open("plugin-signals");
  const list = screen.getByRole("list", {
    name: "What repeats in this factory",
  });
  expect(list.textContent).toContain("example.pull-requests");
});

test("a factory where nothing repeats says so, and not of its log alone", async () => {
  await open("empty");
  expect(main()).toContain("Nothing repeats in this factory yet");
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
  const rows = rowsOf("Proposals that are done");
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

test("what the runtime cannot do is drawn off: Settings and the benchmarks' cost", async () => {
  await open("to-review");
  expect(off(screen.getByRole("button", { name: /^Settings/ }))).toBe("true");
  expect(card("In flight").textContent).toContain("No proposal is in flight");
  const costs = card("What the loop costs");
  expect(costs.textContent).toContain("Proposing≥ $0.14lower bound");
  expect(costs.textContent).toContain("Reading the log$0no model");
  expect(
    costs.querySelector('.kit-amount[aria-disabled="true"]')?.textContent,
  ).toBe("Benchmarks–not built yet");
  act(() => costs.querySelector<HTMLElement>(".kit-amount-off")?.focus());
  await pass();
  expect(screen.getByRole("tooltip").textContent).toBe("Not built yet");
});

test("each pattern says how far it is towards a proposal", async () => {
  await open("to-review");
  const next = card("Next proposals");
  expect(next.textContent).toContain(
    "A pattern is a candidate with at least 3 signals from 2 different tasks",
  );
  expect(next.textContent).toContain(
    "Not counted: 3 signals used by a proposal that was answered.",
  );
  const rows = within(next)
    .getAllByRole("listitem")
    .map((row) => row.textContent);
  expect(rows).toEqual([
    "stage Implementpermission-denied6 signals, 3 needed4 tasks, 2 neededA candidate: Run now starts a proposalpermission denied, every kind together",
    "stage Implementcheck-failed3 signals, 3 needed3 tasks, 2 neededNothing to startcheck failed: tests. Its signals are in proposal p-1a2b3c4d-1, which is open.",
    "stage Implementpermission-denied2 signals, 3 needed2 tasks, 2 neededUnder the thresholdpermission denied: git push",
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
  // No way to count the grades of a scorer that is not validated.
  expect(within(dialog).queryByRole("checkbox")).toBeNull();
  const task = within(dialog).getByRole("textbox");
  fireEvent.change(task, { target: { value: "X-checkout" } });
  expect(dialog.textContent).toContain(
    "ofs improve --task X-checkout --factory storefront",
  );
  fireEvent.change(task, { target: { value: "two words" } });
  expect(dialog.textContent).not.toContain("ofs improve");
  expect(dialog.textContent).toContain("has no space in it");
  expect(
    off(within(dialog).getByRole("button", { name: /^Start the proposal/ })),
  ).toBe("true");
});

test("a scorer that is not validated is named with its counts and its cost, and none of its grades", async () => {
  await open("to-review");
  expect(card("Next proposals").textContent).toContain(
    "Failing scores count once their scorer is validated. Not validated: triage-clarity (34 tasks graded, cost ≥ $1.48, 14 of 20 labels done).",
  );
  expect(judgesLeftOut({})).toBe("");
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

test("the words of a row, a meter and a sum", () => {
  expect(stateOf({ state: "superseded" })).toEqual({
    state: "none",
    word: "superseded",
  });
  expect(stateOf({ state: "constructor", change: {} }).word).toBe(
    "constructor",
  );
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
  // A plugin's pattern has no stage: its plugin stands in that place, and its own kind beside it.
  const kind = "example.qa/bug";
  expect(
    meterOf({ ...pattern, kind }, { minSignals: 4, minTasks: 2 }),
  ).toMatchObject({ name: "plugin example.qa", kind: "bug" });
  // A roll-up holds the signals of its members once more.
  const patterns = [
    pattern,
    { ...pattern, kind, signals: 2 },
    { ...pattern, kind, signals: 2, rollup: { members: 2, top: [] } },
  ];
  expect(countedText({ signals: 3, patterns })).toBe(
    "1 signal counted in the log, 2 given by plugins",
  );
  const excluded = { used: 1, beforeSince: 2, otherTasks: 3 };
  expect(leftOut({ excluded })).toBe(
    "Not counted: 1 signal used by a proposal that was answered, 2 signals from before the time asked for, 3 signals of other tasks.",
  );
  const cost = (text: string) => ({ ...row, cost: text });
  expect(sessionsCost([])).toEqual({ label: "Proposing", value: "$0" });
  expect(sessionsCost([cost("not reported")]).value).toBe("not reported");
  expect(sessionsCost([cost("$1.5"), cost("$0.25")]).value).toBe("$1.75");
  expect(sessionsCost([cost("$1.5"), cost("≥ $1")]).value).toBe("≥ $2.50");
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
});
