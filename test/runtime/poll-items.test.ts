/**
 * The items a poll trigger's command prints (docs/execution.md, "Poll triggers"): one JSON
 * object per line, and a line that is not a valid item fails the whole listing.
 */
import { describe, expect, it } from "vitest";
import { pollItems } from "../../src/runtime/poll-items.js";

describe("poll items", () => {
  it("reads key, request, title, ticket and criteria, and leaves out blank lines", () => {
    const out = pollItems(
      '{"key":"a","request":"Do a.","title":"A","ticket":"OFS-1","criteria":["a works"],"extra":1}\n\n  \r\n{"key":"b","request":"Do b."}\n',
    );
    expect(out).toEqual({
      items: [
        {
          key: "a",
          request: "Do a.",
          title: "A",
          ticket: "OFS-1",
          criteria: ["a works"],
        },
        { key: "b", request: "Do b." },
      ],
    });
    expect(pollItems("")).toEqual({ items: [] });
  });

  it.each(["null", "5"])(
    "leaves out the title %s and keeps the item",
    (title) => {
      expect(pollItems(`{"key":"k","request":"r","title":${title}}\n`)).toEqual(
        { items: [{ key: "k", request: "r" }] },
      );
    },
  );

  it.each([
    ["not json", "it is not JSON"],
    ["[1]", "it is not a JSON object"],
    ['{"request":"r"}', "`key` is not a non-empty string"],
    [
      JSON.stringify({ key: "k".repeat(257), request: "r" }),
      "`key` is longer than 256 characters",
    ],
    ['{"key":"k","request":" "}', "`request` is not a non-empty string"],
    ['{"key":"k","request":"r","ticket":5}', "`ticket` is not a string"],
    [
      '{"key":"k","request":"r","criteria":"one"}',
      "`criteria` is not a list of strings",
    ],
    [
      '{"key":"k","request":"r","criteria":[1]}',
      "`criteria` is not a list of strings",
    ],
  ])("refuses %s", (line, reason) => {
    // The valid items on both sides of the line are kept, for the poll log's counts; the
    // problem names the first line that is not an item.
    expect(
      pollItems(
        `{"key":"ok","request":"fine"}\n${line}\n{"key":"after","request":"too"}\nnot json\n`,
      ),
    ).toEqual({
      items: [
        { key: "ok", request: "fine" },
        { key: "after", request: "too" },
      ],
      problem: `line 2 is not a valid item: ${reason}`,
    });
  });
});
