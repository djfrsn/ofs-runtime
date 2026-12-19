/**
 * The words a signal carries: excerpts and outputs cut to a length with a marker, reasons in a
 * form that groups, and the tail of a check's output from whatever part of it the log kept.
 */
import { describe, expect, it } from "vitest";
import {
  clip,
  cut,
  outputsText,
  outputTail,
  reasonClass,
} from "../../src/improve/excerpts.js";

describe("excerpts", () => {
  it("an absent or blank text has no excerpt; a long one is cut with an ellipsis", () => {
    expect(clip(undefined)).toBeUndefined();
    expect(clip("   \n")).toBeUndefined();
    expect(clip("  short  ")).toBe("short");
    expect(clip("abcdef", 4)).toBe("abc…");
  });

  it("a cut says how many characters were left out", () => {
    expect(cut("abcdef", 4)).toBe("abcd… [cut: 2 more characters]");
    expect(cut("abc", 4)).toBe("abc");
  });
});

describe("reasons that group", () => {
  it("reasons that differ only in numbers, quotes and paths fall in one group", () => {
    expect(reasonClass("check tests failed: `npm test` exited with 1")).toBe(
      reasonClass("check tests failed: `npm run test` exited with 2"),
    );
    expect(reasonClass("Commit 3f2a9c1 is missing\nsecond line")).toBe(
      "commit # is missing",
    );
  });

  it("an empty reason is named as such", () => {
    expect(reasonClass("")).toBe("(no reason)");
    expect(reasonClass("  \nlater")).toBe("(no reason)");
  });

  it("a long reason is cut at a word after 40 characters, or at 80 when there is none", () => {
    const words = `${"word ".repeat(30)}end`;
    const cutAtWord = reasonClass(words);
    expect(cutAtWord.endsWith("word…")).toBe(true);
    expect(cutAtWord.length).toBeLessThanOrEqual(81);
    expect(reasonClass("x".repeat(100))).toBe(`${"x".repeat(80)}…`);
    expect(reasonClass(`ab ${"y".repeat(100)}`)).toBe(`ab ${"y".repeat(77)}…`);
  });
});

describe("outputs and check output", () => {
  it("outputs are text as they are, else compact JSON; none when absent", () => {
    expect(outputsText(undefined)).toBeUndefined();
    expect(outputsText("  done  ")).toBe("done");
    expect(outputsText({ summary: "ok", files: [1, 2] })).toBe(
      '{ "summary": "ok", "files": [ 1, 2 ] }',
    );
  });

  it("the tail of a check's output comes from its text, else its excerpt, else nothing", () => {
    expect(outputTail({ text: "line 1\nfailed here" })).toBe(
      "line 1\nfailed here",
    );
    expect(outputTail({ excerpt: { head: "start", tail: "END" } })).toBe(
      "start\n…\nEND",
    );
    expect(outputTail({ excerpt: { head: "only head", tail: "" } })).toBe(
      "only head",
    );
    expect(outputTail({ excerpt: {} })).toBeUndefined();
    expect(outputTail(null)).toBeUndefined();
    const long = outputTail({ text: "a".repeat(500) });
    expect(long).toBe(`…${"a".repeat(399)}`);
  });
});
