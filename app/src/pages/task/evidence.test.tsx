/**
 * What the Evidence view of a task says of its proofs, its decisions and the comparison of its log
 * with its tables, in the frame over its made-up server; its look: `test/browser/next/task-evidence.test.ts`.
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
import type { ProofRunData, VerifyData } from "./evidence-reads.ts";
import {
  fileFacts,
  fileKind,
  integrityWords,
  runWords,
  tookText,
} from "./evidence-words.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The page in a state; `answer` may take the place of what its server answers. */
async function open(
  state: string,
  answer: (path: string, reply: Response) => Promise<Response> = async (
    _path,
    reply,
  ) => reply,
) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const asked: string[] = [];
  const ask = async (path: string) => {
    asked.push(path);
    return answer(path, await server.services.ask(path));
  };
  render(<Shell services={{ ...server.services, ask }} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass();
  return asked;
}

const main = () => screen.getByRole("main").textContent;

test.each([
  [
    "evidence-proofs",
    "Proofs2 test proofs · 1 screenshot · 3 of 3 criteria proven",
  ],
  [
    "evidence-proofs",
    "Red → greeneach test failed before the change and passes after it",
  ],
  [
    "evidence-proofs",
    "Given a night with new notes, when the job has ended, then a search finds each of them.test · npm test -- test/index/nightly.test.ts",
  ],
  ["evidence-proofs", "Failsat base 7f3e21a · 38 ms"],
  ["evidence-proofs", "Passesat 91bd0c4 · 41 ms"],
  [
    "evidence-proofs",
    "Test file changed after the proof · flagged, not failed",
  ],
  [
    "evidence-proofs",
    "test/index/fallback.test.ts was modified after the base commit 7f3e21a.",
  ],
  ["evidence-proofs", "Passesviewport 1440x900 at 91bd0c4 · 2s"],
  [
    "evidence-proofs",
    "Screenshotsearch-1440x900.png1440×900 · 47 KB · image/png",
  ],
  ["evidence-proofs", "Open the evidence sheet"],
  [
    "evidence-proofs",
    "Log verifiedMatches412 events · the state rebuilt from the log matches what the runtime reads · checked 2m ago",
  ],
  ["evidence-proofs", "Last check: 0 differencesofs verify"],
  [
    "evidence-lacking",
    "1 test proof · 1 metric · 1 proof by a person · 1 command proof · 0 of 5 criteria proven",
  ],
  ["evidence-lacking", "Timed outat 91bd0c4"],
  [
    "evidence-lacking",
    "FailedThe test passes at the base too: it does not show the change.",
  ],
  ["evidence-lacking", "Not provenNothing reported the metric."],
  [
    "evidence-lacking",
    "Needs a personA person looks at the swap and says so at the gate.",
  ],
  [
    "evidence-lacking",
    "Not collected yetThe runtime has collected nothing for it under the plan.",
  ],
  [
    "evidence-lacking",
    "Not in the planThe plan proves nothing for “The old index is deleted after a week.”.",
  ],
  ["evidence-decisions", "Decisions3 recorded · 2 in force"],
  [
    "evidence-decisions",
    "D1Keep the old index until the new one is whole, then swap.",
  ],
  [
    "evidence-decisions",
    "Recorded atImplement, visit 1 · implement-worker / sonnet",
  ],
  ["evidence-decisions", "Replaced byD3"],
  ["evidence-decisions", "Named atgate plan, gate ship"],
  [
    "evidence-differs",
    "Log differsDiffers412 events · the state rebuilt from the log is not what the runtime reads",
  ],
  ["evidence-differs", "Last check: 2 differences"],
  ["evidence-differs", "statusthe log says completed, the table says running"],
  ["evidence-old-server", "This server does not compare"],
  ["evidence-differs", "visitsreview: the log has 2 visits, the table 1"],
  ["evidence", "Acceptance criteria2 of 3 met"],
  [
    "evidence-proposed",
    "3 proposed, not in force until gate criteria is answered",
  ],
  [
    "evidence-no-proposal",
    "No criteria could be proposed: the worker returned no list",
  ],
  ["evidence-long", "Acceptance criteria1 of 2 met"],
])("%s: the page says “%s”", async (state, words) => {
  await open(state);
  expect(main()).toContain(words);
});

test("the stage a decision was recorded at has its identifier behind its name", async () => {
  await open("evidence-decisions");
  const [where] = screen.getAllByText(/^Implement, visit 1/);
  expect(where?.getAttribute("title")).toBe(
    "implement, visit 1 · implement-worker / sonnet",
  );
});

test("Red → green is said only where every test failed at the base and passes at the head", async () => {
  await open("evidence-lacking");
  // Its test passes at the base too.
  expect(main()).not.toContain("Red → green");
  cleanup();
  await open("evidence-decisions");
  expect(main()).not.toContain("Red → green");
});

test("a task under no proof plan says nothing of proofs, and one with no decision none of decisions", async () => {
  await open("evidence-decisions");
  expect(main()).not.toContain("Proofs");
  expect(main()).not.toContain("evidence sheet");
  cleanup();
  await open("evidence-proofs");
  expect(main()).not.toContain("Decisions");
  // Unopened, no output is read or shown.
  expect(main()).not.toContain("AssertionError");
});

test("Output opens what each run wrote, in place, as text", async () => {
  await open("evidence-proofs");
  const output = screen.getByRole("button", {
    name: /^Output of the proof of: Given the job fails half way/,
  });
  expect(output.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(output);
  await pass();
  expect(output.getAttribute("aria-expanded")).toBe("true");
  const shown = document.getElementById(
    output.getAttribute("aria-controls") ?? "",
  );
  if (shown === null) throw new Error("nothing is opened");
  expect(shown.textContent).toContain(
    "base · npm test -- test/index/fallback.test.ts",
  );
  // The markup a run wrote is its text: no element is made of it.
  expect(shown.textContent).toContain(
    "<script>document.title = 'ran'</script>",
  );
  expect(shown.querySelector("script")).toBeNull();
  expect(shown.querySelectorAll("pre")).toHaveLength(2);
  // The screenshot's run kept no output: its row has no way to one.
  expect(
    screen.queryByRole("button", {
      name: /^Output of the proof of: Given the two indexes/,
    }),
  ).toBeNull();
  fireEvent.click(output);
  expect(shown.querySelector("pre")).toBeNull();
});

test("Output and what the plan leaves out say a criterion's words without the marks of its Markdown", async () => {
  const text =
    "- Given `__init__` and `src/**` are [named](https://example.com), then it is **whole**";
  const words = "Given __init__ and src/** are named, then it is whole";
  await open("evidence-proofs", async (path, reply) => {
    if (!path.endsWith("/evidence")) return reply;
    const said = await reply.json();
    const [first, ...rest] = said.criteria;
    return Response.json({
      ...said,
      criteria: [{ ...first, text }, ...rest, { id: "AC9", text }],
      notProven: ["AC9: nobody can run it"],
    });
  });
  screen.getByRole("button", { name: `Output of the proof of: ${words}` });
  expect(main()).toContain(
    `The plan proves nothing for “${words}”: nobody can run it.`,
  );
});

test("the sheet opens in a tab that cannot reach back", async () => {
  await open("evidence-proofs");
  const sheet = screen.getByRole("link", { name: /Open the evidence sheet/ });
  expect(sheet.getAttribute("href")).toBe("/api/task/t-proof1/sheet");
  expect(sheet.getAttribute("target")).toBe("_blank");
  expect(sheet.getAttribute("rel")).toBe("noopener noreferrer");
});

const criteriaCard = () => {
  const found = document.querySelector<HTMLElement>(".ofs-acceptance");
  if (found === null) throw new Error("the tab has no card of criteria");
  return found;
};
const criteriaRows = () => [...criteriaCard().querySelectorAll("details")];
/** What is read of a row: its line, and the word at its end. */
const lineOf = (row: Element) =>
  row.querySelector("summary")?.textContent.replaceAll(/\s+/g, " ").trim();

test("seven criteria that are met are seven closed rows under “7 of 7 met”", async () => {
  await open("evidence-met");
  expect(criteriaCard().textContent).toMatch(/^Acceptance criteria7 of 7 met/);
  expect(criteriaRows().map((row) => row.open)).toEqual(
    Array.from({ length: 7 }, () => false),
  );
  // Its first line is read as Markdown, in the line.
  expect(criteriaCard().querySelector("summary code")?.textContent).toBe(
    "ofs index --check",
  );
});

test("what is not met and what is not proven come first, open, each with its word", async () => {
  await open("evidence-unmet");
  expect(criteriaCard().textContent).toMatch(/^Acceptance criteria5 of 7 met/);
  const rows = criteriaRows();
  expect(rows.map((row) => row.open)).toEqual([
    true,
    true,
    ...Array.from({ length: 5 }, () => false),
  ]);
  expect(rows.slice(0, 3).map(lineOf)).toEqual([
    expect.stringMatching(/^Given the job fails half way.*Not met$/),
    expect.stringMatching(/^Given 10,000 notes.*Not proven$/),
    expect.stringMatching(/^Given a night with new notes.*Met$/),
  ]);
  expect(rows[1]?.textContent).toContain(
    "Nothing measures it: no test has a long night.",
  );
});

test("an opened criterion has all its words, the sentence, and links that open each file at its line", async () => {
  const asked = await open("evidence-met");
  const [first] = criteriaRows();
  if (first === undefined) throw new Error("no row");
  fireEvent.click(first.querySelector("summary") ?? first);
  expect(first.open).toBe(true);
  expect(lineOf(first)).toContain(
    "Given a night with new notes, when the job has ended, then a search finds each of them.",
  );
  expect(first.querySelector(".ofs-agent-text")?.textContent).toBe(
    "A test adds two notes, waits for the job and finds both.",
  );
  const links = within(first).getAllByRole("link");
  expect(links.map((link) => [link.textContent, link.title])).toEqual([
    ["nightly.test.ts:41", "Open test/index/nightly.test.ts:41 in VS Code"],
    ["job.ts:19", "Open src/index/job.ts:19 in VS Code"],
  ]);
  const before = asked.length;
  for (const link of links) expect(fireEvent.click(link)).toBe(false);
  await pass();
  expect(asked.slice(before)).toEqual([
    "/api/task/t-crit10/editor/open?file=test%2Findex%2Fnightly.test.ts&line=41",
    "/api/task/t-crit10/editor/open?file=src%2Findex%2Fjob.ts&line=19",
  ]);
  // The file that is gone is its name, with why.
  expect(
    within(criteriaCard()).queryByRole("link", { name: /bench/ }),
  ).toBeNull();
  expect(within(criteriaCard()).getByText("index.bench.ts:12").tabIndex).toBe(
    0,
  );
});

test.each([
  ["[the notes](https://example.com/notes)", "the notes"],
  ["<https://example.com/notes>", "https://example.com/notes"],
])(
  "a criterion of one line with the link %s has it in the opened row, which its line cannot hold",
  async (link, words) => {
    const text = `Given ${link}, when the job has ended, then a search finds each.`;
    await open("evidence-met", async (path, reply) => {
      if (!path.endsWith("/evidence")) return reply;
      const said = await reply.json();
      return Response.json({
        ...said,
        criteria: [{ ...said.criteria[0], text }],
      });
    });
    const [row] = criteriaRows();
    if (row === undefined) throw new Error("no row");
    expect(row.querySelector("summary a")).toBeNull();
    fireEvent.click(row.querySelector("summary") ?? row);
    expect(
      within(row).getByRole("link", { name: words }).getAttribute("href"),
    ).toBe("https://example.com/notes");
  },
);

test("a task of before keeps its one row: the whole text and the proof as they were written, without links", async () => {
  await open("evidence-one");
  expect(criteriaCard().textContent).toMatch(/^Acceptance criteria1 of 1 met/);
  const [row, ...more] = criteriaRows();
  expect(more).toEqual([]);
  expect(lineOf(row ?? criteriaCard())).toBe(
    "Given a night with new notes, when the job has ended, then a search finds each of them. Met",
  );
  expect(row?.querySelectorAll("li")).toHaveLength(3);
  expect(row?.textContent).toContain(
    "Proof(1) Two notes are found: test/index/nightly.test.ts:41. (2) After a stop half way: :66. (3) While it swaps: :88.",
  );
  expect(within(criteriaCard()).queryAllByRole("link")).toEqual([]);
});

test("before a review nothing opens: each criterion stands there whole", async () => {
  await open("evidence-not-reviewed");
  expect(criteriaCard().textContent).toMatch(
    /^Acceptance criteriaNot reviewed yet/,
  );
  expect(criteriaRows()).toEqual([]);
  expect(criteriaCard().querySelectorAll("li")).toHaveLength(3);
});

test.each([
  "evidence",
  "evidence-met",
  "evidence-unmet",
  "evidence-one",
  "evidence-not-reviewed",
  "evidence-proposed",
  "evidence-proofs",
  "evidence-lacking",
])(
  "%s: no id of a criterion stands on the tab, and each is the title of its row",
  async (state) => {
    await open(state);
    const tab = screen.getByRole("tabpanel", { name: "Evidence" });
    expect(tab.textContent).not.toMatch(/AC\d|says the review/);
    expect(
      criteriaCard().querySelector("ul > li")?.getAttribute("title"),
    ).toMatch(/^AC\d$/);
  },
);

test("Verify again asks the server once more, and the card stays as it is meanwhile", async () => {
  await open("evidence-differs");
  const card = screen.getByRole("group", { name: "Integrity" });
  const again = within(card).getByRole("button", { name: /Verify again/ });
  expect(card.textContent).toContain("Log differs");
  fireEvent.click(again);
  expect(card.textContent).toContain("Log differs");
  await pass();
  expect(card.textContent).toContain("Last check: 2 differences");
  expect(again.getAttribute("aria-busy")).toBeNull();
});

const RUN: ProofRunData = {
  label: "head",
  command: "npm test",
  commit: "91bd0c4e2a7f",
  exitCode: 0,
  timedOut: false,
  durationMs: 41,
  output: { event: "", path: "" },
};

test("the words of a run, a file and the comparison", () => {
  expect(runWords(RUN)).toEqual({
    tone: "ok",
    word: "Passes",
    at: "at",
    commit: "91bd0c4",
    took: "41 ms",
  });
  expect(runWords({ ...RUN, label: "base", exitCode: 1 })).toMatchObject({
    tone: "fail",
    word: "Fails",
    at: "at base",
  });
  expect(
    runWords({ ...RUN, label: "setup head", exitCode: null }),
  ).toMatchObject({ word: "Fails", at: "setup head at" });
  expect(runWords({ ...RUN, timedOut: true }).word).toBe("Timed out");
  expect([tookText(999), tookText(1000), tookText(62_000)]).toEqual([
    "999 ms",
    "1s",
    "1m 2s",
  ]);
  expect(["image/png", "video/webm", "text/plain"].map(fileKind)).toEqual([
    "Screenshot",
    "Video",
    "File",
  ]);
  expect(
    fileFacts({ path: "a", mediaType: "video/webm", size: 3_400_000 }),
  ).toBe("3.2 MB · video/webm");
  expect(fileFacts({ path: "a", mediaType: "text/plain", size: 12 })).toBe(
    "12 B · text/plain",
  );
  const now = "2026-01-01T00:10:00Z";
  const verify: VerifyData = {
    checkedAt: "2026-01-01T00:09:40Z",
    events: 1,
    consistent: true,
    differences: [],
  };
  expect(integrityWords(verify, now).text).toBe(
    "1 event · the state rebuilt from the log matches what the runtime reads · checked just now",
  );
  // A check later than the page's own time is of just now, and never of the future.
  expect(
    integrityWords({ ...verify, checkedAt: "2026-01-01T00:11:00Z" }, now).text,
  ).toContain("checked just now");
  expect(integrityWords(undefined, now).title).toBe("Comparing the log");
  expect(integrityWords("failed", now)).toMatchObject({
    title: "The comparison could not be read",
    pill: undefined,
  });
  expect(integrityWords(null, now)).toMatchObject({
    title: "This server does not compare",
    count: "none",
  });
});
