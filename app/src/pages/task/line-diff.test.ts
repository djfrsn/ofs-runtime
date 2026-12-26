// @module-tag ordinary
/** What a call changed in a file, line by line (`line-diff.ts`). */
import { expect, test } from "vitest";
import { lineDiff } from "./line-diff.ts";

const SIGN = { same: " ", removed: "-", added: "+" } as const;

/** Each hunk with a line in short: its sign, its number before and after, its text. */
const inShort = (...given: Parameters<typeof lineDiff>) => {
  const { added, removed, hunks } = lineDiff(...given);
  return {
    counts: [added, removed],
    hunks: hunks.map(({ lines }) =>
      lines.map(
        ({ kind, before = "", after = "", text }) =>
          `${SIGN[kind]}${before}|${after}|${text}`,
      ),
    ),
  };
};

test("a changed line is taken away and put in, numbered from where it stands", () => {
  expect(inShort("a\nb\nc\n", "a\nB\nnew\nc\n", 11)).toEqual({
    counts: [2, 1],
    hunks: [[" 11|11|a", "-12||b", "+|12|B", "+|13|new", " 13|14|c"]],
  });
});

test("a new file is all put in, and a deleted one all taken away", () => {
  expect(inShort(null, "a\nb\n")).toEqual({
    counts: [2, 0],
    hunks: [["+|1|a", "+|2|b"]],
  });
  expect(inShort("a\n", "")).toEqual({ counts: [0, 1], hunks: [["-1||a"]] });
  expect(inShort("a", "a")).toEqual({ counts: [0, 0], hunks: [] });
});

test("only three lines around each change are shown", () => {
  const lines = Array.from({ length: 40 }, (_, at) => `line ${at + 1}`);
  const now = lines.with(4, "five").with(30, "thirty-one");
  const { counts, hunks } = inShort(lines.join("\n"), now.join("\n"));
  expect(counts).toEqual([2, 2]);
  expect(hunks.map((hunk) => [hunk.length, hunk[0]])).toEqual([
    [8, " 2|2|line 2"],
    [8, " 28|28|line 28"],
  ]);
});

const many = (word: string) =>
  Array.from({ length: 6000 }, (_, at) => `${word} ${at}`).join("\n");

test("two large texts with nothing in common take no long time", () => {
  const { added, removed } = lineDiff(many("old"), many("new"));
  expect([added, removed]).toEqual([6000, 6000]);
});
