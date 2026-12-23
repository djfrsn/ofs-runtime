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
import { seededServer } from "../../shell/seed.ts";
import { Shell } from "../../shell/shell.tsx";
import { FACTORY } from "./seed.ts";
import {
  bodyOf,
  costOf,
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
    "foremanChooses the stage that comes next",
    "made-up-small",
    "made-up-harness",
    "Whole task",
    "No data",
    "–Quality of foreman: not built yet",
    "No data",
  ]);
  expect(rows[1]?.[0]).toBe(
    "triageCustomReads a request and says what it needs",
  );
  expect(rows[1]?.slice(3)).toEqual([
    "triage",
    "12",
    "–Quality of triage: not built yet",
    "No data",
  ]);
  expect(rows[3]?.slice(3)).toEqual([
    "implementfix+1 more: tests",
    "128",
    "–Quality of implementer: not built yet",
    "$1.10",
  ]);
  expect(rows[6]?.[3]).toBe("Not on a stage yet");
  const link = screen.getByRole("link", {
    name: /^example\/core\/docs-writer/,
  });
  expect(link.getAttribute("href")).toBe(
    `/${FACTORY.id}/workers/example/core/docs-writer`,
  );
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
    "implementer",
  );
  expect(
    screen.getByRole("navigation", { name: "Where you are" }).textContent,
  ).toContain("Workers");
  const config = within(card("Configuration"))
    .getAllByRole("term")
    .map((term) => [term.textContent, term.nextElementSibling?.textContent]);
  expect(config).toEqual([
    ["Model", "made-up-large"],
    ["Harness", "made-up-harness"],
    ["Runner", "Not built yetThe runner of implementer: not built yet"],
    ["Extends", "Nothing"],
    ["Session", "One conversation per task"],
    ["Worker role", "implementer"],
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
  const figures = card("Scorer results");
  expect(figures.textContent).toContain(
    "Cost$1.10per taskMedian, 128 tasks in 30 days",
  );
  expect(figures.querySelectorAll('[aria-disabled="true"]')).toHaveLength(3);
  const recent = within(card("Recent tasks")).getAllByRole("listitem");
  expect(recent.map((row) => row.textContent)).toEqual([
    "Waiting for you: Add a gift message to the orderimplement$1.844m ago",
    "Running: Round prices the same way everywherefix$0.921h ago",
    "Failed: Do not charge twice on a slow networktests$3.474h ago",
    "Cancelled: Remove the old coupon formimplement$0.189h ago",
    "Completed: Translate the receiptimplement$0.7711h ago",
    "Waiting to run again: Keep the cart after signing inimplement$0.5012h ago",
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
    "implement",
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
    "reviewer · not mapped on this machine",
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

test("the cost of a worker's tasks says one true thing: no median without a cost, a lower bound where turns report none", async () => {
  await open("worker-no-cost");
  // Twelve tasks ended and none was completed with a cost: no "Median" over "No data".
  const none = card("Scorer results").textContent;
  expect(none).toContain(
    "CostNo dataNone of 12 tasks in 30 days was completed with a reported cost",
  );
  expect(none).not.toContain("Median");
  cleanup();
  await open("worker-warned");
  expect(card("Scorer results").textContent).toContain(
    "Cost≥ $0.42per taskMedian, 96 tasks in 30 days. A lower bound: some turns report no cost",
  );
  cleanup();
  await open("list");
  expect(cost("triage")).toEqual([
    "No data",
    "None of 12 tasks in 30 days was completed with a reported cost",
  ]);
  expect(cost("reviewer")).toEqual([
    "≥ $0.42",
    "Median, 96 tasks in 30 days. A lower bound: some turns report no cost",
  ]);
  // The median is of the tasks behind it, and says so where others ended without one.
  expect(cost("planner")).toEqual([
    "$0.37",
    "Median, 38 of 41 tasks in 30 days",
  ]);
  expect(costOf(undefined)).toEqual({ note: "No task in 30 days" });
});
