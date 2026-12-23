/** What the visits of a task did, as the page of a task reads it (`src/ui/server/api/course.ts`). */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { VisitEvent } from "../../src/numbers/index.js";
import { foldCourse } from "../../src/ui/server/api/course.js";
import type {
  CourseVisitView,
  TaskCourseResponse,
} from "../../src/ui/server/api/course-types.js";
import type { TaskResponse } from "../../src/ui/server/api-types.js";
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

/** The fold over `events`, each at the sequence number of its place, counted from 1. */
function fold(events: readonly VisitEvent[]): CourseVisitView[] {
  const visits: CourseVisitView[] = [];
  for (const [index, one] of events.entries())
    foldCourse(visits, one, index + 1);
  return visits;
}

const PULL_REQUEST = "https://github.com/acme/shop/pull/7";
const STACK = ["https://github.com/acme/shop/pull/6", PULL_REQUEST];
const POSTED = {
  url: `${PULL_REQUEST}#pullrequestreview-1`,
  event: "APPROVE",
  comments: 0,
  inBody: 1,
};

describe("the delivery of a visit", () => {
  it("gives a delivery its syncs, its push and its pull request", () => {
    const [deliver] = fold([
      event(0, "stage.started", "deliver", { visit: 1 }),
      event(1, "deliver.started", "deliver", {
        repository: "acme/shop",
        branch: "ofs/t-1",
        base: "main",
      }),
      event(2, "deliver.synced", "deliver", {
        outcome: "conflict",
        base: "main",
        head: "aaa",
        target: "bbb",
        conflicts: ["src/a.ts", "src/b.ts"],
        conflictCount: 2,
        reason: "git could not merge 2 files",
        durationMs: 900,
      }),
      event(3, "deliver.synced", "deliver", {
        outcome: "merged",
        head: "ccc",
        target: "bbb",
        merged: "ddd",
        overlap: ["src/c.ts"],
        durationMs: 700,
      }),
      event(4, "deliver.pushed", "deliver", {
        repository: "acme/shop",
        branch: "ofs/t-1",
        commit: "ddd",
      }),
      event(5, "deliver.pull_request", "deliver", {
        action: "opened",
        url: PULL_REQUEST,
        number: 7,
        base: "main",
        head: "ofs/t-1",
        commit: "ddd",
        draft: true,
      }),
      event(6, "deliver.stack_linked", "deliver", { urls: STACK }),
      event(7, "deliver.artifact_published", "deliver", {
        name: "evidence",
        kind: "evidence",
        result: "created",
      }),
      event(8, "deliver.artifact_skipped", "deliver", {
        name: "design",
        kind: "document",
        cause: "too-large",
        reason: "the document is larger than the pull request takes",
      }),
    ]);
    expect(deliver).toEqual({
      n: 1,
      stage: "deliver",
      visit: 1,
      seq: 1,
      startedAt: at(0),
      delivery: {
        repository: "acme/shop",
        branch: "ofs/t-1",
        base: "main",
        syncs: [
          {
            at: at(2),
            outcome: "conflict",
            base: "main",
            head: "aaa",
            target: "bbb",
            conflicts: ["src/a.ts", "src/b.ts"],
            conflictCount: 2,
            overlapCount: 0,
            reason: "git could not merge 2 files",
            durationMs: 900,
          },
          {
            at: at(3),
            outcome: "merged",
            head: "ccc",
            target: "bbb",
            merged: "ddd",
            conflicts: [],
            conflictCount: 0,
            overlapCount: 1,
            durationMs: 700,
          },
        ],
        pushed: { at: at(4), branch: "ofs/t-1", commit: "ddd" },
        pullRequest: {
          at: at(5),
          action: "opened",
          url: PULL_REQUEST,
          number: 7,
          base: "main",
          head: "ofs/t-1",
          commit: "ddd",
          draft: true,
        },
        stack: STACK,
        artifacts: [
          { name: "evidence", kind: "evidence", published: true },
          {
            name: "design",
            kind: "document",
            published: false,
            reason: "the document is larger than the pull request takes",
          },
        ],
      },
    });
  });

  it("says why a delivery failed, until another attempt of the visit begins", () => {
    const failed = [
      event(0, "stage.started", "deliver", { visit: 1 }),
      event(1, "deliver.started", "deliver", { branch: "ofs/t-1" }),
      event(2, "deliver.failed", "deliver", {
        cause: "not-signed-in",
        reason: "gh is not signed in to github.com",
      }),
    ];
    expect(fold(failed)[0]?.delivery).toEqual({
      branch: "ofs/t-1",
      syncs: [],
      artifacts: [],
      failed: {
        at: at(2),
        cause: "not-signed-in",
        reason: "gh is not signed in to github.com",
      },
    });
    const again = fold([
      ...failed,
      event(3, "deliver.started", "deliver", { branch: "ofs/t-1" }),
    ]);
    expect(again[0]?.delivery?.failed).toBeUndefined();
  });
});

describe("the review of a visit", () => {
  it("counts the reviews of a stage, a skipped one too, and gives each its findings and answers", () => {
    const visits = fold([
      event(0, "stage.started", "implement", { visit: 1 }),
      event(1, "output.accepted", "implement", {
        visit: 1,
        outputs: { summary: "done" },
      }),
      event(2, "stage.started", "review", { visit: 1 }),
      event(3, "risk.computed", "review", {
        visit: 1,
        tier: "high",
        reasons: ["src/exec/store.ts matches a high-risk path"],
      }),
      event(4, "review.assigned", "review", {
        visit: 1,
        role: "reviewer",
        adapter: "codex",
        model: "gpt-terra",
        independence: "different-family",
        escalated: true,
      }),
      event(5, "output.accepted", "review", {
        visit: 1,
        outputs: {
          verdict: "changes_requested",
          verdictCorrected: true,
          criteria: [
            { id: "C1", met: true, evidence: "test/a.test.ts:12" },
            { id: "C2", met: false },
            { id: 3, met: true },
          ],
          findings: [
            {
              file: "src/a.ts",
              line: 40,
              severity: "high",
              description: "the limit is read after it is used",
              blocks: "C2",
            },
            "not a finding",
          ],
        },
      }),
      event(6, "review.post_failed", "review", {
        cause: "gh-failed",
        reason: "gh could not create the review",
      }),
      event(7, "stage.started", "implement", { visit: 2 }),
      event(8, "stage.started", "review", { visit: 2 }),
      event(9, "risk.computed", "review", { tier: "medium", reasons: [] }),
      event(10, "review.assigned", "review", {
        adapter: "claude-code",
        model: "sonnet",
      }),
      event(11, "output.accepted", "review", {
        visit: 2,
        outputs: {
          verdict: "approved",
          criteria: [{ id: "C2", met: true, evidence: "src/a.ts:38" }],
          findings: [],
        },
      }),
      event(12, "review.posted", "review", { ...POSTED, reviewId: 1 }),
      event(13, "stage.started", "review", { visit: 3 }),
      event(14, "risk.computed", "review", { tier: "low", reasons: ["docs"] }),
      event(15, "review.skipped", "review", {
        tier: "low",
        reason: "only documents changed",
      }),
      event(16, "output.accepted", "review", {
        visit: 3,
        outputs: { verdict: "approved", skipped: true, findings: [] },
      }),
    ]);
    expect(visits.map((v) => [v.n, v.stage, v.review?.round])).toEqual([
      [1, "implement", undefined],
      [2, "review", 1],
      [3, "implement", undefined],
      [4, "review", 2],
      [5, "review", 3],
    ]);
    expect(itemAt(visits, 1).review).toEqual({
      round: 1,
      tier: "high",
      tierReasons: ["src/exec/store.ts matches a high-risk path"],
      reviewer: {
        adapter: "codex",
        model: "gpt-terra",
        role: "reviewer",
        independence: "different-family",
        escalated: true,
      },
      verdict: "changes_requested",
      corrected: true,
      criteria: [
        { id: "C1", met: true, evidence: "test/a.test.ts:12" },
        { id: "C2", met: false, evidence: "" },
      ],
      findings: [
        {
          file: "src/a.ts",
          line: 40,
          severity: "high",
          description: "the limit is read after it is used",
          blocks: "C2",
        },
      ],
      postFailed: {
        cause: "gh-failed",
        reason: "gh could not create the review",
      },
    });
    expect(itemAt(visits, 3).review).toMatchObject({
      round: 2,
      verdict: "approved",
      posted: POSTED,
    });
    expect(itemAt(visits, 4).review).toEqual({
      round: 3,
      tier: "low",
      tierReasons: ["docs"],
      skipped: "only documents changed",
      verdict: "approved",
      criteria: [],
      findings: [],
    });
  });
});

describe("the command of a visit", () => {
  it("gives a command its runs, and what it waits for until the next run begins", () => {
    const retry = (minute: number, run: number) => [
      event(minute, "command.started", "land", {
        command: "scripts/land.sh",
        cwd: "repo",
        outputsFile: "outputs/land-1.json",
        run,
      }),
      event(minute + 1, "command.ended", "land", {
        exitCode: 75,
        timedOut: false,
        durationMs: 1200,
        result: "retry",
        run,
      }),
      event(minute + 1, "command.retry_scheduled", "land", {
        intervalSeconds: 60,
        dueAt: at(minute + 2),
        firstStartedAt: at(1),
        maxRuns: 30,
        timeoutSeconds: 3600,
        note: "landing: in the merge queue",
      }),
    ];
    const waiting = [
      event(0, "stage.started", "land", { visit: 1 }),
      ...retry(1, 1),
      ...retry(3, 2),
      ...retry(5, 3),
    ];
    const still = itemAt(fold(waiting), 0).command;
    expect(still?.runs.map((r) => [r.run, r.result])).toEqual([
      [1, "retry"],
      [2, "retry"],
      [3, "retry"],
    ]);
    expect(still?.wait).toEqual({
      at: at(6),
      intervalSeconds: 60,
      dueAt: at(7),
      firstStartedAt: at(1),
      maxRuns: 30,
      timeoutSeconds: 3600,
      note: "landing: in the merge queue",
    });

    const landed = itemAt(
      fold([
        ...waiting,
        event(7, "command.started", "land", {
          command: "scripts/land.sh",
          run: 4,
        }),
        event(8, "command.ended", "land", {
          exitCode: 0,
          timedOut: false,
          durationMs: 800,
          result: "success",
          run: 4,
        }),
      ]),
      0,
    ).command;
    expect(landed?.command).toBe("scripts/land.sh");
    expect(landed?.wait).toBeUndefined();
    expect(landed?.runs.at(-1)).toEqual({
      run: 4,
      startedAt: at(7),
      endedAt: at(8),
      exitCode: 0,
      result: "success",
      timedOut: false,
      durationMs: 800,
      event: "e-8",
    });
    // Where the command ran and the file of its outputs are folders of the machine: not passed on.
    expect(JSON.stringify(landed)).not.toMatch(/cwd|outputsFile|outputs\/land/);
  });
});

describe("the visits of a course", () => {
  it("keeps n unique when a scope is entered again and its stages count from 1 again", () => {
    const visits = fold([
      event(0, "stage.started", "build", { visit: 1, kind: "scope" }),
      event(1, "stage.started", "land", { visit: 1 }),
      event(2, "command.started", "land", { command: "first", run: 1 }),
      event(3, "stage.started", "build", { visit: 2, kind: "scope" }),
      event(4, "stage.started", "land", { visit: 1 }),
      event(5, "command.started", "land", { command: "second", run: 1 }),
    ]);
    expect(visits.map((v) => [v.n, v.stage, v.visit, v.seq])).toEqual([
      [1, "build", 1, 1],
      [2, "land", 1, 2],
      [3, "build", 2, 4],
      [4, "land", 1, 5],
    ]);
    expect(visits.map((v) => v.command?.command)).toEqual([
      undefined,
      "first",
      undefined,
      "second",
    ]);
  });

  it("reads a payload of another shape as far as it can, and skips what it cannot place", () => {
    const visits = fold([
      event(0, "deliver.started", "deliver", { branch: "before any visit" }),
      { type: "stage.started", time: at(1), payload: { visit: 1 } },
      event(2, "stage.started", "deliver", "not a payload"),
      event(3, "deliver.synced", "deliver", { outcome: "rebased" }),
      event(4, "deliver.pull_request", "deliver", { action: "opened" }),
      event(5, "deliver.pushed", "deliver", { branch: 7 }),
      event(6, "output.accepted", "deliver", { outputs: { verdict: "maybe" } }),
      event(7, "deploy.announced", "deliver", { anything: true }),
    ]);
    expect(visits).toEqual([
      {
        n: 1,
        stage: "deliver",
        visit: 1,
        seq: 3,
        startedAt: at(2),
        delivery: { syncs: [], artifacts: [] },
      },
    ]);
  });
});

describe("GET /api/task/<id>/course", () => {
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

  it("numbers the visits as the task's own answer lists them, each at its stage.started", async () => {
    let reviews = 0;
    for (const task of new Set(Object.values(fixture.manifest.tasks))) {
      const { visits } = await json<TaskCourseResponse>(
        port,
        `/api/task/${task}/course`,
      );
      const header = await json<TaskResponse>(port, `/api/task/${task}`);
      expect(visits.map((v) => [v.stage, v.visit, v.startedAt])).toEqual(
        header.task.stageVisits.map((v) => [v.stage, v.visit, v.startedAt]),
      );
      expect(visits.map((v) => v.n)).toEqual(visits.map((_, i) => i + 1));
      reviews += visits.filter((v) => v.review !== undefined).length;
    }
    // What this is about is in the fixture: a task a reviewer looked at.
    expect(reviews).toBeGreaterThan(0);
  });

  it("answers 400 for what is no task id, 404 for an unknown task, 405 for a POST", async () => {
    const task = idOf(fixture.manifest.tasks, "completed");
    expect((await http(port, "/api/task/nope/course")).status).toBe(400);
    expect((await http(port, "/api/task/t-zzzzzzzz/course")).status).toBe(404);
    const post = await http(port, `/api/task/${task}/course`, {
      method: "POST",
    });
    expect(post.status).toBe(405);
  });
});
