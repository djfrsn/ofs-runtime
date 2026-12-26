// @module-tag ordinary
/**
 * The page of a task in each of its states against what the drawings ask of them: no part that
 * says it is not built, no fact twice in an opened stage, the summary, the complaints, the newest
 * attempt, the changed files of the factory, the place in the queue, and the report of a bug.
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
import {
  FINDING_CATEGORIES,
  FINDING_SEVERITIES,
} from "../../../../src/review/judge.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { CATEGORIES, SEVERITIES } from "./bug.tsx";
import { readTaskAnswer } from "./reads.ts";
import { taskPath } from "./seed.ts";
import { BENCH } from "./task.bench.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

/** The page of a made-up task; `other` answers a path in place of the made-up server. */
async function open(
  state: string,
  other: (path: string) => object | undefined = () => undefined,
) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  const { services } = server;
  render(
    <Shell
      services={{
        ...services,
        ask: async (path) => {
          const said = other(path);
          return said === undefined
            ? services.ask(path)
            : new Response(JSON.stringify(said));
        },
      }}
    />,
  );
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const named = (name: string | RegExp) => screen.getByRole("button", { name });
const press = async (button: Element | null | undefined) => {
  if (!button) throw new Error("nothing to press");
  fireEvent.click(button);
  await pass();
};
const card = (name: string) => screen.queryByRole("region", { name });
const tabNames = (list: string) =>
  within(screen.getByRole("tablist", { name: list }))
    .getAllByRole("tab")
    .map((tab) => tab.textContent);

/** What the page says in a tooltip of the parts that are off, which is read by pointing at them. */
async function offWords() {
  const words: string[] = [];
  for (const off of main().querySelectorAll<HTMLElement>(
    "[aria-disabled=true]",
  )) {
    act(() => off.focus());
    await pass();
    for (const tip of screen.queryAllByRole("tooltip"))
      words.push(tip.textContent);
    act(() => off.blur());
  }
  return words;
}

test.each([...BENCH.keys()])(
  "AC8: %s says of nothing that it is not built",
  async (state) => {
    await open(state);
    const NOT_BUILT = /not built/i;
    expect(main().textContent).not.toMatch(NOT_BUILT);
    const titled = [...main().querySelectorAll("[title]")].map((one) =>
      one.getAttribute("title"),
    );
    expect(titled.filter((title) => NOT_BUILT.test(title ?? ""))).toEqual([]);
    expect((await offWords()).filter((said) => NOT_BUILT.test(said))).toEqual(
      [],
    );
  },
);

/** What an opened stage says of how long and which pull request; one thing said twice is there twice. */
const figuresOf = (text: string) =>
  text.match(/#\d+|\b(?:\d+h )?\d+m(?: \d+s)?\b|≥ \$[\d.]+|\$[\d.]+/g) ?? [];

/** The rows of each opened stage, from the line over it to the next stage. */
function openedStages(): string[] {
  const stages: string[] = [];
  let isOpen = false;
  let line = "";
  for (const row of main().querySelectorAll(".ofs-stages > li")) {
    if (row.classList.contains("ofs-stage-worked")) {
      isOpen = false;
      line = row.textContent;
    } else if (row.matches(".ofs-stage-row, :has(> .ofs-body-row)")) {
      isOpen = row.querySelector('[aria-expanded="true"]') !== null;
      if (isOpen) stages.push(`${line} | ${row.textContent}`);
      line = "";
    } else if (isOpen && !row.classList.contains("ofs-stage-card"))
      stages.push(`${stages.pop() ?? ""} | ${row.textContent}`);
  }
  return stages;
}

test.each(["opened-kinds", "complete", "failed", "blocked", "review-loop"])(
  "AC6: %s: an opened stage has no figure twice, and says of nothing that it could not be read",
  async (state) => {
    await open(state);
    const { length } = main().querySelectorAll(".ofs-stage-fold");
    for (let at = 0; at < length; at += 1) {
      const fold = main().querySelectorAll(".ofs-stage-fold")[at];
      if (fold?.getAttribute("aria-expanded") === "false") await press(fold);
    }
    const stages = openedStages();
    expect(stages.length).toBeGreaterThan(0);
    for (const said of stages) {
      expect(said).not.toMatch(/not available|not read|could not be read/i);
      const figures = figuresOf(said);
      expect(new Set(figures).size, said).toBe(figures.length);
    }
  },
);

test("AC1: a finished task has the summary of the stage that wrote the last one, with its name and when, and its artifacts in front", async () => {
  await open("complete");
  const summary = card("Summary");
  expect(summary?.textContent).toContain("Review · 12m ago");
  expect(summary?.textContent).toContain(
    "The search index is now built once a night",
  );
  // It is Markdown, and is read as that.
  expect(summary?.querySelectorAll("li")).toHaveLength(2);
  expect(tabNames("About this task")).toEqual(["Artifacts", "Metadata"]);
  expect(
    screen
      .getByRole("tab", { name: "Artifacts" })
      .getAttribute("aria-selected"),
  ).toBe("true");
});

test("AC1: a task that goes on, or whose stages wrote none, has no card of a summary", async () => {
  for (const state of ["running", "failed", "fields-absent"]) {
    await open(state);
    expect(card("Summary"), state).toBeNull();
    cleanup();
  }
});

test("AC2: complaints are listed with what each cost, and open to how it went", async () => {
  await open("complete");
  const complaints = card("Complaints");
  expect(complaints?.textContent).toContain(
    "A test of the index fails about 1 time in 49 minutes",
  );
  expect(complaints?.textContent).toContain(
    "The guide names a file that moved6 minutes",
  );
  expect(complaints?.textContent).not.toContain("reads the clock");
  await press(named(/^A test of the index fails/));
  expect(card("Complaints")?.textContent).toContain("It reads the clock");
});

test("AC2: a finished task without complaints has no card for them", async () => {
  await open("unchanged");
  expect(card("Summary")).not.toBeNull();
  expect(card("Complaints")).toBeNull();
});

const box = () => screen.getByRole("region", { name: /^Reply to/ });

test("AC3: words to a finished task open it again at the stage the box names", async () => {
  const server = await open("complete-person");
  expect(box().textContent).toContain(
    "Runs again: Implement, Unit tests and 2 more · 1 gate",
  );
  expect(box().getAttribute("data-off")).toBeNull();
  fireEvent.change(screen.getByRole("textbox", { name: /^Message to/ }), {
    target: { value: "Name the job after the shop. " },
  });
  await press(named("Send the message"));
  expect(server.sent).toEqual([
    [
      "/api/act/task/reopen",
      {
        task: "t-done1",
        reason: "Name the job after the shop.",
        from: "implement",
      },
    ],
  ]);
  // The page has read the task again: it goes on, and its box writes to its worker.
  expect(box().textContent).not.toContain("Runs again");
  expect(card("Summary")).toBeNull();
});

test("AC3: another worker begins at its own stage, and what runs again says so", async () => {
  await open("complete-person");
  await press(box().querySelector(".ofs-reply-to"));
  fireEvent.click(screen.getByRole("menuitemradio", { name: /Review/ }));
  await pass();
  expect(box().textContent).toContain("Runs again: Review, Deliver · 1 gate");
});

test("AC3: where nothing can be sent the box is off with a short label, and names no task and no rule", async () => {
  for (const [state, why] of [
    ["complete-closed", "Cannot be opened again"],
    ["cancelled", "CancelledRetry from Implement"],
  ] as const) {
    await open(state);
    expect(
      within(box()).getByRole<HTMLTextAreaElement>("textbox").readOnly,
      state,
    ).toBe(true);
    expect(named("Send the message").getAttribute("aria-disabled"), state).toBe(
      "true",
    );
    expect(box().getAttribute("data-off"), state).toBe("true");
    expect(box().textContent, state).toContain(why);
    expect(box().textContent, state).not.toMatch(/t-(done|stop)1|wait until/);
    cleanup();
  }
});

test("AC3: a session that may not open it has the box off, and the command with its words", async () => {
  const server = await open("complete-delegate");
  expect(box().getAttribute("data-off")).toBe("true");
  await press(named("Open again from a terminal"));
  expect(screen.getByRole("dialog").textContent).toContain(
    "ofs reopen t-done1 --from implement --note='…'",
  );
  expect(server.sent).toEqual([]);
});

test("AC3: on a server that does not say what would run, the box is off", async () => {
  await open("complete-person", (path) =>
    path.endsWith("/reopen") ? { nothing: true } : undefined,
  );
  await pass(5000);
  expect(box().getAttribute("data-off")).toBe("true");
  expect(box().textContent).toContain("Cannot be opened again");
});

test("AC4: of three attempts the newest one's output is open and the others are closed", async () => {
  await open("failed");
  const outputs = screen.getAllByRole("button", { name: /^Output of attempt/ });
  // The second was cut by a limit: it had no check, and so no output.
  expect(
    outputs.map((one) => [one.textContent, one.getAttribute("aria-expanded")]),
  ).toEqual([
    ["Output of attempt 1", "false"],
    ["Output of attempt 3", "true"],
  ]);
  expect(main().querySelectorAll("pre")).toHaveLength(1);
  expect(main().querySelector("pre")?.textContent).toContain(
    "Tests  1 failed | 41 passed (42)",
  );
  await press(outputs[0]);
  expect(main().querySelectorAll("pre")).toHaveLength(2);
});

const changed = () =>
  screen.queryByRole("group", {
    name: "The factory changed after this task started",
  });

test("AC5: a task on older files names the files that changed, and each opens to its lines", async () => {
  await open("held-person");
  const files = [...(changed()?.querySelectorAll(".ofs-commits-row") ?? [])];
  expect(files.map((row) => row.textContent)).toEqual([
    expect.stringMatching(/factory\.yaml\+1.*−1/),
    expect.stringMatching(/workers\/implementer\/worker\.md\+2.*−1/),
    expect.stringMatching(/workers\/reviewer\/scripts\/count\.sh$/),
  ]);
  await press(named("Show the lines of factory.yaml"));
  expect(changed()?.textContent).toContain("maxVisits: 5");
  // One that may hold a secret is only named.
  await press(named(/^Show the lines of .*count\.sh$/));
  expect(changed()?.textContent).toContain("Its text is not shown");
});

test("AC5: to continue on the new definition moves the task, and to cancel it ends it", async () => {
  const moved = await open("held-person");
  await press(named("Continue on the new definition"));
  expect(moved.sent).toEqual([["/api/act/task/accept", { task: "t-held1" }]]);
  expect(changed()).toBeNull();
  cleanup();
  const ended = await open("held-cancel");
  const shown = changed();
  if (shown === null) throw new Error("no card of the changed files");
  await press(within(shown).getByRole("button", { name: "Cancel task" }));
  await press(
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Cancel task",
    }),
  );
  expect(ended.sent).toEqual([["/api/act/task/cancel", { task: "t-held1" }]]);
  expect(changed()).toBeNull();
});

test("a held task has a cancel in its head and in the card of the changed files, and an ended one has none", async () => {
  for (const [state, count] of [
    ["held-person", 2],
    ["failed-person", 0],
    ["complete", 0],
  ] as const) {
    await open(state);
    expect(
      screen
        .queryAllByRole("button", { name: "Cancel task" })
        .filter((one) => one.getAttribute("aria-disabled") !== "true"),
    ).toHaveLength(count);
    cleanup();
  }
});

test("AC5: a server that does not compare the files leaves the two choices", async () => {
  await open("held-person", (path) =>
    path.endsWith("/factory-change") ? { files: [] } : undefined,
  );
  expect(changed()?.querySelector(".ofs-commits-row")).toBeNull();
  expect(named("Continue on the new definition")).toBeDefined();
});

test("AC7: a task has the tab Evidence only when it has evidence", async () => {
  await open("evidence-none");
  expect(tabNames("Views of the task")).toEqual(["Timeline"]);
  cleanup();
  await open("evidence-met");
  expect(tabNames("Views of the task")).toEqual(["Timeline", "Evidence"]);
});

test("a queued task says its place and what goes first, and nothing of them where the server does not say", async () => {
  const server = await open("queued");
  expect(main().textContent).toContain("QueuePosition 2 of 2");
  expect(main().textContent).toContain(
    "First: Keep the head of a long table in sight",
  );
  const at = taskPath("t-queue1");
  const { task, now } = readTaskAnswer(
    await (await server.services.ask(at)).json(),
  );
  cleanup();
  const { queue: _none, ...rest } = task;
  await open("queued", (path) =>
    path === at ? { now, task: rest } : undefined,
  );
  expect(screen.queryByText("Queue", { selector: "dt" })).toBeNull();
  expect(main().textContent).not.toContain("First:");
});

test("a cancelled task says by whom, and only where its record knows", async () => {
  await open("cancelled");
  expect(main().textContent).toContain("Cancelled during Implement by sam");
  expect(
    screen.getByText("Cancelled", { selector: "dt" }).nextElementSibling
      ?.textContent,
  ).toMatch(/^by sam · 20m ago/);
});

test("a blocked task says so, with the question and what the worker said to it", async () => {
  await open("blocked");
  expect(main().textContent).toContain("Blocked for 6m");
  const asked = screen.getByRole("region", { name: /^Human gate: blocked/ });
  expect(asked.textContent).toContain("Add an HTML export to notes-core");
  for (const part of ["Reason", "Recommended", "Done so far"])
    expect(asked.textContent).toContain(part);
});

const reporting = () => screen.getByRole("dialog", { name: "Report a bug" });

test("a bug of a finished task is recorded as a check that found it, once it has words", async () => {
  const server = await open("complete-bug");
  await press(named("Report a bug"));
  const report = () =>
    within(reporting()).getByRole("button", { name: /^Report a bug/ });
  await press(report());
  expect(server.sent).toEqual([]);
  fireEvent.change(within(reporting()).getByRole("textbox"), {
    target: { value: "A search at midnight finds nothing" },
  });
  fireEvent.change(
    within(reporting()).getByRole("combobox", { name: "Severity" }),
    { target: { value: "high" } },
  );
  await press(report());
  expect(server.sent).toEqual([
    [
      "/api/act/task/qa",
      {
        task: "t-done1",
        result: "returned",
        findings: [
          {
            what: "A search at midnight finds nothing",
            severity: "high",
            category: "wrong-behaviour",
          },
        ],
      },
    ],
  ]);
  expect(screen.queryByRole("dialog", { name: "Report a bug" })).toBeNull();
  expect(document.body.textContent).toContain("Bug recorded");
});

test("a bug the server refuses keeps its words, with the reason", async () => {
  // The made-up server of this state answers a message, and not what a report is answered with.
  await open("complete-person");
  await press(named("Report a bug"));
  const dialog = screen.getByRole("dialog");
  fireEvent.change(within(dialog).getByRole("textbox"), {
    target: { value: "It is slow" },
  });
  await press(within(dialog).getByRole("button", { name: /^Report a bug/ }));
  expect(within(dialog).getByRole("alert").textContent).toContain(
    "The bug was not recorded",
  );
  expect(within(dialog).getByRole<HTMLTextAreaElement>("textbox").value).toBe(
    "It is slow",
  );
});

test("a session that may not record a bug has the command, and a task that goes on has no such button", async () => {
  await open("complete-delegate");
  await press(named("Report a bug"));
  expect(screen.getByRole("dialog").textContent).toContain(
    "ofs qa t-done1 returned --found='…' --severity=medium --category=wrong-behaviour",
  );
  cleanup();
  await open("running");
  expect(screen.queryByRole("button", { name: "Report a bug" })).toBeNull();
});

const values = (options: readonly { readonly value: string }[]) =>
  options.map(({ value }) => value);

test("the severities and kinds of a bug are those the runtime takes", () => {
  expect(values(SEVERITIES).toSorted()).toEqual(
    [...FINDING_SEVERITIES].toSorted(),
  );
  expect(values(CATEGORIES)).toEqual([...FINDING_CATEGORIES]);
});
