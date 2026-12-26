// @module-tag ordinary
/**
 * The rows of a conversation over answers made for one test: what was opened stays so when the turn
 * goes on and ends, what a search counts, a wide list, and a content that cannot be had.
 */
import { cleanup, fireEvent, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import {
  callOf,
  contentAt,
  InSight,
  json,
  line,
  open,
  openLive,
  opener,
  press,
  PATH,
  replyOf,
  row,
  showsJson,
  talk,
  thought,
  turnOf,
} from "./talk.testing.tsx";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("IntersectionObserver", InSight);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a row that was opened stays so when its turn ends, wherever it then stands (AC3)", async () => {
  const live = [
    callOf(1, { kind: "other", title: "first tool" }),
    callOf(2, { kind: "other", title: "second tool" }),
    callOf(3, { kind: "read", title: "Read src/a.ts" }),
  ];
  let now = turnOf(live, true);
  const { tell } = await openLive(() => now);
  await json("second tool");
  await json("Read src/a.ts");
  // The next read goes into one row with the one that is open.
  now = turnOf(
    [...live, callOf(4, { kind: "read", title: "Read src/b.ts" })],
    true,
  );
  await tell();
  expect(line("Read 2 files")).toBeDefined();
  expect(opener("Read 2 files")?.getAttribute("aria-expanded")).toBe("true");
  expect(showsJson("Read src/a.ts")).toBe("true");
  // The end of the turn puts a thought before them all.
  now = turnOf([thought(90), ...now.entries]);
  await tell();
  expect(showsJson("first tool")).toBe("false");
  expect(showsJson("second tool")).toBe("true");
  expect(showsJson("Read src/a.ts")).toBe("true");
  // What was closed by hand stays closed, with what is open in it.
  fireEvent.click(opener("Read 2 files") ?? document.body);
  await tell();
  expect(opener("Read 2 files")?.getAttribute("aria-expanded")).toBe("false");
});

test("a row of several that a thought takes apart leaves its parts open", async () => {
  const reads = ["a", "b", "c", "d"].map((name, at) =>
    callOf(at + 1, { kind: "read", title: `Read src/${name}.ts` }),
  );
  let now = turnOf(reads, true);
  const { tell } = await openLive(() => now);
  await press("Read 4 files");
  now = turnOf([...reads.slice(0, 2), thought(90), ...reads.slice(2)]);
  await tell();
  const parts = talk().getAllByRole("button", { name: /^Read 2 files/ });
  expect(parts.map((one) => one.getAttribute("aria-expanded"))).toEqual([
    "true",
    "true",
  ]);
});

test.each([
  ["Found 3 files\nsrc/a.ts\nsrc/b.ts\nsrc/c.ts", "3 files"],
  ["No files found", "No matches"],
  ["src/a.ts:1:flag\nsrc/a.ts-2-x\nsrc/b.ts:3:flag", "2 in 2 files"],
  ["some words of a search", ""],
])("the row of a search counts what was found: %j", async (text, end) => {
  const search = callOf(1, { kind: "search", title: "look", came: "matches" });
  await open(
    "visit-talk-kinds",
    new Map([
      [PATH, replyOf(turnOf([search]))],
      [contentAt(10), () => new Response(text)],
    ]),
  );
  expect(line("look")).toBe(`look${end}`);
});

test("a wide list of records says how many more columns it has, and shows them", async () => {
  const names = Array.from({ length: 15 }, (_, at) => `field${at + 1}`);
  const records = [Object.fromEntries(names.map((name) => [name, name]))];
  const call = callOf(1, { kind: "other", title: "wide", came: "list" });
  await open(
    "visit-talk-kinds",
    new Map([
      [PATH, replyOf(turnOf([call]))],
      [contentAt(10), () => new Response(JSON.stringify(records))],
    ]),
  );
  const shown = await press("wide");
  expect(shown.querySelectorAll("th")).toHaveLength(12);
  fireEvent.click(
    within(row("wide")).getByRole("button", { name: "3 more columns" }),
  );
  expect(shown.querySelectorAll("th")).toHaveLength(15);
  expect(shown.querySelectorAll("td")).toHaveLength(15);
});

test("a press shows the rest of a very long line, with the error in it (AC5)", async () => {
  const call = callOf(1, { kind: "execute", title: "long", came: "output" });
  await open(
    "visit-talk-kinds",
    new Map([
      [PATH, replyOf(turnOf([call]))],
      [contentAt(10), () => new Response(`${"x".repeat(2500)} error: late`)],
    ]),
  );
  const shown = await press("long");
  expect(shown.textContent).not.toContain("error: late");
  fireEvent.click(
    within(row("long")).getByRole("button", { name: "… 512 more characters" }),
  );
  expect(shown.textContent).toMatch(/^x{2500} error: late$/);
});

test("one content that is not kept or cannot be read says so, and the others are shown", async () => {
  const turn = turnOf([
    {
      type: "call",
      n: 1,
      call: { turn: 5, n: 1, kind: "other", title: "two parts" },
      result: {
        kind: "text",
        parts: [
          {
            id: 1,
            size: 3,
            notKept: { why: "too-large", text: "Not kept: too large." },
          },
          { id: 2, size: 3 },
        ],
      },
    },
  ]);
  await open(
    "visit-talk-kinds",
    new Map([
      [PATH, replyOf(turn)],
      [contentAt(2), () => new Response("busy", { status: 500 })],
    ]),
  );
  expect((await press("two parts")).textContent).toBe(
    "Not kept: too large.It could not be read.",
  );
});
