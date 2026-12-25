/**
 * A unified diff taken apart (`parseDiff`): the part of it that was asked for, what is left after
 * that, and the names of files as git writes them.
 */
import { describe, expect, it } from "vitest";
import { parseDiff } from "../../src/improve/diff.js";

/** A hunk of `count` added lines from line `at` on. */
const hunk = (at: number, count: number) =>
  [
    `@@ -${at},0 +${at},${count} @@ part ${at}`,
    ...Array.from({ length: count }, (_, i) => `+${at + i}`),
  ].join("\n");

const file = (name: string, ...hunks: string[]) =>
  [
    `diff --git a/${name} b/${name}`,
    "index 1111111..2222222 100644",
    `--- a/${name}`,
    `+++ b/${name}`,
    ...hunks,
    "",
  ].join("\n");

/** The lines kept of each hunk, by their text; a hunk that begins before them has a `…`. */
const kept = ({ files }: ReturnType<typeof parseDiff>) =>
  files.flatMap(({ hunks }) =>
    hunks.map(
      ({ continues, lines }) =>
        `${continues ? "…" : ""}${lines.map((line) => line.text).join(" ")}`,
    ),
  );

describe("the part of a diff that is kept", () => {
  const text = file("a.txt", hunk(1, 3), hunk(11, 3), hunk(21, 2));

  it.each([
    [8, 0, ["1 2 3", "11 12 13", "21 22"], { lines: 0, hunks: 0 }],
    [4, 0, ["1 2 3", "11"], { lines: 4, hunks: 2 }],
    [3, 0, ["1 2 3"], { lines: 5, hunks: 2 }],
    [4, 4, ["…12 13", "21 22"], { lines: 0, hunks: 0 }],
    [3, 3, ["11 12 13"], { lines: 2, hunks: 1 }],
    [4, 99, [], { lines: 0, hunks: 0 }],
  ])("is at most %i lines after the first %i", (most, skip, lines, left) => {
    const parsed = parseDiff(text, most, { skip });
    expect(kept(parsed)).toEqual(lines);
    expect(parsed.left).toEqual(left);
    expect(parsed.cut).toBe(left.lines > 0);
    // The counts of a file are of the whole diff, whatever part was asked for.
    expect(parsed.files[0]?.added).toBe(8);
  });

  it("is of one file when that is asked for", () => {
    const two = `${file("a.txt", hunk(1, 3))}${file("b.txt", hunk(1, 3))}`;
    const parsed = parseDiff(two, 2, { only: "b.txt" });
    expect(parsed.files[1]?.hunks[0]?.lines).toHaveLength(2);
    expect(parsed.left).toEqual({ lines: 1, hunks: 1 });
  });
});

describe("the name of a file", () => {
  it.each([
    ["diff --git a/a b/c.txt b/a b/c.txt", "a b/c.txt", undefined],
    [
      String.raw`diff --git "a/\303\251\t\"x\".txt" "b/\303\251\t\"x\".txt"`,
      'é\t"x".txt',
      undefined,
    ],
    [
      "diff --git a/old one.txt b/new one.txt\nsimilarity index 90%\nrename from old one.txt\nrename to new one.txt",
      "new one.txt",
      "old one.txt",
    ],
  ])("is read as it is: %s", (text, name, from) => {
    const [read] = parseDiff(`${text}\n${hunk(1, 1)}\n`).files;
    expect(read?.name).toBe(name);
    expect(read?.from).toBe(from);
    expect(read?.change).toBe(from === undefined ? "changed" : "renamed");
  });
});
