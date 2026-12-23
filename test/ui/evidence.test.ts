/**
 * The criteria of a task with what its review and its proofs say of each, and the task's tables
 * compared with its log (`src/ui/server/api/evidence.ts`).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { VisitEvent } from "../../src/numbers/index.js";
import {
  criteriaStory,
  type EvidenceRecord,
  evidenceOf,
  lastReview,
} from "../../src/ui/server/api/evidence.js";
import type {
  TaskEvidenceResponse,
  TaskVerifyResponse,
} from "../../src/ui/server/api/evidence-types.js";
import {
  FIXTURE_HOOK_MS,
  http,
  idOf,
  itemAt,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";

const at = (minute: number) =>
  `2026-12-01T10:${String(minute).padStart(2, "0")}:00.000Z`;

const event = (
  minute: number,
  type: string,
  stage: string,
  payload: VisitEvent["payload"],
): VisitEvent => ({
  type,
  time: at(minute),
  stage,
  id: `e-${minute}`,
  payload,
});

const C1 = { id: "C1", text: "The limit is 600 a minute" };
const C2 = { id: "C2", text: "The page says so" };

const review = (
  minute: number,
  visit: number,
  outputs: VisitEvent["payload"],
): VisitEvent => ({
  ...event(minute, "output.accepted", "review", { visit, attempt: 1, outputs }),
  adapter: "codex",
  model: "gpt-terra",
});

const reviews = [
  event(0, "output.accepted", "implement", {
    visit: 1,
    outputs: { summary: "done" },
  }),
  review(1, 1, {
    verdict: "changes_requested",
    criteria: [
      { id: "C1", met: true, evidence: "src/limit.ts:4" },
      { id: "C2", met: false, evidence: "docs/limits.md says 500" },
    ],
    findings: [],
  }),
  review(2, 2, {
    verdict: "approved",
    criteria: [
      { id: "C1", met: true, evidence: "src/limit.ts:4" },
      { id: "C2", met: true, evidence: "docs/limits.md:12" },
      "not an answer",
    ],
    findings: [],
  }),
  event(3, "output.accepted", "report", { visit: 1, outputs: {} }),
];

describe("the last review of a task", () => {
  it("is the last accepted output with a verdict, with its answers per criterion", () => {
    expect(lastReview(reviews)).toEqual({
      view: {
        stage: "review",
        visit: 2,
        at: at(2),
        verdict: "approved",
        adapter: "codex",
        model: "gpt-terra",
        skipped: false,
      },
      answers: [
        { id: "C1", met: true, evidence: "src/limit.ts:4" },
        { id: "C2", met: true, evidence: "docs/limits.md:12" },
      ],
      criteriaReplaced: false,
    });
    expect(lastReview([itemAt(reviews, 0)])).toBeUndefined();
  });

  it("answers nothing per criterion when it was skipped, or made before reviews answered so", () => {
    const skipped = lastReview([
      ...reviews,
      review(4, 3, {
        verdict: "approved",
        skipped: true,
        criteria: [{ id: "C1", met: true }],
      }),
    ]);
    expect(skipped?.view).toMatchObject({ visit: 3, skipped: true });
    expect(skipped?.answers).toEqual([]);
    const old = lastReview([review(1, 1, { verdict: "approved" })]);
    expect(old?.answers).toEqual([]);
  });

  it("notes an answer at a gate that replaced the criteria after it, and none before it", () => {
    const answered = event(5, "gate.answered", "ship", {
      gate: "ship",
      by: "human",
      criteria: [{ id: "C3", text: "Another one" }],
    });
    expect(lastReview([...reviews, answered])?.criteriaReplaced).toBe(true);
    expect(lastReview([answered, ...reviews])?.criteriaReplaced).toBe(false);
    // An answer that carries no criteria replaces none.
    const plain = event(5, "gate.answered", "ship", { gate: "ship", by: "me" });
    expect(lastReview([...reviews, plain])?.criteriaReplaced).toBe(false);
  });
});

/** A task with a proof plan for C1 (a test) and C2 (no proof), evidence for C1 and a tamper flag. */
const proofs = (digest: string): VisitEvent[] => [
  event(10, "proof.plan.recorded", "plan", {
    visit: 1,
    planDigest: digest,
    gate: "approve-plan",
    approve: ["approve"],
    plan: {
      criteria: [
        { ...C1, proof: { type: "test", command: "npm test" } },
        { ...C2, proof: null },
      ],
    },
    unproven: ["C2"],
    commands: ["test: npm test"],
  }),
  event(11, "proof.plan.approved", "plan", {
    planDigest: digest,
    planStage: "plan",
    planVisit: 1,
    gateId: "g-1",
    gate: "approve-plan",
    choice: "approve",
    by: "human",
  }),
  // An earlier collection of the same criterion: the summary takes the later one.
  event(12, "proof.evidence.collected", "implement", {
    visit: 1,
    attempt: 1,
    planDigest: digest,
    criterion: "C1",
    type: "test",
    status: "failed",
    reason: "fails on the head commit",
    repository: "acme/shop",
    baseCommit: "b0",
    headCommit: "h1",
    runs: [],
    files: [],
  }),
  event(13, "proof.evidence.collected", "implement", {
    visit: 1,
    attempt: 2,
    planDigest: digest,
    criterion: "C1",
    text: C1.text,
    type: "test",
    status: "passed",
    reason: "fails on the base commit and passes on the head commit",
    repository: "acme/shop",
    baseCommit: "b0",
    headCommit: "h2",
    runs: [
      {
        label: "base",
        command: "npm test",
        commit: "b0",
        exitCode: 1,
        timedOut: false,
        durationMs: 900,
        output: { sha256: "a".repeat(64), size: 10, blob: "blobs/aaa" },
      },
      "not a run",
      {
        label: "head",
        command: "npm test",
        commit: "h2",
        exitCode: null,
        timedOut: true,
        durationMs: 1200,
        output: { sha256: "b".repeat(64), size: 10, blob: "blobs/bbb" },
      },
    ],
    files: [
      {
        path: "shots/limits.png",
        viewport: { width: 1280, height: 720 },
        sha256: "c".repeat(64),
        size: 2048,
        blob: `blobs/${"c".repeat(64)}`,
        mediaType: "image/png",
      },
      { path: 7 },
    ],
  }),
  event(13, "proof.tamper.flagged", "implement", {
    visit: 1,
    attempt: 2,
    criterion: "C1",
    repository: "acme/shop",
    file: "test/limit.test.ts",
    change: "modified",
    baseCommit: "b0",
    headCommit: "h2",
  }),
];

describe("the evidence of a task", () => {
  it("gives each criterion its review and its proof, with where a run's output is read", () => {
    const answer = evidenceOf({ criteria: [C1, C2], changed: false }, [
      ...reviews,
      ...proofs("d1"),
    ]);
    expect(answer.criteriaFrom).toBe("request");
    expect(answer.review).toMatchObject({ stage: "review", visit: 2 });
    expect(answer.plan).toEqual({
      digest: "d1",
      stage: "plan",
      gate: "approve-plan",
      approved: true,
      approvedBy: "human",
    });
    expect(answer.sheet).toBe(true);
    expect(answer.criteria).toEqual([
      {
        ...C1,
        review: { met: true, evidence: "src/limit.ts:4" },
        proof: {
          type: "test",
          status: "passed",
          reason: "fails on the base commit and passes on the head commit",
          repository: "acme/shop",
          baseCommit: "b0",
          headCommit: "h2",
          runs: [
            {
              label: "base",
              command: "npm test",
              commit: "b0",
              exitCode: 1,
              timedOut: false,
              durationMs: 900,
              output: { event: "e-13", path: "payload.runs.0.output" },
            },
            {
              label: "head",
              command: "npm test",
              commit: "h2",
              exitCode: null,
              timedOut: true,
              durationMs: 1200,
              // Its place in the event's own list, whatever else that list holds.
              output: { event: "e-13", path: "payload.runs.2.output" },
            },
          ],
          files: [
            {
              path: "shots/limits.png",
              mediaType: "image/png",
              size: 2048,
              viewport: { width: 1280, height: 720 },
            },
          ],
          tamper: [{ file: "test/limit.test.ts", change: "modified" }],
        },
      },
      {
        ...C2,
        review: { met: true, evidence: "docs/limits.md:12" },
        proof: {
          type: null,
          status: "unproven",
          reason: "the plan gives no proof method for this criterion",
          runs: [],
          files: [],
          tamper: [],
        },
      },
    ]);
    expect(answer.notProven).toEqual([
      "C2: no proof method; carried as unproven.",
      "C1: the task modified the existing test file test/limit.test.ts; check that the test still tests what it did.",
    ]);
    // No blob of the factory's folder is named.
    expect(JSON.stringify(answer)).not.toMatch(/blobs|sha256/);
  });

  it("takes the plan's criteria for a task that was given none, and says a plan nobody approved has no sheet", () => {
    const unapproved = proofs("d2").filter(
      (one) => one.type !== "proof.plan.approved",
    );
    const answer = evidenceOf({ changed: false }, unapproved);
    expect(answer.criteriaFrom).toBe("plan");
    expect(answer.criteria.map((c) => [c.id, c.text, c.review])).toEqual([
      ["C1", C1.text, undefined],
      ["C2", C2.text, undefined],
    ]);
    expect(answer.plan).toMatchObject({ digest: "d2", approved: false });
    expect(answer.sheet).toBe(false);
    expect(answer.review).toBeUndefined();
    expect(itemAt(answer.notProven, 0)).toMatch(/was not approved by a person/);
  });

  it("gives no review per criterion once an answer replaced the criteria, and no proof without a plan", () => {
    const answered = event(20, "gate.answered", "ship", {
      gate: "ship",
      by: "human",
      criteria: [C1],
    });
    const answer = evidenceOf(
      {
        criteria: [C1],
        changed: true,
        decisions: [
          {
            id: "D1",
            unclear: "which limit",
            chosen: "600",
            alternative: "500",
            stage: "implement",
            visit: 1,
          },
        ],
      },
      [...reviews, answered],
    );
    expect(answer).toEqual({
      criteria: [C1],
      criteriaFrom: "answer",
      review: expect.objectContaining({ visit: 2, verdict: "approved" }),
      plan: null,
      notProven: [],
      sheet: false,
      decisions: [
        {
          id: "D1",
          unclear: "which limit",
          chosen: "600",
          alternative: "500",
          stage: "implement",
          visit: 1,
        },
      ],
      history: [],
    });
    expect(evidenceOf({ changed: false }, [])).toEqual({
      criteria: [],
      criteriaFrom: "none",
      plan: null,
      notProven: [],
      sheet: false,
      decisions: [],
      history: [],
    });
  });
});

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

describe("the evidence routes", () => {
  let fixture: Fixture;
  let ui: Running;
  let port: number;

  beforeAll(async () => {
    fixture = await makeFixture();
    ui = await serve(fixture);
    port = ui.server.port;
  }, FIXTURE_HOOK_MS);

  afterAll(async () => {
    await ui?.close();
    fixture?.cleanup();
  });

  it("gives the criteria of a task with an approved plan: the proof and the review of each, and a sheet", async () => {
    const task = idOf(fixture.manifest.tasks, "proof");
    const answer = await json<TaskEvidenceResponse>(
      port,
      `/api/task/${task}/evidence`,
    );
    expect(answer.criteriaFrom).toBe("plan");
    expect(answer.plan).toMatchObject({ approved: true, approvedBy: "human" });
    expect(answer.review).toMatchObject({
      stage: "review",
      verdict: "approved",
      skipped: false,
    });
    expect(answer.criteria.length).toBeGreaterThan(1);
    for (const criterion of answer.criteria) {
      expect(criterion.review?.met, criterion.id).toBe(true);
      expect(criterion.proof, criterion.id).toBeDefined();
    }
    expect(answer.criteria.map((c) => c.proof?.status)).toEqual([
      "passed",
      "needs_human",
    ]);
    expect(answer.notProven).toHaveLength(1);
    // The sheet route answers exactly when the answer says so.
    expect(answer.sheet).toBe(true);
    expect((await http(port, `/api/task/${task}/sheet`)).status).toBe(200);
    // The output of a run is read where the answer says: the text route of the task serves it.
    const runs = itemAt(answer.criteria, 0).proof?.runs ?? [];
    expect(runs.map((run) => run.label)).toEqual(["base", "head"]);
    for (const run of runs) {
      const text = await http(
        port,
        `/api/task/${task}/text/${run.output.event}?path=${run.output.path}`,
      );
      expect(text.status, run.label).toBe(200);
      expect(text.headers["content-type"]).toMatch(/^text\/plain/);
    }
  });

  it("gives a task without a plan no plan, no proof and no sheet", async () => {
    const task = idOf(fixture.manifest.tasks, "completed");
    const answer = await json<TaskEvidenceResponse>(
      port,
      `/api/task/${task}/evidence`,
    );
    expect(answer).toEqual({
      criteria: [],
      criteriaFrom: "none",
      plan: null,
      notProven: [],
      sheet: false,
      decisions: [],
      history: [],
    });
    expect((await http(port, `/api/task/${task}/sheet`)).status).toBe(404);
    // A plan that still waits for its approval: the task has one, and no sheet yet.
    const waiting = idOf(fixture.manifest.tasks, "docsWaiting");
    const unapproved = await json<TaskEvidenceResponse>(
      port,
      `/api/task/${waiting}/evidence`,
    );
    expect(unapproved.plan).toMatchObject({ approved: false });
    expect(unapproved.sheet).toBe(false);
    expect((await http(port, `/api/task/${waiting}/sheet`)).status).toBe(404);
  });

  it("compares every task's tables with its log, and finds them the same", async () => {
    for (const task of new Set(Object.values(fixture.manifest.tasks))) {
      const answer = await json<TaskVerifyResponse>(
        port,
        `/api/task/${task}/verify`,
      );
      expect(answer, task).toEqual({
        checkedAt: fixture.manifest.now,
        events: expect.any(Number),
        consistent: true,
        differences: [],
      });
      expect(answer.events).toBeGreaterThan(0);
    }
  });

  it("answers 400 for what is no task id, 404 for an unknown task, 405 for a POST", async () => {
    const task = idOf(fixture.manifest.tasks, "proof");
    for (const route of ["evidence", "verify"]) {
      expect((await http(port, `/api/task/nope/${route}`)).status).toBe(400);
      expect((await http(port, `/api/task/t-zzzzzzzz/${route}`)).status).toBe(
        404,
      );
      const post = await http(port, `/api/task/${task}/${route}`, {
        method: "POST",
      });
      expect(post.status, route).toBe(405);
      expect(post.headers["allow"]).toBe("GET");
    }
  });
});
