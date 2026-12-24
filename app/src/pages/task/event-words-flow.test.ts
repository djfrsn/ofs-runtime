import { expect, test } from "vitest";
import { rowOf } from "./event-words.ts";

/** What `visit.counted` says beside the number of the entry and the limit. */
interface Past {
  targetMoved?: true;
  towardLimit?: number;
  atLimitGate?: true;
  afterRetry?: true;
}

/** The words of an entry of `implement`, as one text. */
function entered(payload: Past): string {
  const row = rowOf({
    id: "e1",
    seq: 1,
    time: "2026-01-01T10:00:00.000Z",
    type: "visit.counted",
    kind: "runtime",
    stage: "implement",
    payload: { visit: 3, maxVisits: 2, ...payload },
  });
  return JSON.stringify(row?.words);
}

test.each<[Past, string[]]>([
  [
    { targetMoved: true, towardLimit: 1 },
    [
      "not counted toward the limit: the target moved",
      "1 count toward the limit",
    ],
  ],
  [{ atLimitGate: true }, ["allowed at the visit limit"]],
  [{ afterRetry: true }, ["allowed by the retry"]],
])("a visit says what let it past the limit: %j", (payload, said) => {
  for (const words of said) expect(entered(payload)).toContain(words);
});

test("a delivery with nothing to deliver names the base and its commit", () => {
  const row = rowOf({
    id: "e2",
    seq: 2,
    time: "2026-01-01T10:00:00.000Z",
    type: "deliver.nothing",
    kind: "runtime",
    stage: "deliver",
    payload: { base: "main", commit: "8c1d0e47b2a95f3360d1" },
  });
  expect(row?.words).toEqual([
    { text: "Nothing to deliver: the work is on " },
    { code: "main" },
    { text: " as " },
    { code: "8c1d0e4" },
  ]);
});

test("a visit within the limit says nothing more", () => {
  expect(entered({})).toContain("Visit 3 of 2 to ");
  expect(entered({})).not.toMatch(/limit|allowed/);
});
