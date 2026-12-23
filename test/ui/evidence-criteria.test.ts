/**
 * The story of a task's criteria in its evidence (`src/ui/server/api/evidence.ts`): the proposal,
 * the answer the list in force is from, and what happened to each criterion, field by field. Over
 * a real store it is read in `test/runtime/criteria-proposed.test.ts`.
 */
import { describe, expect, it } from "vitest";
import {
  criteriaStory,
  type EvidenceRecord,
  evidenceOf,
} from "../../src/ui/server/api/evidence.js";

describe("the story of a task's criteria", () => {
  it("says who proposed the list, where it was approved, and what happened to each criterion", () => {
    const record: EvidenceRecord = {
      changed: true,
      criteria: [{ id: "AC1", text: "The limit is 200" }],
    };
    criteriaStory(
      {
        criteriaChange: {
          gate: "criteria",
          by: "foreman (delegate)",
          at: "2026-12-01T10:05:00.000Z",
          proposedBy: "role foreman (claude-code/sonnet)",
        },
        criteriaProposal: {
          criteria: [{ id: "AC1", text: "The limit is 200" }],
          by: "role foreman (claude-code/sonnet)",
          role: "foreman",
          stage: "criteria",
          gate: "criteria",
          approve: ["approve"],
          waiting: false,
        },
        criteriaHistory: [
          {
            id: "AC1",
            text: "The limit is 200",
            removed: false,
            steps: [
              {
                what: "proposed",
                text: "The limit is 200",
                by: "role foreman",
              },
              { what: "approved", gate: "criteria", by: "foreman (delegate)" },
            ],
          },
          {
            id: "AC2",
            text: "The page says so",
            removed: true,
            steps: [
              { what: "proposed", text: "The page says so" },
              { what: "removed", gate: "criteria" },
            ],
          },
        ],
      },
      record,
    );
    const answer = evidenceOf(record, []);
    expect(answer.criteriaFrom).toBe("answer");
    expect(answer.change).toEqual({
      gate: "criteria",
      by: "foreman (delegate)",
      at: "2026-12-01T10:05:00.000Z",
      proposedBy: "role foreman (claude-code/sonnet)",
    });
    // Field by field: what the page does not read (the role, the approving answers) is not sent.
    expect(answer.proposal).toEqual({
      criteria: [{ id: "AC1", text: "The limit is 200" }],
      by: "role foreman (claude-code/sonnet)",
      stage: "criteria",
      gate: "criteria",
      waiting: false,
    });
    expect(answer.history.map(({ id, removed }) => [id, removed])).toEqual([
      ["AC1", false],
      ["AC2", true],
    ]);
    expect(answer.history[1]?.steps.at(-1)).toEqual({
      what: "removed",
      gate: "criteria",
    });
  });

  it("has no story for a task whose criteria came with its request", () => {
    const record: EvidenceRecord = { changed: false };
    criteriaStory({}, record);
    const answer = evidenceOf(record, []);
    expect(answer.history).toEqual([]);
    expect(answer.change).toBeUndefined();
    expect(answer.proposal).toBeUndefined();
  });
});
