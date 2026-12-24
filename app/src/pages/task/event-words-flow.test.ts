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

test("a visit within the limit says nothing more", () => {
  expect(entered({})).toContain("Visit 3 of 2 to ");
  expect(entered({})).not.toMatch(/limit|allowed/);
});
