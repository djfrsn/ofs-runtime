import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import type { EventView } from "../../../../src/ui/server/api-types.ts";
import { ServicesProvider } from "../../data/services.tsx";
import { parseRoute } from "../../shell/routes.ts";
import { TitleProvider } from "../../shell/title.tsx";
import { type FakeAnswer, fakeServices, json } from "../../testing/fakes.ts";
import { TaskView } from "./task-view.tsx";
import { ev, eventsPage, REPLY_REF, response, TASK } from "./test-data.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

const TASK_PATH = `/api/task/${TASK}`;

function eventsPath(after: number): string {
  return `/api/task/${TASK}/events?after=${after}&limit=1000`;
}

function log(): EventView[] {
  return [
    ev("task.created", { request: "Add a <b>gift</b> message" }, {}, ["stage"]),
    ev("step.committed", { step: "edge", status: "running" }),
    ev(
      "stage.started",
      { visit: 1, kind: "leaf", mode: "child" },
      { id: "e-plan1" },
    ),
    ev("turn.completed", {
      kind: "stage",
      attempt: 1,
      usage: {},
      reply: REPLY_REF,
    }),
    ev("output.accepted", { attempt: 1, outputs: { plan: "Change it" } }),
    ev("gate.opened", {
      gateId: "g-jvhbwf",
      gate: "ship",
      answers: ["approve", "reject"],
    }),
  ];
}

function setup(
  hash: string,
  answers: ReadonlyArray<readonly [string, FakeAnswer]>,
) {
  const table = new Map(answers);
  const fakes = fakeServices(table);
  const view = render(
    <ServicesProvider services={fakes.services}>
      <TaskView route={parseRoute(hash)} />
    </ServicesProvider>,
  );
  return { ...fakes, table, view };
}

function standard(events = log()) {
  return [
    [TASK_PATH, json(response())],
    [eventsPath(0), json(eventsPage(events, 0))],
    [
      eventsPath(events.at(-1)?.seq ?? 0),
      json(eventsPage([], events.at(-1)?.seq ?? 0)),
    ],
  ] as const;
}

test("the header says what the task is, what it waits on, and what its numbers mean", async () => {
  setup(`#/task/${TASK}`, standard());
  expect(screen.getByText("Loading the task…")).toBeTruthy();
  await screen.findByRole("heading", { level: 1, name: TASK });
  // The title is drawn before the task's record has loaded: wait for the header itself.
  const head = await screen.findByRole("region", { name: TASK });
  expect(within(head).getByText("at a gate")).toBeTruthy();
  expect(
    within(head).getByText("waits for a person to answer a gate"),
  ).toBeTruthy();
  expect(head.textContent).toContain(
    "wall time from the task’s creation to its terminal event, waiting included",
  );
  expect(head.textContent).toContain("$0.08 · 1 turn reported no cost");
  expect(head.textContent).toContain("8.2k in / 970 out");
  expect(head.textContent).toContain("base 65e7b5e78d → head 678e17a5fc");
  expect(head.textContent).toContain("root · wait · implement");
  expect(
    within(head).getByRole("link", { name: "storefront" }).getAttribute("href"),
  ).toBe("#/tasks?factory=storefront-1");
  const gate = screen.getByRole("article", {
    name: "Ship this change to the storefront?",
  });
  expect(within(gate).getByText("ofs answer g-jvhbwf approve")).toBeTruthy();
  const stages = screen.getByRole("region", { name: /Stages/ });
  expect(stages.textContent).toContain(
    "planner on claude-code / fixture-model",
  );
  expect(stages.textContent).toContain(
    "not reported · 1 turn reported no cost",
  );
  expect(
    within(stages).getByRole("link", { name: "plan" }).getAttribute("href"),
  ).toBe(`#/task/${TASK}/e-e-plan1`);
});

test("the ticket key is beside the id when the task carries one, and absent when it does not", async () => {
  const { view } = setup(`#/task/${TASK}`, standard());
  await screen.findByRole("heading", { level: 1, name: TASK });
  // A task without a key shows no ticket at all.
  expect(document.querySelector('[data-slot="task-ticket"]')).toBeNull();
  view.unmount();

  setup(`#/task/${TASK}`, [
    [TASK_PATH, json(response({ ticket: "0.2.5-2" }))],
    ...standard().slice(1),
  ]);
  await screen.findByRole("heading", { level: 1, name: TASK });
  const titleRow = document.querySelector('[data-slot="task-title-row"]');
  expect(
    titleRow?.querySelector('[data-slot="task-ticket"]')?.textContent,
  ).toBe("0.2.5-2");
});

test("the timeline groups the events, hides runtime steps at first, and a chip shows them", async () => {
  setup(`#/task/${TASK}`, standard());
  await screen.findByText("Task created");
  const timeline = screen.getByRole("region", { name: /Timeline/ });
  expect(within(timeline).getByRole("region", { name: "Task" })).toBeTruthy();
  expect(
    within(timeline).getByRole("region", { name: "Stage plan, visit 1" }),
  ).toBeTruthy();
  const groups = timeline.querySelector('[data-slot="event-groups"]');
  expect(groups?.hasAttribute("data-hide-runtime")).toBe(true);
  const chip = within(timeline).getByRole("button", { name: /Runtime steps/ });
  expect(chip.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(chip);
  expect(chip.getAttribute("aria-pressed")).toBe("true");
  expect(groups?.hasAttribute("data-hide-runtime")).toBe(false);
  fireEvent.click(
    within(timeline).getByRole("button", { name: /Agent turns/ }),
  );
  expect(groups?.hasAttribute("data-hide-turn")).toBe(true);
  expect(screen.getByText("Add a <b>gift</b> message")).toBeTruthy();
  expect(timeline.querySelector("b")).toBeNull();
  expect(timeline.textContent).toContain("cost not reported");
  expect(timeline.textContent).toContain("cut here");
  const gateEvent = timeline.querySelector('li[data-kind="gate"]');
  expect(gateEvent?.textContent).toContain("Open now.");
});

test("the address of an event scrolls to it, marks it and focuses it, even when its kind is hidden", async () => {
  const scrolled = vi
    .spyOn(Element.prototype, "scrollIntoView")
    .mockImplementation(() => undefined);
  const events = log();
  const step = events[1];
  if (step === undefined) throw new Error("no step event");
  setup(`#/task/${TASK}/e-${step.id}`, standard(events));
  const row = await waitFor(() => {
    const found = document.getElementById(`e-${step.id}`);
    expect(found?.getAttribute("data-target")).toBe("true");
    expect(document.activeElement).toBe(found);
    return found;
  });
  expect(scrolled).toHaveBeenCalledOnce();
  expect(row?.textContent).toContain("linked event");
  expect(
    screen
      .getByRole("button", { name: /Runtime steps/ })
      .getAttribute("aria-pressed"),
  ).toBe("true");
  expect(
    within(row ?? document.body)
      .getByRole("link", { name: `Link to event ${step.id}` })
      .getAttribute("href"),
  ).toBe(`#/task/${TASK}/e-${step.id}`);
});

test("an address naming an event this task does not hold says so", async () => {
  setup(`#/task/${TASK}/e-e-nothere`, standard());
  await screen.findByText(/which is not in this task’s log/);
  expect(screen.getByText(/the event e-nothere/)).toBeTruthy();
});

test("an unknown task id says so plainly", async () => {
  setup("#/task/t-nope", [
    [
      "/api/task/t-nope",
      json({ error: "no task t-nope in any registered factory" }, 404),
    ],
  ]);
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("This task could not be shown");
  expect(alert.textContent).toContain(
    "no task t-nope in any registered factory",
  );
  expect(
    screen.getByRole("heading", { level: 1, name: "t-nope" }),
  ).toBeTruthy();
});

test("a new event comes in without closing what the reader opened or moving focus", async () => {
  const events = log();
  const { table, source } = setup(`#/task/${TASK}`, standard(events));
  const summary = await screen.findByText("Outputs", { selector: "summary" });
  const details = summary.closest("details");
  if (details === null) throw new Error("no disclosure");
  details.open = true;
  const rawButton = screen.getByRole("button", {
    name: `Raw JSON of event ${events[0]?.id}`,
  });
  rawButton.focus();
  const last = events.at(-1)?.seq ?? 0;
  const appended = ev("deploy.announced", { note: "appended while open" });
  table.set(eventsPath(last), json200([appended], last));
  table.set(eventsPath(appended.seq), json200([], appended.seq));
  act(() => {
    source.connection().onFactories();
  });
  await screen.findByText(/appended while open/);
  expect(details.open).toBe(true);
  expect(document.activeElement).toBe(rawButton);
  expect(screen.getByText("Unknown event type deploy.announced")).toBeTruthy();
});

function json200(events: readonly EventView[], after: number): FakeAnswer {
  return json(eventsPage(events, after));
}

test("a long log is read page by page and says how far it is", async () => {
  const first = log();
  const more = [ev("task.completed", {}, {}, ["stage"])];
  const firstLast = first.at(-1)?.seq ?? 0;
  const moreLast = more.at(-1)?.seq ?? 0;
  setup(`#/task/${TASK}`, [
    [TASK_PATH, json(response())],
    [eventsPath(0), json(eventsPage(first, 0, false, 7))],
    [eventsPath(firstLast), json(eventsPage(more, firstLast))],
    [eventsPath(moreLast), json(eventsPage([], moreLast))],
  ]);
  await screen.findByText("Task completed");
  expect(screen.getByRole("button", { name: /Stages/ }).textContent).toContain(
    "3",
  );
});

test("a page of the log that cannot be read says why", async () => {
  setup(`#/task/${TASK}`, [
    [TASK_PATH, json(response())],
    [eventsPath(0), json({ error: "the store is locked" }, 500)],
  ]);
  await screen.findByText("Could not load the log: the store is locked");
});

test("a failed task shows why and the command that retries it", async () => {
  const failed = response({
    status: "failed",
    failureReason: "stage implement gave up after 3 attempts",
    openGates: [],
    cost: {
      usd: null,
      reported: 0,
      estimatedUsd: null,
      estimated: 0,
      notReported: 2,
      inputTokens: null,
      outputTokens: null,
    },
    repositories: [],
    rework: 2,
    visits: { plan: 1, implement: 3 },
    stageVisits: [],
  });
  delete failed.task.statusSince;
  setup(`#/task/${TASK}`, [
    [TASK_PATH, json(failed)],
    [eventsPath(0), json(eventsPage([], 0))],
  ]);
  await screen.findByText("stage implement gave up after 3 attempts");
  expect(screen.getByText("ofs retry t-be6cyb")).toBeTruthy();
  const head = screen.getByRole("region", { name: TASK });
  expect(head.textContent).toContain("not reported · 2 turns reported no cost");
  expect(head.textContent).toContain("Tokensnot reported");
  expect(head.textContent).toContain("sent back 2× (visits: implement ×3)");
  expect(head.textContent).toContain(
    "no git worktree (a plain folder, or not started)",
  );
  expect(head.textContent).toContain("In status—");
  expect(screen.getByText("This task has entered no stage yet.")).toBeTruthy();
});

test("a delivered pull request is a link in the header; a task without one says so", async () => {
  setup(`#/task/${TASK}`, [
    [
      TASK_PATH,
      json(
        response({
          delivery: {
            url: "https://github.com/example-org/storefront/pull/42",
            number: 42,
            base: "main",
            head: `ofs/${TASK}`,
            draft: true,
            action: "opened",
          },
        }),
      ),
    ],
    [eventsPath(0), json(eventsPage([], 0))],
  ]);
  const head = await screen.findByRole("region", { name: TASK });
  const link = within(head).getByRole("link", { name: "#42" });
  expect(link.getAttribute("href")).toBe(
    "https://github.com/example-org/storefront/pull/42",
  );
  expect(head.textContent).toContain(`ofs/${TASK} → main`);
  expect(head.textContent).toContain("draft");
});

test("a task that delivered nothing says so in the header", async () => {
  setup(`#/task/${TASK}`, [
    [TASK_PATH, json(response())],
    [eventsPath(0), json(eventsPage([], 0))],
  ]);
  const head = await screen.findByRole("region", { name: TASK });
  expect(head.textContent).toContain("Pull requestnone delivered");
});

test("a task waiting to run its command again shows when the next run is due", async () => {
  setup(`#/task/${TASK}`, [
    [
      TASK_PATH,
      json(
        response({
          status: "waiting_retry",
          retryDueAt: "2026-03-08T12:30:00.000Z",
          openGates: [],
        }),
      ),
    ],
    [eventsPath(0), json(eventsPage([], 0))],
  ]);
  const head = await screen.findByRole("region", { name: TASK });
  expect(head.textContent).toMatch(
    /waiting to run again · next run \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/,
  );
  expect(head.textContent).toContain("holds no run slot");
});

test("a turn in flight says it runs, or that nothing runs it when no runtime process is alive", async () => {
  const turn = {
    kind: "stage",
    sessionKey: "t:implementer",
    attempt: 1,
    stage: "implement",
    worker: "implementer",
    adapter: "claude-code",
    model: "fixture-model",
    startedAt: "2026-03-08T11:58:00.000Z",
    runtimeAlive: false,
  };
  const { table, source } = setup(`#/task/${TASK}`, [
    [
      TASK_PATH,
      json(
        response({
          status: "running",
          runtimeAlive: false,
          turnInProgress: turn,
        }),
      ),
    ],
    [eventsPath(0), json(eventsPage([], 0))],
  ]);
  await screen.findByText(/no runtime process is running it now/);
  expect(screen.getByText("running · no runtime process")).toBeTruthy();
  expect(
    screen.getByText(
      /stage implement · attempt 1 · implementer · claude-code \/ fixture-model/,
    ),
  ).toBeTruthy();
  table.set(
    TASK_PATH,
    json(
      response({
        status: "running",
        turnInProgress: { ...turn, kind: "gate", runtimeAlive: true },
      }),
    ),
  );
  act(() => {
    source.connection().onFactories();
  });
  await screen.findByText("Turn running");
  expect(screen.getByText(/a gate decision · attempt 1/)).toBeTruthy();
});

test("the evidence sheet is linked when the plan was approved, and says why not otherwise", async () => {
  const recorded = ev("proof.plan.recorded", {
    planDigest: "d1",
    plan: { criteria: [] },
  });
  const approved = ev("proof.plan.approved", { planDigest: "d1" });
  setup(`#/task/${TASK}`, standard([recorded, approved]));
  const link = await screen.findByRole("link", {
    name: "Open the evidence sheet",
  });
  expect(link.getAttribute("href")).toBe(`/api/task/${TASK}/sheet`);
});

test("a plan nobody approved has no evidence sheet yet", async () => {
  const recorded = ev("proof.plan.recorded", { planDigest: "d2" });
  const other = ev("proof.plan.approved", { planDigest: "d-other" });
  setup(`#/task/${TASK}`, standard([recorded, other]));
  await screen.findByText(/nobody has approved it/);
});

test("the JSON button shows the event as stored", async () => {
  const events = log();
  const first = events[0];
  if (first === undefined) throw new Error("no event");
  setup(`#/task/${TASK}`, [
    ...standard(events),
    [
      `/api/task/${TASK}/event/${first.id}`,
      json({ seq: 1, event: { stored: "<i>as is</i>" } }),
    ],
  ]);
  const button = await screen.findByRole("button", {
    name: `Raw JSON of event ${first.id}`,
  });
  fireEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("true");
  await screen.findByText(/"stored": "<i>as is<\/i>"/);
  fireEvent.click(button);
  expect(button.getAttribute("aria-expanded")).toBe("false");
});

test("a long request is folded until the reader opens it", async () => {
  const request = Array.from({ length: 8 }, (_, i) => `line ${i}`).join("\n");
  setup(`#/task/${TASK}`, [
    [TASK_PATH, json(response({ request }))],
    [eventsPath(0), json(eventsPage([], 0))],
  ]);
  const button = await screen.findByRole("button", {
    name: "Show the whole request",
  });
  expect(button.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(button);
  expect(button.textContent).toBe("Show less");
  expect(button.getAttribute("aria-expanded")).toBe("true");
});

/** Lets the feed's batch (150 ms) pass and the requests it starts settle. */
async function feedBatch(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 250));
  });
}

test("only an event of this task reloads it, and the document's title is the task's id", async () => {
  const titles: Array<string | null> = [];
  const fakes = fakeServices(new Map(standard()));
  const view = render(
    <ServicesProvider services={fakes.services}>
      <TitleProvider onTitle={(title) => titles.push(title)}>
        <TaskView route={parseRoute(`#/task/${TASK}`)} />
      </TitleProvider>
    </ServicesProvider>,
  );
  await screen.findByText("Task created");
  expect(titles.at(-1)).toBe(TASK);
  const reads = () => fakes.fetcher.asked.filter((path) => path === TASK_PATH);
  expect(reads()).toHaveLength(1);
  const append = (taskId: string) =>
    fakes.source.connection().onAppend(
      JSON.stringify({
        factoryId: "storefront-1",
        seq: 99,
        taskId,
        type: "x",
      }),
    );
  append("t-other");
  await feedBatch();
  expect(reads()).toHaveLength(1);
  append(TASK);
  await feedBatch();
  expect(reads()).toHaveLength(2);
  view.unmount();
  expect(titles.at(-1)).toBeNull();
});
