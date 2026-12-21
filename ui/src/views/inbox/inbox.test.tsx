import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { expect, test } from "vitest";
import type {
  AnsweredGateView,
  InboxGateView,
  InboxResponse,
  OverviewResponse,
} from "../../../../src/ui/server/api-types.ts";
import { ServicesProvider } from "../../data/services.tsx";
import { stamp } from "../../format.ts";
import { parseRoute } from "../../shell/routes.ts";
import { type FakeAnswer, fakeServices, json } from "../../testing/fakes.ts";
import { InboxView } from "./inbox-view.tsx";

const NOW = "2026-03-08T12:00:00.000Z";

function gate(over: Partial<InboxGateView> = {}): InboxGateView {
  return {
    factory: { id: "f-1", name: "storefront" },
    id: "g-1",
    taskId: "t-1",
    taskTitle: "Add a gift message field",
    stage: "implement",
    gate: "ship",
    question: "Ship this change?",
    presented: '{ "summary": "<script>alert(1)</script>" }',
    expectedOutputs: "approve or reject",
    answers: ["approve", "reject"],
    mode: "completion",
    openedAt: "2026-03-08T10:00:00.000Z",
    answerCommands: ["ofs answer g-1 approve", "ofs answer g-1 reject"],
    request: "Add a gift message field\n<img src=x onerror=alert(1)>",
    outputs: { visit: 1, outputs: { summary: "Added the field" } },
    commits: [
      {
        repository: "example-org/storefront",
        commit: "3a00931bcdd53c21f6341e50867cdf34dc6be78d",
        stage: "implement",
        visit: 1,
        at: "2026-03-08T09:00:00.000Z",
        paths: ["change.txt"],
        pathCount: 1,
      },
    ],
    evidence: {
      sheet: false,
      reason: "no evidence sheet: this task has no proof plan",
    },
    ...over,
  };
}

function answered(over: Partial<AnsweredGateView> = {}): AnsweredGateView {
  return {
    factory: { id: "f-1", name: "storefront" },
    id: "g-a1",
    taskId: "t-9",
    taskTitle: "Show the delivery estimate",
    stage: "review",
    gate: "ship",
    question: "Ship this change?\nmore lines",
    answers: ["approve", "reject"],
    expectedOutputs: "",
    openedAt: "2026-03-07T10:00:00.000Z",
    answeredAt: "2026-03-07T12:00:00.000Z",
    choice: "reject",
    text: "Use the warehouse zone.",
    by: "human",
    channel: "cli",
    interactive: false,
    ...over,
  };
}

/** An answer with no choice, no words and no time, typed at a terminal. */
function silent(): AnsweredGateView {
  const {
    choice: _choice,
    text: _text,
    answeredAt: _at,
    ...rest
  } = answered({ id: "g-a2", interactive: true });
  return rest;
}

/** The last page: no next offset. */
function last(over: Partial<InboxResponse>): InboxResponse {
  const { answeredNext: _next, ...rest } = inbox(over);
  return rest;
}

function inbox(over: Partial<InboxResponse> = {}): InboxResponse {
  return {
    now: NOW,
    open: [
      gate(),
      gate({
        id: "g-2",
        taskId: "t 2/x",
        question: "Publish this documentation change?",
        answerCommands: ["ofs answer g-2 publish"],
        answers: ["publish"],
        outputs: null,
        commits: [],
        request: "",
        presented: "",
        evidence: { sheet: true },
        note: {
          by: "human",
          text: "waiting for the owner to read it",
          at: "2026-03-08T10:30:00.000Z",
          stale: true,
          staleAfterSeconds: 1800,
        },
      }),
    ],
    answered: [answered(), silent()],
    answeredTotal: 3,
    answeredNext: 2,
    ...over,
  };
}

function overview(failed: OverviewResponse["failed"]): OverviewResponse {
  return {
    now: NOW,
    machine: { slotsUsed: 0, limit: 2, runtimeAlive: true },
    gates: [],
    failed,
    factories: [],
    problems: [],
    registered: 1,
    queued: 0,
  };
}

const FAILED = [
  {
    factory: { id: "f-1", name: "storefront" },
    id: "t-f1",
    title: "Rename the checkout button",
    failureReason: "stage implement gave up after 3 attempts",
    since: "2026-03-07T12:00:00.000Z",
  },
];

function show(
  first: FakeAnswer = json(inbox()),
  failed: FakeAnswer = json(overview(FAILED)),
) {
  const answers = new Map([
    ["/api/inbox?answered=20", first],
    ["/api/overview", failed],
  ]);
  const fake = fakeServices(answers);
  render(
    <ServicesProvider services={fake.services}>
      <InboxView route={parseRoute("#/inbox")} />
    </ServicesProvider>,
  );
  return { ...fake, answers };
}

test("every open gate, oldest first, with its question, answers, commands and who may answer", async () => {
  show();
  expect(screen.getByText("Loading the inbox…")).toBeTruthy();
  const open = await screen.findByRole("region", { name: /Open gates/ });
  const cards = within(open).getAllByRole("article");
  expect(cards.map((card) => card.getAttribute("aria-labelledby"))).toEqual([
    "gq-g-1",
    "gq-g-2",
  ]);
  const first = cards[0]!;
  expect(within(first).getByText("Ship this change?")).toBeTruthy();
  expect(within(first).getByText("ofs answer g-1 approve")).toBeTruthy();
  expect(within(first).getByText("ofs answer g-1 reject")).toBeTruthy();
  expect(
    within(first).getByRole("button", {
      name: "Copy: ofs answer g-1 approve (answers gate ship of task t-1)",
    }),
  ).toBeTruthy();
  expect(
    within(first).getByText(
      "Only a person answers a gate, in their own terminal. This page cannot answer.",
    ),
  ).toBeTruthy();
  expect(within(first).getByText("waiting 2h 00m")).toBeTruthy();
});

// A note going stale while the page stays open is the gate card's own behaviour, and is tested
// where the card is (`../shared/gate-card.test.tsx`).
test("a gate somebody is looking at carries their note, marked stale when it is", async () => {
  const [, second] = inbox().open;
  if (second === undefined) throw new Error("the fixture has only one gate");
  const noted = gate({
    note: {
      by: "delegate",
      delegate: "foreman-bot",
      text: "checks green, reading the diff",
      at: "2026-03-08T11:55:00.000Z",
      stale: false,
      staleAfterSeconds: 1800,
    },
  });
  show(json(inbox({ open: [noted, second] })));
  await screen.findByRole("region", { name: /Open gates/ });

  const notes = [...document.querySelectorAll('[data-slot="gate-note"]')];
  expect(notes.map((n) => n.textContent)).toEqual([
    "foreman-bot (delegate)is looking at this gate (5m ago)checks green, reading the diff",
    "humanis looking at this gate (1h 30m ago, stale)waiting for the owner to read it",
  ]);
  expect(notes.map((n) => n.getAttribute("data-stale"))).toEqual([
    null,
    "true",
  ]);
});

test("under each gate: the request, the accepted outputs, the commits, and why there is no sheet", async () => {
  show();
  const detail = await screen.findByRole("region", {
    name: "What gate ship of task t-1 is about",
  });
  // The stage is named in the gate card's meta line, and the detail is inside that card.
  const card = detail.closest("article");
  if (card === null) throw new Error("the detail is not inside the gate card");
  expect(card.querySelector('[data-slot="gate-stage"]')?.textContent).toBe(
    "stage implement",
  );
  expect(
    within(card).getByRole("heading", { level: 3, name: "Ship this change?" }),
  ).toBeTruthy();
  expect(
    within(detail).getByRole("group", { name: "Request of task t-1" }).tabIndex,
  ).toBe(0);
  expect(
    within(detail).getByRole("heading", {
      level: 4,
      name: "Accepted outputs of stage implement",
    }),
  ).toBeTruthy();
  expect(within(detail).getByText("Outputs of visit 1")).toBeTruthy();
  expect(within(detail).getByText(/"summary": "Added the field"/)).toBeTruthy();
  expect(within(detail).getByText("Commits (1)")).toBeTruthy();
  expect(within(detail).getByText("3a00931bcd")).toBeTruthy();
  expect(
    within(detail).getByText(
      `example-org/storefront · stage implement, visit 1 · 1 file · ${stamp("2026-03-08T09:00:00.000Z")}`,
    ),
  ).toBeTruthy();
  expect(within(detail).getByText("change.txt")).toBeTruthy();
  expect(
    within(detail).getByText("no evidence sheet: this task has no proof plan"),
  ).toBeTruthy();
  const other = screen.getByRole("region", {
    name: "What gate ship of task t 2/x is about",
  });
  expect(within(other).getByText("(empty request)")).toBeTruthy();
  expect(
    within(other).getByText(/The stage has no accepted outputs yet/),
  ).toBeTruthy();
  expect(
    within(other).getByText("The runtime recorded no commit for this task."),
  ).toBeTruthy();
});

test("the evidence sheet is a frame from its own address with an empty sandbox", async () => {
  show();
  const frame = await screen.findByTitle("Evidence sheet of task t 2/x");
  expect(frame.tagName).toBe("IFRAME");
  expect(frame.getAttribute("sandbox")).toBe("");
  expect(frame.getAttribute("src")).toBe("/api/task/t%202%2Fx/sheet");
  expect(frame.getAttribute("referrerpolicy")).toBe("no-referrer");
  expect(frame.getAttribute("loading")).toBe("lazy");
  expect(screen.getByText("ofs evidence t 2/x")).toBeTruthy();
  expect(document.querySelectorAll("iframe")).toHaveLength(1);
});

test("text from the log that holds markup is shown as text", async () => {
  show();
  await screen.findByText(/<img src=x onerror=alert\(1\)>/);
  expect(document.querySelector("img")).toBeNull();
  expect(document.querySelector("script")).toBeNull();
  expect(
    screen.getByText('{ "summary": "<script>alert(1)</script>" }'),
  ).toBeTruthy();
});

test("a commit lists twelve paths and counts the rest, and what the log did not list", async () => {
  const paths = Array.from({ length: 15 }, (_, n) => `src/file-${n}.ts`);
  show(
    json(
      inbox({
        open: [
          gate({
            commits: [
              {
                repository: "example-org/storefront",
                commit: "abcdef0123456789",
                paths,
                pathCount: 20,
              },
            ],
          }),
        ],
      }),
    ),
  );
  await screen.findByText("src/file-11.ts");
  expect(screen.queryByText("src/file-12.ts")).toBeNull();
  expect(screen.getByText("… 3 more")).toBeTruthy();
  expect(screen.getByText("5 more not listed in the log")).toBeTruthy();
  expect(screen.getByText("example-org/storefront · 20 files")).toBeTruthy();
});

test("a commit with a stage and no visit names the stage alone", async () => {
  show(
    json(
      inbox({
        open: [
          gate({
            commits: [
              {
                repository: "example-org/storefront",
                commit: "abcdef0123456789",
                stage: "review",
                paths: [],
                pathCount: 0,
              },
            ],
          }),
        ],
      }),
    ),
  );
  await screen.findByText("example-org/storefront · stage review · 0 files");
});

test("the failed tasks carry their retry command and that only a person runs it", async () => {
  show();
  const list = await screen.findByRole("list", { name: /Failed tasks/ });
  expect(within(list).getByText("ofs retry t-f1")).toBeTruthy();
  expect(within(list).getByText(/Only a person retries a task/)).toBeTruthy();
  expect(within(list).getByText("failed")).toBeTruthy();
  expect(within(list).getByText("1d 0h ago")).toBeTruthy();
});

test("no failed task says so", async () => {
  show(json(inbox()), json(overview([])));
  await screen.findByText("No task has failed.");
});

test("failed tasks that cannot be read say why", async () => {
  show(json(inbox()), json({ error: "store locked" }, 500));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("The failed tasks could not be loaded");
});

test("answered gates: the answer, the words, and never a script called a person", async () => {
  show();
  const list = await screen.findByRole("list", { name: /Answered gates/ });
  const rows = within(list).getAllByRole("listitem");
  expect(rows).toHaveLength(2);
  expect(within(rows[0]!).getByText("reject")).toBeTruthy();
  expect(within(rows[0]!).getByText("Use the warehouse zone.")).toBeTruthy();
  expect(within(rows[0]!).getByText("not a person")).toBeTruthy();
  expect(within(rows[0]!).getByText("Ship this change?")).toBeTruthy();
  expect(within(rows[0]!).getByText("1d 0h ago")).toBeTruthy();
  expect(within(rows[1]!).getByText("person")).toBeTruthy();
  expect(within(rows[1]!).getByText("(no words)")).toBeTruthy();
  expect(
    within(rows[1]!).getByText("when it was answered is not recorded"),
  ).toBeTruthy();
  expect(screen.getByText("Showing 2 of 3 answered gates.")).toBeTruthy();
});

test("“Show more answered gates” loads the next page; at the end the button goes", async () => {
  const { answers } = show();
  answers.set(
    "/api/inbox?answered=20&offset=2",
    json(last({ answered: [answered({ id: "g-a3", text: "third" })] })),
  );
  const more = await screen.findByRole("button", {
    name: "Show more answered gates",
  });
  fireEvent.click(more);
  await screen.findByText("third");
  expect(screen.getByText("Showing 3 of 3 answered gates.")).toBeTruthy();
  expect(
    screen.queryByRole("button", { name: "Show more answered gates" }),
  ).toBeNull();
});

test("a page of answered gates that cannot be loaded says so, and a press asks again", async () => {
  const shown = show();
  fireEvent.click(
    await screen.findByRole("button", { name: "Show more answered gates" }),
  );
  const { answers } = shown;
  await screen.findByText(/Could not load more: no route/);
  answers.set(
    "/api/inbox?answered=20&offset=2",
    json(last({ answered: [answered({ id: "g-a3", text: "third" })] })),
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Show more answered gates" }),
  );
  await screen.findByText("third");
});

test("a reload keeps an open disclosure and every page that was opened", async () => {
  const { answers, source, fetcher } = show();
  answers.set(
    "/api/inbox?answered=20&offset=2",
    json(last({ answered: [answered({ id: "g-a3", text: "third" })] })),
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Show more answered gates" }),
  );
  await screen.findByText("third");
  const summary = screen.getByText("Outputs of visit 1");
  const details = summary.closest("details");
  if (details === null) throw new Error("no disclosure");
  details.open = true;
  const asked = fetcher.asked.length;
  source.connection().onFactories();
  // The first page and the failed tasks are asked again; a further page was asked for once.
  await waitFor(() => expect(fetcher.asked.length).toBe(asked + 2));
  expect(details.open).toBe(true);
  expect(screen.getByText("third")).toBeTruthy();
  expect(
    fetcher.asked.filter((path) => path.endsWith("&offset=2")),
  ).toHaveLength(1);
});

test("the failed tasks are read again on a task's events, not on a gate's", async () => {
  const { source, fetcher } = show();
  await screen.findByText("ofs retry t-f1");
  const asked = () =>
    fetcher.asked.filter((path) => path === "/api/overview").length;
  const event = (type: string, seq: number) =>
    source
      .connection()
      .onAppend(JSON.stringify({ factoryId: "f-1", seq, taskId: "t-1", type }));
  event("gate.opened", 1);
  await waitFor(() =>
    expect(
      fetcher.asked.filter((path) => path === "/api/inbox?answered=20"),
    ).toHaveLength(2),
  );
  expect(asked()).toBe(1);
  event("task.failed", 2);
  await waitFor(() => expect(asked()).toBe(2));
});

test("nothing open says so, and a home where no gate ever opened says how to begin", async () => {
  show(json(inbox({ open: [] })));
  await screen.findByText("No gate is waiting for you.");
});

test("a home where no gate ever opened and nothing failed says how to begin", async () => {
  show(
    json(last({ open: [], answered: [], answeredTotal: 0 })),
    json(overview([])),
  );
  await screen.findByRole("heading", {
    level: 2,
    name: "No gate has ever opened on this machine",
  });
  expect(screen.getByRole("heading", { level: 1, name: "Inbox" })).toBeTruthy();
  expect(screen.getByText('ofs run "<what you want done>"')).toBeTruthy();
});

test("no answered gate yet says so, beside a failed task", async () => {
  show(json(last({ open: [], answered: [], answeredTotal: 0 })));
  await screen.findByText("No gate of any factory has been answered yet.");
  expect(screen.getByText("ofs retry t-f1")).toBeTruthy();
});

test("an inbox that cannot be loaded says why", async () => {
  show(json({ error: "gone" }, 500));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("The inbox could not be loaded");
});
