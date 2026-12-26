// @module-tag ordinary
/** What the texts that come back from calls hold (`result-text.ts`). */
import { expect, test } from "vitest";
import {
  fileLines,
  foundIn,
  hitPieces,
  outputLines,
  outputParts,
  saysWrong,
  searchedWords,
  searchHits,
  whyFailed,
} from "./result-text.ts";

const fill = (count: number, word = "ok") =>
  Array.from({ length: count }, (_, at) => `${word} ${at + 1}`);

/** The parts in short: the first and last line shown, or how many are out of sight. */
const inShort = (lines: readonly string[]) =>
  outputParts(lines).map(({ shown, lines: some }) =>
    shown ? some.map(({ n }) => n) : some.length,
  );

test("a long output shows its first and last lines, and counts those between", () => {
  expect(inShort(fill(34))).toEqual([
    [1, 2, 3, 4, 5, 6, 7, 8],
    18,
    [27, 28, 29, 30, 31, 32, 33, 34],
  ]);
  expect(inShort(fill(18))).toEqual([fill(18).map((_, at) => at + 1)]);
  expect(inShort([])).toEqual([]);
});

test("a line that says what went wrong is never out of sight, nor what follows it", () => {
  const lines = fill(100);
  lines[49] = "error TS2322: no such type";
  const parts = outputParts(lines);
  expect(inShort(lines)).toEqual([
    [1, 2, 3, 4, 5, 6, 7, 8],
    40,
    [49, 50, 51, 52, 53],
    39,
    [93, 94, 95, 96, 97, 98, 99, 100],
  ]);
  const wrong = parts.flatMap(({ shown, lines: some }) =>
    some.filter((line) => line.wrong).map(({ n }) => [n, shown]),
  );
  expect(wrong).toEqual([[50, true]]);
});

test("nothing but errors stays short enough to draw: the first and the last of them", () => {
  const hidden = outputParts(fill(5000, "error")).filter(({ shown }) => !shown);
  expect(hidden).toHaveLength(1);
  expect(hidden[0]?.lines.length).toBeGreaterThan(4800);
});

test.each([
  ["src/a.ts(3,1): error TS2322: x", true],
  ["TypeError: x is not a function", true],
  ["✗ keeps the choice", true],
  ["✖ keeps the choice (1.2ms)", true],
  ["FAIL src/a.test.ts", true],
  ["npm ERR! missing script", true],
  ["0 errors, 0 warnings", false],
  ["Found no errors", false],
  ["failures: 0", false],
  ["✓ says why a call failed", false],
])("%s: wrong %s", (line, wrong) => {
  expect(saysWrong(line)).toBe(wrong);
});

test("the lines of an output are as a terminal leaves them", () => {
  expect(outputLines("\u001b[32mok\u001b[0m\r\n10%\r50%\r100%\n\n")).toEqual([
    "ok",
    "100%",
  ]);
  expect(outputLines("\n")).toEqual([]);
});

test.each([
  [
    "Exit code 1\n Tests  1 failed | 213 passed (214)\nTime 3s",
    "1 of 214 failed",
  ],
  ["Tests:       2 failed, 1 skipped, 3 passed, 6 total", "2 of 6 failed"],
  ["===== 1 failed, 213 passed in 3.21s =====", "1 of 214 failed"],
  ["test result: FAILED. 9 passed; 1 failed; 0 ignored", "1 of 10 failed"],
  ["# pass 3\n# fail 1", "1 failed"],
  ["  3 passing\n  1 failing", "1 failed"],
  [
    "compiling\nsrc/a.ts(3,1): error TS2322: bad\nmore",
    "src/a.ts(3,1): error TS2322: bad",
  ],
  [
    "<tool_use_error>String to replace not found.</tool_use_error>",
    "String to replace not found.",
  ],
  ["Exit code 3", undefined],
  [`error ${"x".repeat(300)}`, `error ${"x".repeat(114)}…`],
])("why it failed: %j", (text, why) => {
  expect(whyFailed(text)).toBe(why);
});

test("the numbers an agent put before the lines of a file are its numbers", () => {
  expect(fileLines("    12\tone\n    13\t\n    14\tthree\n")).toEqual({
    start: 12,
    lines: ["one", "", "three"],
  });
  expect(fileLines("1\tone\n7\ttwo", 4)).toEqual({
    start: 4,
    lines: ["1\tone", "7\ttwo"],
  });
  // What the agent says under them is no line of the file.
  const note = "[File truncated: 2 of 9 lines]";
  expect(fileLines(`1\tone\n2\t[two]\n\n${note}`)).toEqual({
    start: 1,
    lines: ["one", "[two]"],
    note,
  });
  expect(fileLines("a = [\n\n[1]")).toEqual({
    start: 1,
    lines: ["a = [", "", "[1]"],
  });
});

test("what a search found is grouped by file, in each form it comes in", () => {
  const text =
    "src/a.ts:12:const a = 1; // x:3:y\nsrc/a.ts-13-next\n--\nsrc/b.ts:4:a";
  expect(searchHits(text)).toEqual([
    {
      path: "src/a.ts",
      hits: [
        { id: 0, line: 12, text: "const a = 1; // x:3:y", is: "found" },
        { id: 1, line: 13, text: "next", is: "around" },
      ],
    },
    { path: "src/b.ts", hits: [{ id: 3, line: 4, text: "a", is: "found" }] },
  ]);
  expect(searchHits("12:one", "src/a.ts")).toEqual([
    { path: "src/a.ts", hits: [{ id: 0, line: 12, text: "one", is: "found" }] },
  ]);
  expect(searchHits("src/a.ts\nREADME.md").map(({ path }) => path)).toEqual([
    "src/a.ts",
    "README.md",
  ]);
});

test("a number between dashes in a name is no number of a line", () => {
  const name = "docs/2026-12-01-x.md";
  const text = `${name}:5:one\n${name}-6-at a:7:b\n${name}-7-two-8-three`;
  expect(searchHits(text)).toEqual([
    {
      path: name,
      hits: [
        { id: 0, line: 5, text: "one", is: "found" },
        { id: 1, line: 6, text: "at a:7:b", is: "around" },
        { id: 2, line: 7, text: "two-8-three", is: "around" },
      ],
    },
  ]);
});

test.each([
  ["Found 3 files\nsrc/a.ts\nsrc/b.ts\nREADME.md", { lines: 0, files: 3 }],
  ["Found 3 files\nMakefile\n.gitignore\nsrc/a b.ts", { lines: 0, files: 3 }],
  [".gitignore\nsrc/a.ts", { lines: 0, files: 2 }],
  ["No files found", { lines: 0, files: 0 }],
  ["No matches found", { lines: 0, files: 0 }],
  ["src/a.ts:1:x\nsrc/a.ts-2-y\nsrc/b.ts:4:z", { lines: 2, files: 2 }],
  ["12:one\n13-two", { lines: 1, files: 1 }],
  ["a line that names no file\nsrc/b.ts", undefined],
])("how much a search found: %j", (text, found) => {
  expect(foundIn(text)).toEqual(found);
});

test.each([
  ["pushOptIn", ["pushOptIn"]],
  [String.raw`\bheadingId\(`, ["headingId("]],
  [String.raw`foo|colou?r\.ts`, ["r.ts", "colo", "foo"]],
  [String.raw`[a-z]+Error\s{2,}at`, ["Error", "at"]],
  ["(a+)+$", []],
])("the words of the pattern %s", (pattern, words) => {
  expect(new Set(searchedWords(pattern))).toEqual(new Set(words));
});

test("where a searched word stands in a line is a hit, whatever its case", () => {
  expect(hitPieces("a Flag, flag", ["flag"])).toEqual([
    { from: 0, text: "a ", hit: false },
    { from: 2, text: "Flag", hit: true },
    { from: 6, text: ", ", hit: false },
    { from: 8, text: "flag", hit: true },
  ]);
  expect(hitPieces("plain", [])).toEqual([
    { from: 0, text: "plain", hit: false },
  ]);
});
