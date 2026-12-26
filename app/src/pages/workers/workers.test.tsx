/** What the Workers page says, in the frame over its made-up server; its look: `test/browser/next/`. */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { readAddress } from "../../shell/address.ts";
import { switchExperimental } from "../../shell/experimental.ts";
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { FACTORY } from "./seed.ts";
import {
  bodyOf,
  costOf,
  iconText,
  lookOfWorker,
  ruleText,
  sessionText,
  workerAddress,
} from "./words.ts";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`workers/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./workers.tsx"));
  await pass();
  return server;
}

const main = () => screen.getByRole("main");
const card = (name: string) => screen.getByRole("region", { name });
const cells = (table: HTMLElement) =>
  within(table)
    .getAllByRole("row")
    .map((row) =>
      within(row)
        .queryAllByRole("cell")
        .map((cell) => cell.textContent),
    )
    .filter((row) => row.length > 0);

test("the list: every worker with its model, harness and stages, the numbers of 30 days, and quality off", async () => {
  await open("list");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Workers");
  expect(main().textContent).toContain(
    "7 workers · 2 from a shared base · 1 defined in this factory, not yet assigned",
  );
  const rows = cells(screen.getByRole("table"));
  expect(rows[0]).toEqual([
    "ForemanChooses the stage that comes next",
    "Opus 5.6",
    // The mark alone: its name is no text.
    "",
    "Whole task",
    "165",
    "–Quality of Foreman: not built yet",
    "$0.04",
  ]);
  expect(rows[1]?.[0]).toBe(
    "TriageCustomReads a request and says what it needs",
  );
  expect(rows[1]?.slice(3)).toEqual([
    "Triage",
    "12",
    "–Quality of Triage: not built yet",
    "Not reported",
  ]);
  expect(rows[3]?.slice(3)).toEqual([
    "ImplementFix+1 more: Tests",
    "165",
    "–Quality of Implementer: not built yet",
    "$6.10",
  ]);
  expect(rows[6]?.[3]).toBe("Not on a stage yet");
  // One without a mark has two letters, which are drawn, and its name.
  expect(rows[6]?.[2]).toBe("made-up-harness");
  const link = screen.getByRole("link", {
    name: /^example\/core\/docs-writer/,
  });
  expect(link.getAttribute("href")).toBe(
    `/${FACTORY.id}/workers/example/core/docs-writer`,
  );
});

const rowOf = (name: RegExp) => {
  const found = screen.getByRole("link", { name }).closest("tr");
  if (found === null) throw new Error("no row");
  return within(found);
};

test("AC1, AC3: a model is called by its name with its id as the title, and a harness by its mark, which says its name", async () => {
  await open("list");
  const triage = rowOf(/^Triage/);
  const [name] = triage.getAllByTitle("gemini-helium");
  expect(name?.textContent).toBe("Gemini Helium");
  expect(name?.querySelector("[data-mark]")?.getAttribute("data-mark")).toBe(
    "gemini",
  );
  const mark = triage.getByRole("img", { name: "Antigravity" });
  expect(mark.querySelector('[data-mark="antigravity"]')).not.toBeNull();
  expect(mark.tabIndex).toBe(0);
  fireEvent.focus(mark);
  await pass();
  expect(screen.getByRole("tooltip").textContent).toBe("Antigravity");
  // The maker's mark, whoever runs the model.
  const writer = rowOf(/^example/);
  const [model] = writer.getAllByTitle("anthropic/claude-sonnet-5-6");
  expect(model?.textContent).toBe("Sonnet 5.6");
  expect(model?.querySelector('[data-mark="anthropic"]')).not.toBeNull();
  expect(writer.getByRole("img", { name: "OpenCode" })).toBeDefined();
  // An id without such a name stands as it is.
  expect(
    rowOf(/^Implementer/)
      .getAllByTitle("made-up-large")
      .map((one) => one.textContent),
  ).toContain("made-up-large");
});

test("New worker is drawn and off", async () => {
  await open("list");
  const button = screen.getByRole("button", { name: "New worker" });
  expect(button.getAttribute("aria-disabled")).toBe("true");
  fireEvent.focus(button);
  await pass();
  expect(screen.getByRole("tooltip").textContent).toBe("Not built yet");
});

test("the address of a worker names it part by part, and is read back whole", () => {
  const address = workerAddress("f-1", "example/core/docs writer");
  expect(address).toBe("/f-1/workers/example/core/docs%20writer");
  const place = readAddress(address);
  expect(place.kind === "page" && place.rest?.join("/")).toBe(
    "example/core/docs writer",
  );
});

test("no workers, files that do not load, a server that does not answer", async () => {
  await open("empty");
  expect(main().textContent).toContain("This factory has no workers.");
  expect(main().textContent).toContain("Stage or worker?");
  cleanup();
  await open("files-wrong");
  expect(main().textContent).toContain(
    "Its files do not load: Factory definition says what is wrong with them.",
  );
  cleanup();
  await open("loading");
  expect(main().querySelector('[role="status"]')?.textContent).toBe(
    "Loading the workers",
  );
});

test("one worker: its set-up, the factory's policy, its instructions as text, where it is staffed", async () => {
  await open("worker");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "Implementer",
  );
  expect(
    screen.getByRole("navigation", { name: "Where you are" }).textContent,
  ).toContain("Workers");
  const config = within(card("Configuration"))
    .getAllByRole("term")
    .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
  expect(config).toEqual([
    ["Model", "made-up-large"],
    ["Harness", "claude-code"],
    ["Runner", "Not built yetThe runner of Implementer: not built yet"],
    ["Extends", "Nothing"],
    ["Session", "One conversation per task"],
    ["Worker role", "Implementer"],
    ["Icon", "Implementer, from its role"],
  ]);
  const rules = (name: string) =>
    within(within(card("Tools and permissions")).getByRole("list", { name }))
      .getAllByRole("listitem")
      .map((rule) => rule.textContent);
  expect(rules("Allow")).toEqual([
    "read, search",
    "edit · inside the workspace",
  ]);
  expect(rules("Deny")).toEqual([
    "edit, delete · outside the workspace",
    "execute · command /git push/",
    "any tool · under $OFS_HOME",
  ]);
  expect(card("Tools and permissions").textContent).toContain(
    "The factory's policy, the same for every worker.",
  );
  const written = card("Shared instructions");
  expect(written.textContent).toContain("<b>This is text, not markup.</b>");
  expect(written.querySelector("b")).toBeNull();
  expect(written.textContent).not.toContain("x-role");
  const staffed = within(card("Staffed on")).getAllByRole("listitem");
  expect(
    staffed.map((row) => row.querySelector("a")?.getAttribute("href")),
  ).toEqual(
    ["implement", "fix", "tests"].map(
      (stage) => `/${FACTORY.id}/blueprint?at=stage%3A${stage}`,
    ),
  );
  const figures = card("Spend");
  expect(figures.textContent).toContain(
    "Cost$6.10per taskIts own 311 turns in 165 tasks in 30 days",
  );
  const recent = within(card("Recent tasks")).getAllByRole("listitem");
  expect(recent.map((row) => row.textContent)).toEqual([
    "Waiting on you: Add a gift message to the orderImplement$1.844m ago",
    "Running: Round prices the same way everywhereFix$0.921h ago",
    "Failed: Do not charge twice on a slow networkTests$3.474h ago",
    "Cancelled: Remove the old coupon formImplement$0.189h ago",
    "Completed: Translate the receiptImplement$0.7711h ago",
    "Waiting: Keep the cart after signing inImplement$0.5012h ago",
  ]);
});

test("the tabs are in the address: the file as text with its lines, and the tasks with attempts off", async () => {
  const opened = await open("worker");
  fireEvent.click(screen.getByRole("tab", { name: "Definition" }));
  await pass();
  expect(opened.services.addresses.current()).toBe(
    `/${FACTORY.id}/workers/implementer?tab=definition`,
  );
  const file = screen.getByRole("region", {
    name: "workers/implementer/worker.md",
  });
  expect(file.querySelectorAll(".kit-code-line")).toHaveLength(18);
  expect(file.querySelector("b")).toBeNull();
  expect(main().textContent).toContain("18 linesRead-only");
  fireEvent.click(screen.getByRole("tab", { name: "Tasks" }));
  await pass();
  const rows = cells(screen.getByRole("table"));
  expect(rows).toHaveLength(6);
  expect(rows[0]).toEqual([
    "Add a gift message to the order",
    "Implement",
    "–Attempts of Add a gift message to the order: not built yet",
    "$1.84",
    "4m ago",
  ]);
});

test("a shared worker has no file here; one whose file is not listed says so; a warning is on its pill", async () => {
  await open("worker-shared");
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "example/core/docs-writer",
  );
  expect(
    screen
      .getByText("Definition")
      .closest('[role="tab"]')
      ?.getAttribute("aria-disabled"),
  ).toBe("true");
  expect(card("Shared instructions").textContent).toContain(
    "A shared worker has no file among this factory's files.",
  );
  expect(card("Staffed on").textContent).toContain("Not on a stage yet.");
  cleanup();
  await open("worker-idle");
  expect(card("Shared instructions").textContent).toContain(
    "This file is not among the factory's files.",
  );
  expect(card("Recent tasks").textContent).toContain(
    "No task stands at one of its stages.",
  );
  cleanup();
  await open("worker-warned");
  expect(main().textContent).toContain("workers/reviewer/worker.md1 warning");
  expect(card("Configuration").textContent).toContain(
    "Reviewer · not mapped on this machine",
  );
  expect(card("Configuration").textContent).toContain(
    "A new conversation for each visit",
  );
});

test("a worker the factory does not have, and one that is awaited", async () => {
  await open("worker-missing");
  expect(main().textContent).toContain(
    "This factory has no worker named nobody.",
  );
  cleanup();
  await open("worker-loading");
  expect(main().querySelector('[role="status"]')?.textContent).toBe(
    "Loading the worker",
  );
});

test("the words: a rule, a session, the body of a file", () => {
  expect(ruleText({ action: "allow", from: "runtime" })).toBe("any tool");
  expect(
    ruleText({
      action: "deny",
      from: "f",
      kinds: ["fetch"],
      tools: ["web"],
      paths: ["\\.env"],
    }),
  ).toBe("fetch · tool /web/ · path /\\.env/");
  const stage = { name: "a", kind: "leaf" as const, worker: "w" };
  expect(sessionText([])).toBe("Not said");
  expect(
    sessionText([
      { ...stage, conversation: "fresh" },
      { ...stage, conversation: "worker" },
    ]),
  ).toBe("Differs by stage");
  expect(bodyOf("---\na: b\n---\n\nText\n")).toBe("Text");
  expect(bodyOf("No head\n")).toBe("No head");
});

/** The last cell of a worker's row in the list: its words, and what they are of. */
function cost(worker: string) {
  const row = within(screen.getByRole("table"))
    .getAllByRole("row")
    .find((one) => one.textContent.startsWith(worker));
  const cell = row?.querySelector("td:last-child span[title]");
  return [cell?.textContent, cell?.getAttribute("title")];
}

test("the cost of a worker is of its own turns: a lower bound, an estimate or not reported where turns report none", async () => {
  await open("worker-no-cost");
  const none = card("Spend").textContent;
  expect(none).toContain(
    "CostNot reportedIts own 13 turns in 12 tasks in 30 days. None reported a cost",
  );
  expect(none).not.toContain("per task");
  cleanup();
  await open("worker-warned");
  expect(card("Spend").textContent).toContain(
    "Cost≥ $0.42per taskIts own 240 turns in 154 tasks in 30 days. 7 turns reported no cost, so the real cost may be higher",
  );
  cleanup();
  await open("list");
  expect(cost("Triage")).toEqual([
    "Not reported",
    "Its own 13 turns in 12 tasks in 30 days. None reported a cost",
  ]);
  expect(cost("Reviewer")).toEqual([
    "≥ $0.42",
    "Its own 240 turns in 154 tasks in 30 days. 7 turns reported no cost, so the real cost may be higher",
  ]);
  expect(cost("Planner")).toEqual([
    "~$0.37",
    "Its own 41 turns in 41 tasks in 30 days. An estimate: none reported a cost",
  ]);
  // No turn of it in the 30 days: the only one of which there is no data.
  expect(cost("Release notes")).toEqual(["No data", "No turn in 30 days"]);
});

/** A worker's five turns, of which none reported a cost and some have no estimate either. */
const estimatedOnly = (notReported: number) => ({
  worker: "planner",
  tasks: ["t-1", "t-2"],
  turns: 5,
  cost: { estimated: 5 - notReported, notReported },
  each: null,
  estimatedEach: 0.37,
});

test("an estimate that leaves turns out says how many have none", () => {
  const note =
    "Its own 5 turns in 2 tasks in 30 days. An estimate: none reported a cost";
  expect(costOf(estimatedOnly(0)).note).toBe(note);
  expect(costOf(estimatedOnly(1)).note).toBe(
    `${note}, and 1 turn has no estimate either, so the real cost may be higher`,
  );
  expect(costOf(estimatedOnly(3))).toEqual({
    text: "~$0.37",
    unit: "per task",
    note: `${note}, and 3 turns have no estimate either, so the real cost may be higher`,
  });
});

test("the cost of a worker has a card of its own, and is among the scorer results while scorers are shown", async () => {
  const { services } = await open("worker");
  expect(card("Spend").textContent).toContain("Cost$6.10per task");
  expect(main().textContent).not.toMatch(/scorer|Quality|Defects/i);
  act(() => switchExperimental(services.openStorage, true));
  expect(screen.queryByRole("region", { name: "Spend" })).toBeNull();
  const figures = card("Scorer results");
  expect(figures.textContent).toContain("Cost$6.10per task");
  expect(figures.querySelectorAll('[aria-disabled="true"]')).toHaveLength(3);
});

test("each worker has its icon beside its name, 32 px in the list and 48 px on its page, and is named by words", async () => {
  await open("list");
  const links = within(screen.getByRole("table")).getAllByRole("link");
  const drawn = links.map((link) => {
    const icon = link.querySelector("img");
    return [
      link.querySelector(".kit-worker-name")?.textContent,
      icon?.getAttribute("data-icon"),
      icon?.getAttribute("width"),
      // The name beside it is what a screen reader says.
      icon?.getAttribute("alt"),
    ];
  });
  expect(drawn).toEqual([
    ["Foreman", "foreman", "32", ""],
    ["Triage", "triage", "32", ""],
    ["Planner", "analyst", "32", ""],
    ["Implementer", "implementer", "32", ""],
    ["Reviewer", "reviewer", "32", ""],
    // A reference keeps the spelling of the file.
    ["example/core/docs-writer", "worker", "32", ""],
    ["Release notes", "worker", "32", ""],
  ]);
  cleanup();
  await open("worker-idle");
  const title = screen.getByRole("heading", { level: 1 });
  expect(title.textContent).toBe("Release notes");
  expect(title.getAttribute("title")).toBe("release-notes");
  const icon = main().querySelector(".kit-worker-head img");
  expect(icon?.getAttribute("data-icon")).toBe("worker");
  expect(icon?.getAttribute("width")).toBe("48");
  expect(
    screen.getByRole("navigation", { name: "Where you are" }).textContent,
  ).toContain("Release notes");
  // The path keeps the spelling of the file.
  expect(main().textContent).toContain("workers/release-notes/worker.md");
});

test("the row Icon says which icon it is and why; a picture is asked for by the worker's name", () => {
  const worker = {
    id: "licence-worker",
    local: true,
    role: "custom",
    adapter: "a",
    model: "m",
    runs: [],
  };
  const said = (icon?: Parameters<typeof iconText>[0]["icon"]) =>
    iconText({ ...worker, icon });
  expect(said({ name: "lifecycle", from: "role" })).toBe(
    "Lifecycle, from its role",
  );
  expect(said({ name: "writer", from: "file" })).toBe("Writer, from its file");
  expect(said({ name: "worker", from: "file", picture: "icon.svg" })).toBe(
    "icon.svg, from its file",
  );
  expect(said({ name: "worker", from: "file", problem: "too large" })).toBe(
    "Robot, as the icon in its file cannot be drawn",
  );
  expect(said({ name: "worker", from: "none" })).toBe(
    "Robot, as its role has no icon",
  );
  expect(said()).toBe("Robot, as the server names none");
  expect(
    lookOfWorker("f-1", {
      ...worker,
      icon: { name: "worker", from: "file", picture: "icon.svg" },
    }).picture,
  ).toBe("/api/factory/f-1/worker-icon?worker=licence-worker");
});
