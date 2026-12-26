// @module-tag ordinary
import { expect, test } from "vitest";
import { compare, piecesOf, runsOf } from "./request-text.ts";

const texts = (text: string) =>
  piecesOf(text).map(({ item, text: said }) =>
    item === undefined ? said : [item.number ?? "-", said],
  );

test("a request is cut at its paragraphs, headings, items and blocks of code, and loses nothing", () => {
  expect(
    texts(
      [
        "One line",
        "goes on.",
        "## Heading",
        "- first",
        "  goes on",
        "  - under it",
        "",
        "  still the first",
        "- second",
        "1. counted",
        "```sh",
        "- no item",
        "",
        "npm test",
        "```",
        "After it.",
        "",
        "3) third",
        "",
        "Last.",
      ].join("\n"),
    ),
  ).toEqual([
    "One line\ngoes on.",
    "## Heading",
    ["-", "first\ngoes on\n- under it\n\nstill the first"],
    ["-", "second"],
    [1, "counted"],
    "```sh\n- no item\n\nnpm test\n```",
    "After it.",
    [3, "third"],
    "Last.",
  ]);
  expect(texts("Text\n\n```\na\n\nb\n```\nText")).toEqual([
    "Text",
    "```\na\n\nb\n```",
    "Text",
  ]);
  expect(texts("")).toEqual([]);
});

test("a change stands where it is, the old before the new", () => {
  const marks = compare(
    ["a", "b", "c", "e"],
    ["a", "x", "c", "d", "e"],
    String,
  );
  expect(marks.map(({ item, mark }) => `${mark} ${item}`)).toEqual([
    "same a",
    "before b",
    "now x",
    "same c",
    "now d",
    "same e",
  ]);
});

const ids = (before: string, now: string) =>
  runsOf(compare(piecesOf(before), piecesOf(now), ({ text }) => text)).flatMap(
    ({ pieces }) => pieces.map(({ id }) => id),
  );

test("a piece keeps its name when another comes before it", () => {
  const text = "One\n\n- a\n- b\n\nOne";
  const names = ids(text, text);
  expect(new Set(names).size).toBe(4);
  expect(ids(text, `New\n\n${text}`)).toEqual(expect.arrayContaining(names));
});
