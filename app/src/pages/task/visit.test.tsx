/** What a visit of a task says in depth, over the made-up server; its look: `test/browser/next/`. */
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
import { kindsAsked } from "./activity.tsx";
import type { ListedEventData } from "./depth-reads.ts";
import type { Payload } from "./event-parts.ts";
import {
  clockText,
  KNOWN_TYPES,
  rowOf,
  sizeText,
  tokensText,
  unknownText,
} from "./event-words.ts";
import { readAddress, taskAddress } from "../../shell/address.ts";
import { readTaskPlace, taskPlaceAddress } from "./place.ts";
import { checkGlance } from "./stage-open.tsx";

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const pass = (ms = 1000) => act(() => vi.advanceTimersByTimeAsync(ms));

async function open(state: string) {
  const server = seededServer(`task/${state}`);
  if (server === undefined) throw new Error(`no state ${state}`);
  render(<Shell services={server.services} />);
  // The page's own code is loaded in real time, which no fake timer passes.
  await act(() => import("./task.tsx"));
  await act(() => import("./visit.tsx"));
  await pass();
  await pass();
  return server;
}

const event = (type: string, payload: Payload = {}): ListedEventData => ({
  id: "e-1",
  seq: 1,
  type,
  time: "2026-01-15T09:46:10.000Z",
  stage: "implement",
  worker: "lifecycle-worker",
  kind: "other",
  payload,
});

/** What each row of the activity is known by, in the order they are drawn. */
const rows = () =>
  [
    ...screen
      .getByRole("list", { name: "The events, oldest first" })
      .querySelectorAll(":scope > li"),
  ].map((row) => row.id || row.className);

const head = () =>
  document.querySelector(".ofs-activity-head")?.textContent ?? "";

/** The card of what the visit did. */
function card(): HTMLElement {
  const found = document.querySelector<HTMLElement>(".ofs-visit-card");
  if (found === null) throw new Error("no card of what the visit did");
  return found;
}

/** The sections of the card: what each says while it is shut, and whether it is open. */
const sections = () =>
  [...card().querySelectorAll(".ofs-visit-fold-row")].map((row) => [
    row.textContent,
    row.getAttribute("aria-expanded"),
  ]);

/** The words of a row as one text. */
const said = (type: string, payload: Payload = {}) =>
  (rowOf(event(type, payload))?.words ?? [])
    .map((word) => Object.values(word)[0])
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

test("every kind of event the page knows has words, whatever it carries", () => {
  expect(KNOWN_TYPES.length).toBeGreaterThan(40);
  for (const type of KNOWN_TYPES) {
    expect(said(type), type).not.toBe("");
    // A payload that is not what its kind should carry is no reason to leave the row out.
    expect(
      said(type, { name: 4, usage: "no", paths: 7, options: {}, attempt: [] }),
      type,
    ).not.toBe("");
  }
});

test("the words of the kinds a visit is made of", () => {
  expect(said("stage.started", { visit: 1, baseCommit: "9c41d07a55e1" })).toBe(
    "Stage implement entered · visit 1 · base 9c41d07",
  );
  expect(
    said("permission.decided", {
      tool: "bash",
      command: "npm install left-pad",
      decision: "denied",
    }),
  ).toBe("Denied bash: npm install left-pad");
  expect(
    said("permission.decided", {
      tool: "bash",
      command: "npm install left-pad",
      decision: "denied",
      reason: "no new packages",
    }),
  ).toBe("Denied bash: npm install left-pad · no new packages");
  expect(
    said("check.ran", {
      name: "npm test",
      passed: false,
      exitCode: 1,
      durationMs: 41_000,
    }),
  ).toBe("npm test failed · exit 1 · 41s");
  expect(
    rowOf(event("check.ran", { name: "npm test", passed: false }))?.tone,
  ).toBe("fail");
  expect(
    said("workspace.committed", {
      repository: "example-org/storefront",
      commit: "5d0b8f1c22aa90",
      pathCount: 2,
    }),
  ).toBe("Committed 2 files in example-org/storefront as 5d0b8f1");
  expect(
    said("workspace.lock_removed", {
      file: "/src/app/.git/worktrees/app/index.lock",
      rule: "own",
      ageMs: 64_000,
      reason: "no git command runs in the task's worktree",
    }),
  ).toBe(
    "Removed a git lock that a killed command left: /src/app/.git/worktrees/app/index.lock · no git command runs in the task's worktree",
  );
  expect(
    said("turn.completed", {
      kind: "stage",
      attempt: 1,
      toolCalls: 27,
      usage: { inputTokens: 241_000, outputTokens: 21_000, costUsd: 0.35 },
      durationMs: 207_000,
    }),
  ).toBe(
    "Agent turn · the stage's work · attempt 1 · 27 tool calls · 241k in / 21k out · $0.35 · 3m 27s",
  );
  const message = {
    to: "implementer",
    sessionKey: "t-1:implementer",
    text: "Keep the old name.\nIt is in the docs.",
    by: "delegate",
    actor: { kind: "delegate", name: "foreman", via: "cli" },
  };
  expect(said("message.sent", message)).toBe(
    "Message from foreman to implementer",
  );
  expect(rowOf(event("message.sent", message))?.quote).toBe(message.text);
});

const found = (...statuses: string[]) => ({
  name: "check guarantees",
  findings: statuses.map((status) => ({ status })),
  errors: [],
});

test("the findings of a guarantees checker are counted, or it says why there are none", () => {
  const look = (payload: Payload) => [
    said("findings.recorded", payload).replaceAll(" ,", ","),
    rowOf(event("findings.recorded", payload))?.tone,
  ];
  expect(look(found("kept", "kept"))).toEqual([
    "Guarantees: 2 kept · check guarantees",
    "ok",
  ]);
  expect(look(found("kept", "broken", "error"))).toEqual([
    "Guarantees: 1 kept, 1 broken, 1 with an error · check guarantees",
    "fail",
  ]);
  expect(look(found("error"))[1]).toBe("plain");
  expect(look({ ...found(), errors: ["no such file"] })).toEqual([
    "Guarantees were not checked · check guarantees · no such file",
    "plain",
  ]);
  expect(look({ ...found(), unreadable: "it is not JSON" })).toEqual([
    "Guarantees could not be read · check guarantees · it is not JSON",
    "plain",
  ]);
});

test("a near match says how much of the work the commit holds, and a no who gave it", () => {
  const commit = "0123456789abcdef0123456789abcdef01234567";
  expect(
    said("task.near_match", { kind: "found", commit, matching: 41, total: 42 }),
  ).toBe("Near match found: 0123456 · 41 of 42 lines");
  expect(
    said("task.near_match", {
      kind: "refused",
      commit,
      by: "person",
      channel: "cli",
      note: "another fix",
    }),
  ).toBe("Near match refused: 0123456 · person via cli · another fix");
});

test("a step-in has the words of its card, and a kind that is not known says which", () => {
  const actor = { kind: "person", name: "sam" };
  for (const [kind, title] of [
    ["take", "Took the work over"],
    ["push", "Pushed to the task's branch"],
    ["merge", "Merged it by hand"],
    ["note", "Note"],
  ])
    expect(said("task.intervened", { kind, by: "human", actor })).toBe(
      `${title} · sam`,
    );
  expect(said("task.intervened", { kind: "newer", by: "human" })).toBe(
    "Stepped in · newer · human",
  );
});

test("a text an event carries by reference is offered, with its size, and never drawn from the list", () => {
  const row = rowOf(
    event("check.ran", {
      name: "npm test",
      passed: true,
      output: {
        sha256: "ab",
        size: 4096,
        blob: true,
        preview: "",
        $text: true,
      },
    }),
  );
  expect(row?.texts).toEqual([
    expect.objectContaining({ path: "payload.output", size: 4096 }),
  ]);
  expect(sizeText(4096)).toBe("4 KB");
  expect(sizeText(120)).toBe("120 B");
  expect(tokensText(412_000)).toBe("412k");
});

test("an event of a kind the page does not know has no words and is shown as sent", () => {
  const unknown = event("x-review-bot.sampled", { sample: 0.2 });
  expect(rowOf(unknown)).toBeUndefined();
  expect(JSON.parse(unknownText(unknown))).toEqual({
    type: "x-review-bot.sampled",
    stage: "implement",
    worker: "lifecycle-worker",
    payload: { sample: 0.2 },
  });
  // A name every object has is no kind of event.
  expect(rowOf(event("constructor"))).toBeUndefined();
  expect(rowOf(event("toString"))).toBeUndefined();
});

test("the kinds asked of the server: none for all of them, and the runtime's own steps only when they are wanted", () => {
  expect(kindsAsked("all", false)).toEqual([]);
  expect(kindsAsked("checks", false)).toEqual(["checks"]);
  expect(kindsAsked("checks", true)).toEqual(["checks"]);
  expect(kindsAsked("all", true)).toContain("runtime");
  expect(kindsAsked("all", true)).toHaveLength(8);
  expect(kindsAsked("no-such-kind", false)).toEqual([]);
});

test("the place of a visit is read from the address and written to it", () => {
  expect(readTaskPlace("/shop/tasks/t-1?stage=4").stage).toBe(4);
  expect(readTaskPlace("/shop/tasks/t-1?stage=0").stage).toBeUndefined();
  expect(readTaskPlace("/shop/tasks/t-1?stage=4x").stage).toBeUndefined();
  expect(readTaskPlace("/shop/tasks/t-1?stage=-1").stage).toBeUndefined();
  expect(readTaskPlace("/shop/tasks/t-1").stage).toBeUndefined();
  expect(taskPlaceAddress("shop", "t-1", { stage: 4 })).toMatch(
    /\/tasks\/t-1\?stage=4$/,
  );
});

test("how a check went, in the words of the stage opened in place", () => {
  expect(checkGlance({ name: "a", passed: true })).toBe("passed");
  expect(
    checkGlance({ name: "a", passed: true, runs: 2, failedBefore: true }),
  ).toBe("passed after failing once · tried twice");
  expect(
    checkGlance({ name: "a", passed: true, runs: 4, failedBefore: true }),
  ).toBe("passed after failing · tried 4 times");
  expect(checkGlance({ name: "a", passed: false, runs: 3 })).toBe(
    "failed · tried 3 times",
  );
  expect(clockText("not a time")).toBe("not a time");
});

test("a visit in depth: its head, what it did, and how its activity began and ended", async () => {
  await open("visit");
  const main = screen.getByRole("main");
  expect(main.textContent).toContain("visit 1 of 4");
  expect(main.textContent).toContain(
    "Implement: toggle, flag and settings copy",
  );
  expect(head()).toContain("27 events in this visit");
  // How it began, what lies between as one button, and what is newest.
  expect(rows()).toEqual([
    "event-e-implement-2",
    "turn-5",
    "ofs-middle",
    "event-e-commit2",
    "event-e-implement-28",
    "event-e-unknown1",
    "turn-30",
    "event-e-implement-32",
    "event-e-implement-33",
  ]);
  expect(document.getElementById("turn-5")?.textContent).toMatch(
    /Agent turn 1 · Implement: toggle, flag and settings copy.*7 tool calls · 3m 27s$/,
  );
  expect(document.getElementById("turn-30")?.textContent).toContain(
    "Agent turn 3 · picks an edge",
  );
  // The event of a kind nobody knows is a row like the others, with its type and what it carries.
  const unknown = document.getElementById("event-e-unknown1");
  expect(unknown?.textContent).toContain("x-review-bot.sampled");
  expect(unknown?.textContent).toContain("unknown event kind, shown as sent");
  expect(unknown?.querySelector("pre")?.textContent).toContain(
    '"picked": true',
  );
});

test("what a visit did is shut at first, each part with what matters of it beside its name", async () => {
  await open("visit");
  expect(sections()).toEqual([
    ["Checks3passed · 1 failed before", "false"],
    ["Permissions131 denied", "false"],
    ["Commits2", "false"],
    ["Turns3414k in / 38k out · $0.62", "false"],
  ]);
  // Opened, a part says the rest: the requests that were allowed are in the activity.
  fireEvent.click(within(card()).getByRole("button", { name: /^Permissions/ }));
  await pass();
  expect(card().textContent).toContain(
    "bash: npm install @example/push-notifications",
  );
  // A refused request says why.
  expect(card().textContent).toContain("no new packages without a person");
  fireEvent.click(
    within(card()).getByRole("button", { name: "12 allowed requests" }),
  );
  await pass();
  expect(card().textContent).toContain(
    "11 more are listed in the activity, under Tool calls.",
  );
  fireEvent.click(within(card()).getByRole("button", { name: /^Checks/ }));
  await pass();
  expect(card().textContent).toContain("Passed after failing once");
  cleanup();
  await open("visit-long");
  expect(sections().map(([words]) => words)).toEqual([
    "Checks5passed · 2 failed before",
    "Permissions1173 denied",
    "Commits3",
    "Turns3423k in / 36k out · $0.60",
  ]);
  cleanup();
  // While it is under way: the checks that failed, and the turn that has not ended.
  await open("visit-running");
  expect(sections()).toEqual([
    ["Checks32 failed", "false"],
    ["Permissions106all allowed", "false"],
    ["Commits2", "false"],
    ["Turns3282k in / 24k out · $0.40 · 1 still going", "false"],
  ]);
});

test("the address of a refused request opens its visit and the calls it is among, with its row marked", async () => {
  await open("event");
  const row = document.getElementById("call-5-7");
  expect(row?.getAttribute("aria-current")).toBe("true");
  expect(row?.textContent).toContain(
    "Denied Run npm install @example/push-notifications",
  );
  expect(
    document.querySelectorAll("[aria-current=true].ofs-activity-row"),
  ).toHaveLength(1);
  expect(screen.getByRole("main").textContent).toContain("visit 1 of 4");
});

test("an event that is not there says so, with a way back", async () => {
  await open("event-missing");
  const main = screen.getByRole("main");
  expect(main.textContent).toMatch(/no such event|not there|no event/i);
  expect(within(main).getAllByRole("link").length).toBeGreaterThan(0);
});

test("a server without the visit's own read still draws the visit, and says what is missing", async () => {
  await open("visit-old-server");
  const main = screen.getByRole("main");
  expect(main.textContent).toContain("implement");
  expect(main.textContent).toContain("visit 1 of 4");
  expect(main.textContent).toMatch(/not (available|kept)/i);
});

test("a stage opened in place says what the task's own answer knows, then what the visit adds", async () => {
  await open("stage-open");
  const main = screen.getByRole("main");
  expect(main.textContent).toContain(
    "Ran on claude-code · opus · visit 1 of 4",
  );
  expect(main.textContent).toContain("passed after failing once · tried twice");
  expect(main.textContent).toContain("1 request denied");
  // Which one is behind the words, for the pointer and the keyboard.
  expect(main.textContent).not.toContain("npm install @example");
  fireEvent.click(
    within(main).getByRole("button", { name: "1 request denied" }),
  );
  await pass();
  expect(screen.getByRole("tooltip").textContent).toBe(
    "npm install @example/push-notifications",
  );
  expect(main.textContent).toContain("2 commits");
  expect(
    within(main)
      .getByRole("link", { name: /open stage/i })
      .getAttribute("href"),
  ).toMatch(/\?stage=4$/);
});

test("the events stay when the list is switched to all of the task's and back", async () => {
  await open("visit");
  const inVisit = rows();
  fireEvent.click(
    screen.getByRole("button", { name: "All events of this task" }),
  );
  await pass();
  await pass();
  // The events of every visit: the newest are those of the review.
  expect(head()).toContain("35 events in this task");
  expect(rows().at(-1)).toBe("event-e-review-9");
  expect(screen.getByRole("main").textContent).not.toMatch(/Not available/);
  fireEvent.click(
    screen.getByRole("button", { name: "This visit of implement" }),
  );
  await pass();
  await pass();
  expect(head()).toContain("27 events in this visit");
  expect(rows()).toEqual(inVisit);
  expect(screen.getByRole("main").textContent).not.toMatch(/Not available/);
});

test("the address of an event of the runtime's own switches its kind on, so its row is there", async () => {
  await open("event-runtime");
  const row = document.getElementById("event-e-step1");
  expect(row?.getAttribute("aria-current")).toBe("true");
  expect(
    screen.getByRole<HTMLInputElement>("switch", { name: "Runtime steps" })
      .checked,
  ).toBe(true);
  // Its rows are counted with the others: a turn is one row, whatever events it is made of.
  expect(head()).toContain("30 events in this visit");
  expect(rows()[0]).toBe("event-e-implement-1");
});

test("the address of an event of no visit lists all the task's events, with its row marked", async () => {
  await open("event-no-visit");
  expect(
    document.getElementById("call-5-7")?.getAttribute("aria-current"),
  ).toBe("true");
  expect(head()).toContain("35 events in this task");
  expect(screen.queryByRole("button", { name: /This visit of/ })).toBeNull();
});

test("a server that does not list the events of a visit says so in their place", async () => {
  await open("visit-old-server");
  expect(
    document.querySelector(".ofs-activity .ofs-activity-note")?.textContent,
  ).toBe("Not available: this server does not list the events of a visit.");
});

test("the link of an event is an address that names the same event", () => {
  const address = taskAddress("shop", "t-1", "e-denied1");
  expect(readAddress(address)).toMatchObject({
    kind: "page",
    task: "t-1",
    event: "e-denied1",
  });
});
