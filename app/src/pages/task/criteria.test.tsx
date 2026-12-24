/** The acceptance criteria of a task as the page says them, at each moment of the task's life. */
import { expect, test } from "vitest";
import { criteriaMoments, criteriaView } from "./criteria-view.ts";
import type { EvidenceData } from "./evidence-reads.ts";

const NOW = "2026-12-01T12:00:00.000Z";
const at = (minutes: number) =>
  new Date(Date.parse(NOW) - minutes * 60_000).toISOString();

const NOTHING: EvidenceData = {
  criteria: [],
  criteriaFrom: "none",
  plan: null,
  notProven: [],
  sheet: false,
  decisions: [],
  history: [],
};

const FOREMAN = "role foreman (claude-code/sonnet)";
const proposed = { what: "proposed", by: FOREMAN, at: at(58) };
const approved = {
  what: "approved",
  gate: "criteria",
  by: "foreman (delegate)",
  at: at(56),
};
const offer = {
  criteria: [
    { id: "AC1", text: "The limit is 200" },
    { id: "AC2", text: "The page says so" },
  ],
  by: FOREMAN,
  stage: "criteria",
  at: at(58),
  gate: "criteria",
  waiting: true,
};

test("a list that waits at its gate is shown as proposed, and not as in force", () => {
  const evidence: EvidenceData = { ...NOTHING, proposal: offer };
  const view = criteriaView(evidence, NOW);
  expect(view.rows.map(({ id, mark }) => [id, mark])).toEqual([
    ["AC1", "proposed"],
    ["AC2", "proposed"],
  ]);
  expect(view.tally).toBe(
    "2 proposed, not in force until gate criteria is answered",
  );
  expect(view.tone).toBe("wait");
  expect(view.source).toBe(`Proposed by ${FOREMAN} · 58m ago`);
  expect(criteriaMoments(evidence, at(62)).map(({ text }) => text)).toEqual([
    "Proposed 2 acceptance criteria",
  ]);
});

test("a worker that could propose none says why", () => {
  const view = criteriaView(
    {
      ...NOTHING,
      proposal: { ...offer, criteria: [], problem: "it returned no list" },
    },
    NOW,
  );
  expect(view.rows).toEqual([]);
  expect(view.none).toBe("No criteria could be proposed: it returned no list");
});

test("a task without criteria says so", () => {
  expect(criteriaView(NOTHING, NOW).none).toBe(
    "This task has no acceptance criteria.",
  );
  expect(criteriaMoments(NOTHING, at(62))).toEqual([]);
});

const inForce: EvidenceData = {
  ...NOTHING,
  criteria: offer.criteria,
  criteriaFrom: "answer",
  change: {
    gate: "criteria",
    by: "foreman (delegate)",
    at: at(56),
    proposedBy: FOREMAN,
  },
  proposal: { ...offer, waiting: false },
  history: offer.criteria.map((one) => ({
    ...one,
    removed: false,
    steps: [proposed, approved],
  })),
};

test("approved at its gate, the list is in force and says who proposed and who approved", () => {
  const view = criteriaView(inForce, NOW);
  expect(view.source).toBe(
    `Proposed by ${FOREMAN} · approved at gate criteria by foreman (delegate) · 56m ago`,
  );
  expect(view.tally).toBe("not reviewed yet");
  expect(view.rows.map(({ mark, under }) => [mark, under])).toEqual([
    ["open", []],
    ["open", []],
  ]);
  expect(criteriaMoments(inForce, at(62)).map(({ text }) => text)).toEqual([
    "Proposed 2 acceptance criteria",
    "Approved 2 acceptance criteria at gate criteria",
  ]);
});

test("after a review each says met or not with the evidence, and what an answer changed", () => {
  const change = { gate: "ship", by: "sam", at: at(6) };
  const evidence: EvidenceData = {
    ...inForce,
    criteria: [
      {
        id: "AC1",
        text: "The limit is 200",
        review: { met: true, evidence: "src/limit.ts:4" },
      },
      {
        id: "AC3",
        text: "The log says so",
        review: { met: false, evidence: "nothing writes it" },
      },
    ],
    review: {
      stage: "review",
      visit: 1,
      at: at(12),
      verdict: "changes_requested",
      adapter: undefined,
      model: undefined,
      skipped: false,
    },
    history: [
      {
        id: "AC1",
        text: "The limit is 200",
        removed: false,
        steps: [proposed, approved, { what: "changed", ...change }],
      },
      {
        id: "AC2",
        text: "The page says so",
        removed: true,
        steps: [proposed, approved, { what: "removed", ...change }],
      },
      {
        id: "AC3",
        text: "The log says so",
        removed: false,
        steps: [{ what: "added", ...change }],
      },
    ],
  };
  const view = criteriaView(evidence, NOW);
  expect(view.tally).toBe("1 of 2 met");
  expect(view.tone).toBe("fail");
  expect(view.rows).toEqual([
    {
      id: "AC1",
      text: "The limit is 200",
      mark: "met",
      under: ["Changed at gate ship by sam · 6m ago"],
      said: { words: "Met, says the review:", text: "src/limit.ts:4" },
      flag: undefined,
    },
    {
      id: "AC3",
      text: "The log says so",
      mark: "unmet",
      under: ["Added at gate ship by sam · 6m ago"],
      said: {
        words: "Not met, says the review:",
        text: "nothing writes it",
      },
      flag: undefined,
    },
    {
      id: "AC2",
      text: "The page says so",
      mark: "removed",
      under: ["Removed at gate ship by sam · 6m ago"],
    },
  ]);
  expect(criteriaMoments(evidence, at(62)).at(-1)?.text).toBe(
    "Criteria changed at gate ship: added 1, changed 1, removed 1",
  );
});

test("criteria given with the request stand where the task began, and a later answer ends their review", () => {
  const evidence: EvidenceData = {
    ...NOTHING,
    criteria: offer.criteria,
    criteriaFrom: "request",
    history: offer.criteria.map((one) => ({
      ...one,
      removed: false,
      steps: [{ what: "added", at: at(62) }],
    })),
  };
  expect(criteriaView(evidence, NOW).source).toBe("Given with the request");
  expect(criteriaView(evidence, NOW).rows[0]?.under).toEqual([]);
  expect(criteriaMoments(evidence, at(62))).toEqual([
    { id: "request", at: at(62), text: "Started with 2 acceptance criteria" },
  ]);
  const after = criteriaView(
    {
      ...evidence,
      review: {
        stage: "review",
        visit: 1,
        at: at(12),
        verdict: "approved",
        adapter: undefined,
        model: undefined,
        skipped: false,
      },
    },
    NOW,
  );
  expect(after.tally).toBe("not reviewed since they changed");
});

test("under a proof plan the list counts what is proven, and a changed test file is flagged", () => {
  const proof = {
    type: "test",
    status: "passed" as const,
    reason: "",
    repository: undefined,
    baseCommit: undefined,
    headCommit: undefined,
    runs: [],
    files: [],
    tamper: [{ file: "test/limit.test.ts", change: "modified" }],
  };
  const view = criteriaView(
    {
      ...NOTHING,
      criteria: [
        { id: "AC1", text: "The limit is 200", proof },
        {
          id: "AC2",
          text: "The page says so",
          proof: { ...proof, status: "not_collected", type: null, tamper: [] },
        },
      ],
      criteriaFrom: "plan",
      plan: {
        digest: "d1",
        stage: "plan",
        gate: "approve-plan",
        approved: true,
        approvedBy: undefined,
      },
    },
    NOW,
  );
  expect(view.tally).toBe("1 of 2 proven");
  expect(view.source).toBe("From the proof plan");
  expect(view.rows[0]).toMatchObject({
    mark: "met",
    under: ["Proven by the test"],
    flag: "flagged proof",
  });
  expect(view.rows[1]).toMatchObject({ mark: "open" });
});
