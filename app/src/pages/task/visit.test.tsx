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
import { countAsked, kindsAsked } from "./activity.tsx";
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
import { EVENTS } from "./seed-visit-events.ts";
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

/** How many events are listed. */
const rows = () =>
  within(screen.getByRole("list", { name: /events/i })).getAllByRole("listitem")
    .length;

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

test("the kinds asked of the server, and how many events they are", () => {
  const counts = {
    turns: 6,
    checks: 3,
    permissions: 7,
    commits: 2,
    gates: 0,
    errors: 1,
    runtime: 2,
    other: 5,
  };
  expect(kindsAsked("all", false)).toEqual([]);
  expect(kindsAsked("checks", false)).toEqual(["checks"]);
  expect(kindsAsked("checks", true)).toEqual(["checks"]);
  expect(kindsAsked("all", true)).toContain("runtime");
  expect(kindsAsked("all", true)).toHaveLength(8);
  expect(kindsAsked("no-such-kind", false)).toEqual([]);
  expect(countAsked(counts, 26, "all", false)).toBe(24);
  expect(countAsked(counts, 26, "all", true)).toBe(26);
  expect(countAsked(counts, 26, "gates", true)).toBe(0);
  expect(countAsked(counts, 26, "permissions", false)).toBe(7);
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

test("a visit in depth: its head, what it did, and every event of it", async () => {
  await open("visit");
  const main = screen.getByRole("main");
  expect(main.textContent).toContain("visit 1 of 4");
  expect(main.textContent).toContain(
    "Implement: toggle, flag and settings copy",
  );
  expect(main.textContent).toContain("Passed after failing once");
  expect(main.textContent).toContain("1 denied · 23 allowed");
  expect(main.textContent).toContain("Session");
  const shown = EVENTS.filter(({ kind }) => kind !== "runtime");
  expect(rows()).toBe(shown.length);
  // The event of a kind nobody knows is a row like the others, with its type and what it carries.
  const unknown = document.getElementById("event-e-unknown1");
  expect(unknown?.textContent).toContain("x-review-bot.sampled");
  expect(unknown?.textContent).toContain("unknown event kind, shown as sent");
  expect(unknown?.querySelector("pre")?.textContent).toContain(
    '"picked": true',
  );
  expect(main.textContent).toContain(
    `Showing ${shown.length} of ${shown.length} events`,
  );
});

test("a visit opens on its checks and the reply of its last turn, its permissions and commits shut", async () => {
  await open("visit");
  const card = document.querySelector<HTMLElement>(".ofs-visit-card");
  if (card === null) throw new Error("no card of what the visit did");
  const section = (name: RegExp) =>
    within(card).getByRole("button", { name }).getAttribute("aria-expanded");
  expect(section(/^Checks/)).toBe("true");
  expect(section(/^Permissions \d/)).toBe("false");
  expect(section(/^Commits/)).toBe("false");
  expect(section(/^Turns/)).toBe("true");
  // One reply is shown, and it is the last turn's.
  const replies = within(card).getAllByRole("button", { name: /reply/ });
  const shown = replies.map((button) => button.textContent);
  expect(shown.filter((text) => text?.startsWith("Hide"))).toHaveLength(1);
  expect(shown.at(-1)).toMatch(/^Hide reply/);
  // A refused request says why.
  fireEvent.click(
    within(card).getByRole("button", { name: /^Permissions \d/ }),
  );
  await pass();
  expect(card.textContent).toContain("no new packages without a person");
});

test("the address of an event opens its visit with its row marked", async () => {
  await open("event");
  const row = document.getElementById("event-e-denied1");
  expect(row?.getAttribute("aria-current")).toBe("true");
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
  // Every event of the task, the runtime's own steps with them.
  expect(rows()).toBeGreaterThan(inVisit);
  expect(screen.getByRole("main").textContent).not.toMatch(/Not available/);
  fireEvent.click(
    screen.getByRole("button", { name: "This visit of implement" }),
  );
  await pass();
  await pass();
  expect(rows()).toBe(inVisit);
  expect(screen.getByRole("main").textContent).not.toMatch(/Not available/);
});

test("the address of an event of the runtime's own switches its kind on, so its row is there", async () => {
  await open("event-runtime");
  const row = document.getElementById("event-e-step1");
  expect(row?.getAttribute("aria-current")).toBe("true");
  expect(
    within(screen.getByRole("list", { name: /events/i })).getAllByRole(
      "listitem",
    ),
  ).toHaveLength(EVENTS.length);
});

test("the address of an event of no visit lists all the task's events, with its row marked", async () => {
  await open("event-no-visit");
  expect(
    document.getElementById("event-e-denied1")?.getAttribute("aria-current"),
  ).toBe("true");
  expect(screen.queryByRole("button", { name: /This visit of/ })).toBeNull();
});

test("the link of an event is an address that names the same event", () => {
  const address = taskAddress("shop", "t-1", "e-denied1");
  expect(readAddress(address)).toMatchObject({
    kind: "page",
    task: "t-1",
    event: "e-denied1",
  });
});
