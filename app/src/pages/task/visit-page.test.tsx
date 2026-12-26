// @module-tag ordinary
/**
 * The page of a visit over the made-up server: its parts and their order, that every row is closed
 * at first, the conversation, and what each kind of stage has of its own. How it looks, and how the
 * conversation scrolls: `test/browser/next/task-stage-page.test.ts`.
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
import { z } from "zod";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { KIND_STATES } from "./seed-visit-kinds.ts";
import { DEPTH } from "./seed-visit-depth.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/**
 * Opens a made-up state; `first` holds answers that take the place of the state's own, null for
 * what the server does not have.
 */
async function open(
  state: string,
  first: readonly [string, object | null][] = [],
) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { services } = server;
  const mine = new Map<string, object | null>(first);
  const ask = (path: string) =>
    mine.has(path)
      ? Promise.resolve(
          new Response(JSON.stringify(mine.get(path)), {
            status: mine.get(path) === null ? 404 : 200,
          }),
        )
      : services.ask(path);
  render(<Shell services={{ ...services, ask }} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await act(() => import("./visit.tsx"));
  await pass();
  await pass();
  return services.addresses;
}

const main = () => screen.getByRole("main");

/** The parts under the name, each by what it is called, in the order they stand. */
const parts = () =>
  [...main().querySelectorAll<HTMLElement>(".ofs-visit-main > section")].map(
    (part) =>
      part.getAttribute("aria-label") ??
      document.getElementById(part.getAttribute("aria-labelledby") ?? "")
        ?.textContent,
  );

const part = (name: string) => screen.getByRole("region", { name });

/** What the closed rows of a card say, each as one text. */
const rowsOf = (name: string) =>
  [...part(name).querySelectorAll(".ofs-line-fold-line")].map(
    (row) => row.textContent,
  );

const opened = () => main().querySelectorAll("[aria-expanded=true]");

const facts = () =>
  within(main().querySelector<HTMLElement>(".ofs-record-page-side") ?? main())
    .getAllByRole("term")
    .map((one) => [one.textContent, one.nextElementSibling?.textContent]);

const press = async (name: string | RegExp, within_ = main()) => {
  const button = within(within_).getByRole("button", { name });
  button.focus();
  fireEvent.click(button);
  await pass();
  await pass();
  return button;
};

const COURSE = "/api/task/t-depth1/course";

test("finished work with a change: the name and state, what it came to, and its parts in their order, all closed", async () => {
  await open("visit", [
    [
      COURSE,
      {
        visits: [
          {
            n: 6,
            seq: 600,
            stage: "review",
            visit: 1,
            startedAt: DEPTH.endedAt,
            review: {
              round: 1,
              verdict: "approved",
              criteria: [],
              findings: [],
              tierReasons: [],
            },
          },
        ],
      },
    ],
  ]);
  expect(main().querySelector(".ofs-visit-name")?.textContent).toBe(
    "ImplementCompleted in 21m 5s",
  );
  expect(parts()).toEqual([
    "Summary",
    "Conversation",
    "Files",
    "Checks",
    "Reviewed at",
    "More of this visit",
  ]);
  expect(opened()).toHaveLength(0);
  expect(part("Summary").textContent).toBe(
    "Implement: toggle, flag and settings copyFiles3 +114 lines put in −4 lines taken awayopusLifecycle worker$0.61",
  );
  expect(part("Files").textContent).toMatch(
    /^Files3.*flags\.ts.*\+2 .*−1 .*Notifications\.test\.tsx.*\+64 .*Notifications\.tsx.*\+48 .*−3 /,
  );
  expect(part("Checks").textContent).toMatch(/^Checks2 passed/);
  expect(rowsOf("Checks")).toEqual([
    "Passed: npm testPassed on attempt 2 · 1m 25s",
    "Passed: npx eslint .6s",
  ]);
  const review = within(part("Reviewed at")).getByRole("link");
  expect(review.textContent).toMatch(/^Reviewed at Review by .*Approved$/);
  expect(review.getAttribute("href")).toMatch(/\?stage=6$/);
  expect(rowsOf("More of this visit")).toEqual([
    "Permissions131 denied",
    "Commits2+114 lines put in −4 lines taken away",
    "Activity27 events",
  ]);
  expect(facts()).toEqual([
    ["Turns", "3"],
    ["Tokens", "412k in, 38k out"],
    ["Visit", "1 of 4"],
    ["Attempt", expect.stringMatching(/^1 of \d$/)],
    ["Started", expect.any(String)],
    ["Ended", expect.any(String)],
  ]);
  expect(screen.getByRole("navigation", { name: "Stages" })).toBeDefined();
});

test("each row opens to the rest of it: a file to its change, a check to the output of each attempt, a request, a commit", async () => {
  await open("visit");
  await press(/flags\.ts/, part("Files"));
  expect(part("Files").textContent).toContain("newest(indexes.get(name)");
  await press(/npm test/, part("Checks"));
  expect(part("Checks").textContent).toMatch(
    /attempt 1failed · exit 141s1 failing.*attempt 2passed44s38 passing/,
  );
  await press(/npx eslint/, part("Checks"));
  expect(part("Checks").textContent).toContain("It wrote nothing.");
  await press("Permissions");
  expect(part("More of this visit").textContent).toMatch(
    /Denied.*npm install @example\/push-notifications.*no new packages without a person/,
  );
  await press("12 allowed requests");
  expect(part("More of this visit").textContent).toContain(
    "11 more are listed in the activity, under Tool calls.",
  );
  await press("Commits");
  expect(part("More of this visit").textContent).toMatch(
    /5d0b8f1Settings: a toggle for push notifications behind its flag\+50 .*−4 /,
  );
});

test("what a visit has nothing of has no row", async () => {
  await open("visit", [
    [
      "/api/task/t-depth1/visit/4",
      {
        ...DEPTH,
        baseCommit: undefined,
        headCommit: undefined,
        checks: [],
        commits: [],
        permissions: [],
        allowed: 0,
        denied: 0,
        turns: [],
        reviewedBy: undefined,
      },
    ],
  ]);
  // Its results are what it was accepted with: how many files it said it changed.
  expect(parts()).toEqual(["Summary", "Results", "More of this visit"]);
  expect(rowsOf("More of this visit")).toEqual(["Activity27 events"]);
});

test("the row of the conversation opens it under itself and closes it, keeps the focus, and the address says which", async () => {
  const addresses = await open("visit-long");
  const row = await press(/^Conversation/);
  expect(row.getAttribute("aria-expanded")).toBe("true");
  expect(document.activeElement).toBe(row);
  expect(addresses.current()).toMatch(/\?stage=4&conversation=open$/);
  const talk = part("Conversation").querySelector("ol")?.textContent ?? "";
  // In the order it went: what was sent, what was done, what was said, turn by turn.
  const order = [
    "Implement the spec in docs/specs/push-opt-in.md.",
    "Read src/settings/Notifications.tsx",
    "Added the toggle behind the flag.",
    "Not allowed: npm install @example/push-notifications",
    "Kept the flag off by default.",
    "Fixed the lint errors and added tests.",
  ].map((words) => talk.indexOf(words));
  expect(order).not.toContain(-1);
  expect(order).toEqual(order.toSorted((a, b) => a - b));
  // The runtime's log is another thing, with a row of its own.
  expect(talk).not.toContain("Committed");
  await press(/^Conversation/);
  expect(row.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(row);
  expect(addresses.current()).toMatch(/\?stage=4$/);
  expect(part("Conversation").querySelector("ol")).toBeNull();
});

test("an address with the conversation open opens it, and another visit begins with its rows closed", async () => {
  const addresses = await open("visit-talk");
  expect(
    screen
      .getByRole("button", { name: /^Conversation/ })
      .getAttribute("aria-expanded"),
  ).toBe("true");
  await press("Commits");
  act(() => addresses.go(addresses.current().replace(/\?.*$/, "?stage=6")));
  await pass();
  await pass();
  expect(opened()).toHaveLength(0);
});

test("a stage that is at work says what is running now, and how much there is so far", async () => {
  await open("visit-running");
  expect(part("Summary").textContent).toMatch(
    /^Agent working Running tests.*Files3 \+114 .*−4 /,
  );
  expect(part("Conversation").textContent).toBe("Conversation3 turns so far");
  expect(rowsOf("Checks").at(-1)).toBe("Failed: npx eslint .Failed · 6s");
  expect(rowsOf("More of this visit")).toEqual([
    "Permissions106All allowed",
    expect.stringMatching(/^Commits2/),
    "Activity115 events so far",
  ]);
  expect(facts().map(([label]) => label)).toEqual([
    "Turns",
    "Visit",
    "Attempt",
    "Started",
  ]);
  await press(/^Conversation/);
  expect(
    part("Conversation").querySelector("li:last-child")?.textContent,
  ).toMatch(/^Running npm test/);
});

test.each([
  ["kind-results", ["Conversation", "Results"], "A small change: one screen."],
  ["kind-documents", ["Conversation", "Documents"], "Wrote the plan."],
  ["kind-change", ["Conversation", "Files"], "Added the toggle"],
  [
    "kind-review",
    ["Conversation", "Criteria", "Reviewer"],
    "Changes requested",
  ],
  ["kind-delivery", ["Delivery"], "Opened PR #132"],
  ["kind-command", ["Command"], "npm test -- smoke failed · exit 1 · 38s"],
  ["kind-answer", ["Shown with the question"], "The toggle works"],
  [
    "kind-asked",
    ["Conversation", "Documents", "Question"],
    "Wrote down what was found.",
  ],
])(
  "%s: whatever the stage is called, the same frame and what its kind has",
  async (state, own, says) => {
    await open(state);
    expect(parts()).toEqual(["Summary", ...own, "More of this visit"]);
    expect(part("Summary").textContent.startsWith(says)).toBe(true);
    expect(opened()).toHaveLength(0);
  },
);

test("the results of a stage: a short one is said on its row, a long one opens", async () => {
  await open("kind-results");
  expect(part("Results").textContent).toBe(
    "ResultsSizesmallScreensSettings, NotificationsReasoning",
  );
  await press("Reasoning");
  expect(part("Results").textContent).toContain("The flag is new.");
});

test("a document of a stage opens to its text", async () => {
  await open("kind-documents");
  await press("nightly-plan.md");
  expect(part("Documents").textContent).toContain("A toggle, off at first.");
});

test("a review: what it found, its criteria, why it was that reviewer and who else it could be", async () => {
  await open("kind-review");
  expect(part("Summary").textContent).toMatch(
    /Criteria2 of 2 metFindings1.*The flag is on where nobody set it\..*flags\.ts:12/,
  );
  expect(part("Criteria").textContent).toMatch(/^Criteria2 of 2 met/);
  await press(/C1$/);
  expect(part("Criteria").textContent).toContain(
    "jobs/index.ts builds the index at 02:00.",
  );
  await press("Why it was chosen");
  expect(part("Reviewer").textContent).toContain(
    "It was its turn: its last review is the longest ago",
  );
  // The one that did it is no other candidate.
  await press("Other candidates");
  expect(part("Reviewer").textContent).toMatch(
    /Other candidates1.*sonnetAnother model than the author's$/,
  );
});

test("a delivery: its branch, the checks of the forge and the description", async () => {
  await open("kind-delivery");
  expect(rowsOf("Delivery")).toEqual([
    "Branchofs/t-kinds1 → main",
    expect.stringMatching(/^CI checks/),
    "Description",
  ]);
  await press("CI checks");
  expect(part("Delivery").textContent).toContain("lint");
  await press("Description");
  expect(part("Delivery").textContent).toContain("The index is built at night");
});

test("a command: how it ended, and what it wrote", async () => {
  await open("kind-command");
  expect(part("Command").textContent).toBe(
    "Failed: npm test -- smokeexit 1 · 38sOutput",
  );
  await press("Output");
  expect(part("Command").textContent).toContain("1 page did not answer");
});

test("a person's answer: who gave it, what they were shown, how long it waited and what there was to choose", async () => {
  await open("kind-answer");
  expect(main().querySelector(".ofs-visit-name")?.textContent).toBe(
    "Your callShip by sam · waited 4m",
  );
  expect(part("Summary").textContent).toBe(
    "The toggle works, and the flag is off. Ship it?AnswerShipNoteAfter the weekend.sam",
  );
  expect(part("Shown with the question").textContent).toMatch(
    /Files2ReviewChanges requested · 1 findingRisklownightly-plan\.md/,
  );
  expect(facts().slice(0, 2)).toEqual([
    ["Waited", "4m"],
    ["Choices", "Ship, Rework"],
  ]);
});

test("an agent that asked on its way keeps the page of its work, with the question and the answer beside it", async () => {
  await open("kind-asked");
  expect(main().querySelector(".ofs-visit-name")?.textContent).toBe(
    "Field notesCompleted in 6m",
  );
  // The summary is the agent's: its words, and who it was.
  expect(part("Summary").textContent).toMatch(
    /^Wrote down what was found\..*Lifecycle worker.*\$0\.12$/,
  );
  // What it wrote after it was answered.
  await press("findings.md");
  expect(part("Documents").textContent).toContain("One in five opted in.");
  expect(part("Question").textContent).toMatch(
    /What was askedAnswerGo on by sam · waited 2mNoteThe last one\./,
  );
  await press("What was asked");
  expect(part("Question").textContent).toContain("Which month is meant?");
  const labels = facts().map(([label]) => label);
  expect(labels).toContain("Turns");
  expect(labels).not.toContain("Waited");
});

const KINDS_TASK = "/api/task/t-kinds1";
/** What the made-up server answers in a state, for a test that changes a part of it. */
const answerOf = (state: string, path: string) =>
  KIND_STATES.find(([id]) => id === state)?.[1].answers?.get(path);

const Whole = z.looseObject({
  task: z.looseObject({ stageVisits: z.array(z.looseObject({})) }),
});
const Course = z.looseObject({
  visits: z.array(z.looseObject({ n: z.number() })),
});

test.each([
  ["running", "Running"],
  ["failed", "Failed"],
] as const)(
  "a stage for a person's answer that is %s says so in its name, and not the answer",
  async (status, says) => {
    const whole = Whole.parse(answerOf("kind-answer", KINDS_TASK));
    const { finishedAt: _, ...task } = whole.task;
    const visits = task.stageVisits.slice(0, 6).map((visit, at) => {
      const { endedAt, ...rest } = visit;
      return at === 5 ? rest : { ...rest, endedAt };
    });
    const now = {
      ...task,
      status,
      stage: "your-call",
      position: { scopes: [], phase: "stage", stage: "your-call" },
      stageVisits: visits,
    };
    await open("kind-answer", [[KINDS_TASK, { ...whole, task: now }]]);
    const name = main().querySelector(".ofs-visit-name")?.textContent;
    expect(name).toContain(says);
    expect(name).not.toContain("Ship by");
    // The answer is in the summary.
    expect(part("Summary").textContent).toContain("AnswerShip");
  },
);

test("a delivery that met a conflict names the files git could not merge", async () => {
  await open("kind-conflict");
  expect(part("Summary").textContent).toContain("Update from main · conflict");
  expect(rowsOf("Delivery")).toEqual([
    "Branchofs/t-kinds1 → main",
    "Conflict with main3 files",
  ]);
  expect(opened()).toHaveLength(0);
  await press("Conflict with main");
  const files = [...part("Delivery").querySelectorAll("li")];
  expect(files.map((one) => one.textContent)).toEqual([
    "src/search/index.ts",
    "src/search/swap.ts",
    "and 1 more",
  ]);
});

test("a delivery before the last one says where the checks and the description are", async () => {
  const path = `${KINDS_TASK}/course`;
  const { visits } = Course.parse(answerOf("kind-delivery", path));
  const last = visits.map((one) =>
    one.n === 8 ? { ...visits[6], n: 8, stage: "field-notes" } : one,
  );
  await open("kind-delivery", [[path, { visits: last }]]);
  const way = within(part("Delivery")).getByRole("link", {
    name: /CI checks and description/,
  });
  expect(way.getAttribute("href")).toMatch(/\?stage=8$/);
  expect(rowsOf("Delivery")).toEqual(["Branchofs/t-kinds1 → main"]);
});

test("a prompt that the log does not have is said to be missing from the conversation", async () => {
  await open("kind-results", [
    [`${KINDS_TASK}/text/e-kinds-size?path=payload.prompt`, null],
  ]);
  await press(/^Conversation/);
  const said = part("Conversation").textContent;
  expect(said).toContain(
    "What the agent was sent is not in the log for this turn.",
  );
  expect(said).toContain("One screen and one flag");
});

test("a server without the visit in depth still has the row of the activity", async () => {
  await open("visit-old-server");
  expect(parts()).toEqual([
    "Summary",
    "What the visit did",
    "More of this visit",
  ]);
  expect(opened()).toHaveLength(0);
  await press("Activity");
  expect(opened()).toHaveLength(1);
});

test("a stage that waits has no page of its own: its activity is there, open", async () => {
  const addresses = await open("landing");
  act(() => addresses.go(`${addresses.current()}?stage=6`));
  await pass();
  await pass();
  expect(parts()).toEqual(["Activity"]);
});
