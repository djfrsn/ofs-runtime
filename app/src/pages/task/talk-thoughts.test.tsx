// @module-tag ordinary
/**
 * Thoughts lead a conversation: how long one is, several in a row, one the agent is at, a summary,
 * and the calls between two of them as one line. The time is made up. How it looks:
 * `test/browser/next/task-conversation.test.ts`.
 */
import { cleanup, fireEvent, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { ConversationTurnView } from "../../../../src/ui/server/api/conversation-types.ts";
import {
  callOf,
  contentAt,
  InSight,
  json,
  line,
  open,
  openLive,
  opener,
  pass,
  PATH,
  press,
  replyOf,
  row,
  talk,
  thought,
  turnOf,
} from "./talk.testing.tsx";

type Entry = ConversationTurnView["entries"][number];

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", InSight);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const at = (second: number) =>
  new Date(Date.parse("2026-01-15T10:00:00Z") + second * 1000).toISOString();

/** The words of a thought are `Thought <id>` unless the test gives others. */
const show = (
  entries: readonly Entry[],
  contents: Readonly<Record<number, string>> = {},
) =>
  open(
    "visit-talk-kinds",
    new Map([
      [PATH, replyOf(turnOf([...entries]))],
      ...[1, 2, 3, 90, 91, 92].map((id): [string, () => Response] => [
        contentAt(id),
        () => new Response(contents[id] ?? `Thought ${id}`),
      ]),
    ]),
  );

const thoughts = () =>
  talk()
    .getAllByRole("listitem")
    .filter((one) => one.className === "ofs-thought");
const lines = () =>
  [...document.querySelectorAll(".ofs-entry-words")].map(
    (one) => one.textContent,
  );

/** The page's tests have no layout: as if the words were this many lines high. */
const high = (count: number) =>
  vi
    .spyOn(Element.prototype, "scrollHeight", "get")
    .mockReturnValue(count * 24);

test("a long thought stops, and a press shows all of it and less again (AC2)", async () => {
  high(12);
  await show([thought(90)]);
  const box = document.querySelector(".ofs-thought-box");
  expect(box?.getAttribute("data-stops")).toBe("true");
  const more = talk().getByRole("button", { name: "Show all" });
  expect(more.querySelector('[data-icon="spread"]')).toBeTruthy();
  expect(more.getAttribute("aria-expanded")).toBe("false");
  Element.prototype.scrollIntoView = vi.fn<() => void>();
  fireEvent.click(more);
  expect(more.textContent).toBe("Show less");
  expect(more.getAttribute("aria-expanded")).toBe("true");
  expect(more.querySelector('[data-icon="gather"]')).toBeTruthy();
  expect(box?.getAttribute("data-stops")).toBe("false");
  fireEvent.click(more);
  expect(more.textContent).toBe("Show all");
  expect(box?.getAttribute("data-stops")).toBe("true");
  Reflect.deleteProperty(Element.prototype, "scrollIntoView");
});

test("a thought of nine lines is shown whole (AC2)", async () => {
  high(9);
  await show([thought(90)]);
  expect(talk().queryByRole("button", { name: "Show all" })).toBeNull();
});

test("thoughts in a row are one, with their time together (AC3)", async () => {
  await show([
    { ...thought(90), at: at(0), endedAt: at(4) },
    { ...thought(91), at: at(5) },
    callOf(9, { kind: "read", title: "Read src/a.ts" }),
    { ...thought(92), at: at(20), endedAt: at(21) },
  ]);
  expect(thoughts().map((one) => one.textContent)).toEqual([
    "The agent thought for 8sThought 90\nThought 91",
    "The agent thought for 1sThought 92",
  ]);
});

test("a summary says that it is one (AC5)", async () => {
  await show([
    { ...thought(90), at: at(0), endedAt: at(31), summary: true },
    callOf(1, { kind: "read", title: "Read src/a.ts" }),
    { ...thought(91), at: at(40), endedAt: at(41) },
  ]);
  const [one, other] = thoughts();
  expect(one?.textContent).toMatch(/^The agent thought Summary · for 31s/);
  expect(other?.textContent).not.toContain("Summary");
});

test("the thought the agent is at counts, begins without words, and keeps its place at the end (AC4)", async () => {
  high(12);
  const live = (newest: string): Entry => ({
    type: "thinking",
    at: at(10),
    newest,
  });
  const read = callOf(1, { kind: "read", title: "Read src/a.ts" });
  let now = turnOf([read, live("")], true);
  const { tell } = await openLive(() => now, "at work");
  const [one] = thoughts();
  expect(one?.getAttribute("data-now")).toBe("true");
  expect(one?.querySelector(".ofs-thought-words")?.textContent).toBe(
    "Thinking",
  );
  const seconds = () => {
    const [, minutes = "0", rest = "0"] =
      /for (?:(\d+)m ?)?(?:(\d+)s)?/.exec(
        one?.querySelector(".ofs-thought-time")?.textContent ?? "",
      ) ?? [];
    return Number(minutes) * 60 + Number(rest);
  };
  const before = seconds();
  await pass(3000);
  expect(seconds()).toBe(before + 3);
  now = turnOf([read, live("The newest words")], true);
  await tell();
  expect(one?.textContent).toMatch(
    /^The agent is thinking for .*The newest words/,
  );
  // The end of the words is what is in view.
  expect(document.querySelector(".ofs-thought-box")?.scrollTop).toBe(12 * 24);
  // The turn ends: the same thought, no longer blue, at its beginning.
  now = turnOf([read, { ...thought(90), at: at(10), endedAt: at(15) }]);
  await tell();
  expect(thoughts()[0]).toBe(one);
  expect(one?.getAttribute("data-now")).toBe("false");
  expect(one?.textContent).toMatch(/for 5sThe whole of it/);
  expect(document.querySelector(".ofs-thought-box")?.scrollTop).toBe(0);
});

test("without a thought each call has its row, and nothing says that one is missing (AC6)", async () => {
  await show([
    callOf(1, { kind: "read", title: "Read src/a.ts" }),
    callOf(2, { kind: "search", title: 'grep "flag"' }),
    callOf(3, { kind: "edit", title: "Edit src/a.ts" }),
  ]);
  expect(lines()).toEqual([
    "Read src/a.ts",
    "Searched for flag",
    "Edited src/a.ts",
  ]);
  expect(document.querySelector(".ofs-talk-area")?.textContent).not.toMatch(
    /thought|thinking|summary/i,
  );
});

test("the calls between two thoughts are one line, which opens to their rows (AC7)", async () => {
  await show([
    thought(90),
    callOf(1, { kind: "read", title: "Read src/a.ts" }),
    callOf(2, { kind: "read", title: "Read src/b.ts" }),
    callOf(3, { kind: "search", title: 'grep "flag"' }),
    callOf(4, { kind: "think", title: "Who reads it?" }),
    { ...callOf(5, { kind: "read", title: "Read src/c.ts" }), of: 4 },
    callOf(6, { kind: "execute", title: "npm test" }),
    callOf(7, { kind: "fetch", title: "https://example.com" }),
    callOf(8, { kind: "other", title: "mcp__tracker__get_issue" }),
    thought(91),
    callOf(9, { kind: "read", title: "Read src/d.ts" }),
  ]);
  const words =
    "Read 2 files, searched, asked a helper agent, ran npm test, read a web page, used tracker get issue";
  expect(lines()).toEqual([words, "Read src/d.ts"]);
  // Seven calls of the agent itself, from the start of the first to the end of the last.
  expect(line(words)).toBe(`${words}7 calls·7s`);
  const inside = await press(words);
  expect(
    [...inside.querySelectorAll(".ofs-entry-words")].map(
      (one) => one.textContent,
    ),
  ).toEqual([
    "Read 2 files",
    "Searched for flag",
    "Helper agent · Who reads it?",
    "Ran npm test",
    "https://example.com",
    "tracker · get issue",
  ]);
  fireEvent.click(opener(words) ?? document.body);
  expect(lines()).toHaveLength(2);
  expect(JSON.parse(await json(words))).toHaveLength(7);
});

test("a line of calls that changed files says how many lines (AC7)", async () => {
  const change = callOf(1, {
    kind: "edit",
    title: "Edit src/a.ts",
    came: "change",
  });
  await open(
    "visit-talk-kinds",
    new Map([
      [
        PATH,
        replyOf(
          turnOf([
            thought(90),
            change,
            callOf(2, { kind: "execute", title: "npm test" }),
          ]),
        ),
      ],
      [
        contentAt(10),
        () =>
          new Response(
            JSON.stringify([
              { path: "src/a.ts", oldText: "a\n", newText: "b\nc\n" },
            ]),
          ),
      ],
    ]),
  );
  expect(line("Changed 1 file, ran npm test")).toMatch(
    /\+2 lines put in−1 lines taken away$/,
  );
});

/** Two finished calls of different kinds. */
const quiet = (n: number) => [
  callOf(n, { kind: "read", title: `Read src/${n}.ts` }),
  callOf(n + 1, { kind: "execute", title: `step ${n}` }),
];

test("what failed, runs or is a picture or a list keeps its own row between the lines (AC8)", async () => {
  await show(
    [
      thought(90),
      ...quiet(1),
      callOf(3, { kind: "execute", title: "npm test", status: "failed" }),
      ...quiet(4),
      callOf(6, { kind: "other", title: "shot", came: "picture" }),
      ...quiet(7),
      { type: "todo", at: at(9), list: { id: 1, size: 2 } },
      callOf(9, { kind: "read", title: "Read src/9.ts" }),
    ],
    { 1: "[]" },
  );
  expect(lines()).toEqual([
    "Read 1 file, ran step 1",
    expect.stringMatching(/^Ran npm test · /),
    "Read 1 file, ran step 4",
    "shot",
    "Read 1 file, ran step 7",
    "To-do list",
    "Read src/9.ts",
  ]);
});

test("a call that runs stands under the line of those that ended, and goes into it when it ends (AC8)", async () => {
  const [first, second, third] = [1, 2, 3].map((n) =>
    callOf(n, { kind: "execute", title: `step ${n}` }),
  );
  const begun = callOf(3, { kind: "execute", title: "step 3" });
  if (begun.type === "call") delete begun.call?.endedAt;
  if (!first || !second || !third) throw new Error("three calls were made");
  const live: Entry = {
    type: "thinking",
    at: at(0),
    endedAt: at(1),
    newest: "First",
  };
  let now = turnOf([live, first, second, begun], true);
  const { tell } = await openLive(() => now, "at work");
  expect(lines()).toEqual(["Ran 2 commands", "Running step 3"]);
  now = turnOf([live, first, second, third], true);
  await tell();
  expect(lines()).toEqual(["Ran 3 commands"]);
});

test("View JSON is offered on a thought, and shows it as recorded (AC10)", async () => {
  await show([
    { ...thought(90), at: at(0), endedAt: at(9), summary: true },
    callOf(1, { kind: "read", title: "Read src/a.ts" }),
  ]);
  const [one] = thoughts();
  if (one === undefined) throw new Error("no thought");
  const button = within(one).getByRole("button", {
    name: "View JSON: Thought",
  });
  fireEvent.click(button);
  expect(button.getAttribute("aria-pressed")).toBe("true");
  const shown = within(one).getByRole("group", { name: "JSON" }).textContent;
  expect(JSON.parse(shown)).toEqual({
    type: "thinking",
    at: at(0),
    endedAt: at(9),
    summary: true,
    text: "Thought 90",
  });
  fireEvent.click(button);
  expect(within(one).queryByRole("group", { name: "JSON" })).toBeNull();
  expect(row("Read src/a.ts")).toBeTruthy();
});
