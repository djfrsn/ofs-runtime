/** The words of the events of the graph: stages, visits and the workspace. */
import { expect, test } from "vitest";
import { said } from "./event-said.ts";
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
])("a visit says what let it past the limit: %j", (payload, says) => {
  for (const words of says) expect(entered(payload)).toContain(words);
});

test("a visit within the limit says nothing more", () => {
  expect(entered({})).toContain("Visit 3 of 2 to ");
  expect(entered({})).not.toMatch(/limit|allowed/);
});

test("the words of a stage's start and of what the runtime did in its workspace", () => {
  expect(said("stage.started", { visit: 1, baseCommit: "9c41d07a55e1" })).toBe(
    "Stage implement entered · visit 1 · base 9c41d07",
  );
  expect(
    said("workspace.committed", {
      repository: "example-org/storefront",
      commit: "5d0b8f1c22aa90",
      pathCount: 2,
    }),
  ).toBe("Committed 2 files in example-org/storefront as 5d0b8f1");
  expect(
    said("workspace.lock_removed", {
      file: "/src/app/.git/worktrees/app/index.lock",
      rule: "own",
      ageMs: 64_000,
      reason: "no git command runs in the task's worktree",
    }),
  ).toBe(
    "Removed a git lock that a killed command left: /src/app/.git/worktrees/app/index.lock · no git command runs in the task's worktree",
  );
});
