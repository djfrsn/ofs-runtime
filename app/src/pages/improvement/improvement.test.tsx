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
  addressWith,
  inRecord,
  inRepository,
  leftOut,
  nameOf,
  namesPath,
  openedIn,
  patternRow,
  proposalRow,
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
const firstRow = () =>
  screen.getByRole("button", { name: /^Tell the implementer/ });
const card = (name: string) => screen.getByRole("region", { name });
const rowsOf = (list: string) =>
  within(screen.getByRole("list", { name: list }))
    .getAllByRole("button", { expanded: false })
    .map((row) => ({
      title: row.querySelector(".ofs-record-title")?.textContent,
      line: row.querySelector(".ofs-record-line")?.textContent,
      state: row.querySelector(".kit-pill")?.textContent,
    }));

test.each([
  ["to-review", "Tell the implementer to run the tests before it finishes."],
  ["proposal-open", "Only a person answers a proposal"],
  ["proposal-refused", "the change would allow git push for every worker"],
  ["proposal-dismissed", "by release-desk: applied"],
  ["proposal-missing", "The record of this proposal cannot be read."],
  ["pattern-open", "ofs improve --pattern p-5e6f7a8b --factory storefront"],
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
  if (state === "fields-absent")
    fireEvent.click(screen.getByRole("tab", { name: "Done" }));
  expect(main()).toContain(words);
  expect(reported.mock.calls).toEqual([]);
  reported.mockRestore();
});

test("no state of the workbench is missing from the test above", () => {
  expect(IMPROVEMENT_BENCH.size).toBe(15);
});

test("the proposals that wait for a person come first, each with what stands behind it", async () => {
  await open("to-review");
  expect(card("Proposals").textContent).toContain("2 to review");
  expect(rowsOf("Proposals to review")).toEqual([
    {
      title: "Tell the implementer to run the tests before it finishes.",
      line: "p-1a2b3c4d-1 · 3 signals in 3 tasks · check failed: tests",
      state: "Waiting on you: A person has not merged or dismissed it yet",
    },
    {
      title: "Ask for the acceptance criteria in the spec before work starts.",
      line: "p-3c3d3e3f-1 · 5 signals in 4 tasks · sent back to spec",
      state: "Waiting on you: A person has not merged or dismissed it yet",
    },
  ]);
  const tabs = screen.getAllByRole("tab");
  expect(tabs.map((tab) => tab.textContent)).toEqual([
    "To review",
    "In flight: Not built yet",
    "Done",
  ]);
  expect(tabs[1]?.getAttribute("aria-disabled")).toBe("true");
});

test("Done has what was merged, dismissed and refused, each with its word", async () => {
  await open("to-review");
  fireEvent.click(screen.getByRole("tab", { name: "Done" }));
  await pass();
  const rows = rowsOf("Proposals that are merged, dismissed or refused");
  expect(rows.map(({ state }) => state?.split(":")[0])).toEqual([
    "Merged",
    "Dismissed",
    "Refused",
  ]);
  // A refused proposal said nothing: it goes by its pattern.
  expect(rows[2]?.title).toBe("permission denied: git push");
  expect(rows[2]?.line).toBe("p-8e8f8a8b-1 · 3 signals in 3 tasks");
});

test("a row opens its record in place, the address names it, and a second click closes it", async () => {
  const server = await open("to-review");
  const { addresses } = server.services;
  fireEvent.click(firstRow());
  await pass();
  expect(addresses.current()).toBe(
    `/${FACTORY.id}/improvement?proposal=p-1a2b3c4d-1`,
  );
  expect(firstRow().getAttribute("aria-expanded")).toBe("true");
  const record = card("Proposals");
  // The answer the runtime has is a command; the others are off, and say so.
  expect(record.textContent).toContain(
    "ofs improve dismiss p-1a2b3c4d-1 --factory storefront",
  );
  for (const name of [/^Approve/, /^Send back/])
    expect(
      within(record)
        .getByRole("button", { name })
        .getAttribute("aria-disabled"),
    ).toBe("true");
  // Each signal behind it leads to its event in the timeline of its task.
  expect(
    within(record).getByRole("link", { name: "t-k3m9qa" }).getAttribute("href"),
  ).toBe(`/${FACTORY.id}/tasks/t-k3m9qa/events/e-000041`);
  expect(record.textContent).toContain(
    "release-desk, typed at a terminal (cli)",
  );
  // The repository by its name, the diff in its folder, and the benchmark's commands in the
  // folder of the proposal's record, which goes by its path from the runtime's home.
  expect(record.textContent).toContain("Repositorystorefront");
  expect(record.textContent).toContain(
    "Read it in your terminal, in the repository's folder:",
  );
  expect(record.textContent).toContain(
    `yours to start, in the folder of the proposal's record (factories/${FACTORY.id}/improve/p-1a2b3c4d-1 under the runtime's home):`,
  );
  expect(record.textContent).toContain(
    "ofs bench core --factory worktree/factory --out bench-proposed-core.md",
  );
  // The pill of a row has its words alone.
  expect(card("Proposals").querySelector(".kit-pill .kit-mark")).toBeNull();
  fireEvent.click(firstRow());
  await pass();
  expect(addresses.current()).toBe(`/${FACTORY.id}/improvement`);
  expect(firstRow().getAttribute("aria-expanded")).toBe("false");
});

test("a proposal the address names is open, in the group it is in", async () => {
  await open("proposal-dismissed");
  expect(
    screen.getByRole("tab", { name: "Done" }).getAttribute("aria-selected"),
  ).toBe("true");
  // A patch goes by its name, and is read in the folder of the record.
  expect(card("Proposals").textContent).toContain("Patch fileproposal.patch");
  expect(card("Proposals").textContent).toContain(
    `Read it in your terminal, in the folder of the proposal's record (factories/${FACTORY.id}/improve/p-6a6b6c6d-1 under the runtime's home):`,
  );
  expect(card("Proposals").textContent).toContain("cat proposal.patch");
  // It is answered: there is nothing to answer it by.
  expect(card("Proposals").textContent).not.toContain("Your answer");
});

test("a pattern says what it is to the loop, and a candidate has the command that starts a proposal", async () => {
  await open("to-review");
  expect(card("Patterns").textContent).toContain("3 patterns");
  expect(card("Patterns").textContent).toContain("11 signals counted");
  expect(card("Patterns").textContent).toContain(
    "Left out: 3 signals used by a merged or dismissed proposal.",
  );
  expect(rowsOf("What repeats in this factory's log")).toEqual([
    {
      title: "permission denied, every kind together",
      line: "6 signals in 4 tasks · stage implement · worker implementer",
      state: "Candidate",
    },
    {
      title: "check failed: tests",
      line: "3 signals in 3 tasks · stage implement · worker implementer",
      state: "Proposal open",
    },
    {
      title: "permission denied: git push",
      line: "2 signals in 2 tasks · stage implement · worker implementer",
      state: "Under the threshold",
    },
  ]);
  fireEvent.click(screen.getByRole("button", { name: /^check failed: tests/ }));
  await pass();
  // The proposal made from it opens from here.
  fireEvent.click(screen.getByRole("button", { name: "p-1a2b3c4d-1" }));
  await pass();
  expect(card("Proposals").textContent).toContain("Your answer");
});

test("Run now gives the command of the first candidate nobody proposed on, and is off without one", async () => {
  await open("to-review");
  fireEvent.click(screen.getByRole("button", { name: "Run now" }));
  await pass();
  expect(screen.getByRole("dialog", { name: "Run now" }).textContent).toContain(
    "ofs improve --pattern p-5e6f7a8b --factory storefront",
  );
  cleanup();
  await open("empty");
  expect(
    screen
      .getByRole("button", { name: "Run now" })
      .getAttribute("aria-disabled"),
  ).toBe("true");
});

test("a proposal opened from its pattern is shown, whichever group was chosen", async () => {
  await open("to-review");
  fireEvent.click(screen.getByRole("tab", { name: "Done" }));
  await pass();
  fireEvent.click(screen.getByRole("button", { name: /^check failed: tests/ }));
  await pass();
  fireEvent.click(screen.getByRole("button", { name: "p-1a2b3c4d-1" }));
  await pass();
  expect(
    screen
      .getByRole("tab", { name: "To review" })
      .getAttribute("aria-selected"),
  ).toBe("true");
  expect(card("Proposals").textContent).toContain("Your answer");
});

test("a long list of proposals has its first ten, and the search that is not built yet", async () => {
  await open("many");
  expect(rowsOf("Proposals to review")).toHaveLength(10);
  expect(
    within(card("Proposals"))
      .getByRole("button", { name: /^Search/ })
      .getAttribute("aria-disabled"),
  ).toBe("true");
  fireEvent.click(
    screen.getByRole("button", { name: "Show all 12 to review" }),
  );
  await pass();
  expect(rowsOf("Proposals to review")).toHaveLength(12);
});

test("what is not built yet is drawn off", async () => {
  await open("to-review");
  expect(
    within(card("Proposals")).queryByRole("button", { name: /^Search/ }),
  ).toBeNull();
  for (const name of [/^Configure/, /^Show cost/, /^Open in editor/])
    expect(
      screen.getByRole("button", { name }).getAttribute("aria-disabled"),
    ).toBe("true");
  expect(card("Settings").textContent).toContain("minSignals3minTasks2");
});

test("only the first patterns are shown until all are asked for", async () => {
  await open("many");
  const list = "What repeats in this factory's log";
  expect(rowsOf(list)).toHaveLength(5);
  fireEvent.click(screen.getByRole("button", { name: "Show all 23 patterns" }));
  await pass();
  expect(rowsOf(list)).toHaveLength(23);
});

test("the words of a row", () => {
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
  expect(proposalRow(row)).toMatchObject({
    title: "p-1",
    line: "p-1",
    at: null,
  });
  const pattern = {
    id: "p-2",
    label: "",
    kind: "error",
    signals: 1,
    tasks: 1,
    candidate: true,
    openProposals: [],
    firstAt: "",
    lastAt: "",
  };
  expect(patternRow(pattern)).toMatchObject({
    title: "p-2",
    line: "1 signal in 1 task",
    at: null,
  });
  const excluded = { used: 1, beforeSince: 2, otherTasks: 3 };
  expect(leftOut({ excluded })).toBe(
    "Left out: 1 signal used by a merged or dismissed proposal, 2 signals outside the time window, 3 signals of other tasks.",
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

test("the address keeps what else it has, and names one record at most", () => {
  expect(addressWith("/f/improvement?x=1&pattern=p", "proposal", "p-1")).toBe(
    "/f/improvement?x=1&proposal=p-1",
  );
  expect(addressWith("/f/improvement?proposal=p-1", "proposal")).toBe(
    "/f/improvement",
  );
  expect(openedIn("/f/improvement?pattern=p-2")).toEqual({
    proposal: undefined,
    pattern: "p-2",
  });
});
