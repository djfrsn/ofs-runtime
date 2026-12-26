/**
 * This repository's own factory with the early checks as it ships them (`wait`): the branch is
 * pushed and a draft pull request opened before the review, and the task waits for the review
 * and for the forge's checks (docs/delivery.md). A local bare repository is the remote, a fake
 * `gh` the forge, the scripted agent plays the turns and the test moves the clock. What
 * `early.mjs` decides by itself is in `test/factory/early.test.ts`; with the early checks off the
 * factory runs in `own-factory.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { lastReview } from "../../src/ui/server/api/evidence.js";
import {
  FAILED_JOB,
  FAILED_LINE,
  red,
  redTwice,
} from "../factory/early-forge.js";
import { git, refsOf } from "../helpers/delivery.js";
import { present, useTemp } from "./helpers.js";
import {
  FINDING,
  GREEN,
  results,
  type Round,
  RUNNING,
  SEED,
  setup,
  stagesOf,
} from "./own-factory-early-setup.js";

const temp = useTemp("file");

const ROUND = [
  "implement",
  "early_checks",
  "early_started",
  "review",
  "early_result",
];

describe.concurrent("factory/ with the early checks", () => {
  it("opens a draft before the review, and sends the change back with the findings and the failed checks in one round, and an approved one when its checks failed", async () => {
    const s = await setup(temp, [
      { verdict: "changes_requested", forge: red },
      { forge: (commit) => redTwice(commit) },
      { forge: GREEN },
    ]);
    const task = await s.run();
    expect(task.status, task.why).toBe("waiting_gate");
    const events = s.events(task.id);
    expect(stagesOf(events)).toEqual([
      ...ROUND,
      ...ROUND,
      ...ROUND,
      "pages_changed",
      "deliver",
      "ship_note",
      "ship",
    ]);

    // Before each review the reviewed commit was on the remote, in one draft pull request.
    expect(s.seen).toHaveLength(3);
    for (const at of s.seen) {
      expect(at.pushed).toBe(at.commit);
      expect(at.creates).toHaveLength(1);
      expect(at.creates[0]).toContain("--draft");
    }
    expect(new Set(s.seen.map((at) => at.commit)).size).toBe(3);

    // The implementer was told what the review found, which job failed and what it printed, and
    // after the approval the failed job alone.
    expect(s.turnsOf("implement")).toBe(3);
    for (const text of [FINDING, FAILED_JOB, FAILED_LINE])
      expect(s.prompt(2)).toContain(text);
    expect(s.prompt(3)).not.toContain(FINDING);
    expect(s.prompt(3)).toContain(FAILED_JOB);
    expect(s.prompt(3)).toContain(FAILED_LINE);
    expect(results(events)).toMatchObject([
      {
        result: "implement",
        review: { verdict: "changes_requested" },
        checks: "red",
      },
      {
        result: "implement",
        review: { verdict: "approved", findings: [] },
        checks: "red",
      },
      { result: "deliver", checks: "green" },
    ]);

    // The control room still takes the review, with its answers, for the task's last review.
    expect(lastReview(events)).toMatchObject({
      view: { stage: "review", visit: 3, verdict: "approved" },
      answers: [{ id: "AC1", met: true }],
    });

    // Only the task's branch reached the remote.
    expect(git(s.remote, "rev-parse", "main")).toBe(s.main);
    expect(
      refsOf(s.remote).filter((ref) => !ref.startsWith("refs/heads/main ")),
    ).toEqual([expect.stringContaining(`refs/heads/ofs/${task.id} `)]);
  });

  it("waits for checks that still run, and goes on when they end green", async () => {
    const s = await setup(temp, [{ forge: RUNNING }]);
    const waiting = await s.run();
    expect(waiting.status, waiting.why).toBe("waiting_retry");
    const commit = present(s.seen[0], "a review").commit;
    expect(
      s
        .events(waiting.id)
        .flatMap((e) =>
          e.type === "command.retry_scheduled" ? [e.payload.note] : [],
        ),
    ).toEqual([
      `early checks: the required checks of ${commit.slice(0, 12)} have not ended`,
    ]);
    s.forge(GREEN(commit));
    s.clock.ahead += 60_000;
    const done = await s.run(waiting.id);
    expect(done.status, done.why).toBe("waiting_gate");
    expect(stagesOf(s.events(done.id))).toEqual([
      ...ROUND,
      "pages_changed",
      "deliver",
      "ship_note",
      "ship",
    ]);
  });

  it("goes on with the verdict alone when the limit has passed, and records it", async () => {
    const s = await setup(temp, [{ forge: RUNNING }]);
    // The visit starts more than the limit before the script looks.
    s.clock.ahead = -2 * 3_600_000;
    const task = await s.run();
    expect(task.status, task.why).toBe("waiting_gate");
    const events = s.events(task.id);
    expect(stagesOf(events)).toEqual([
      ...ROUND,
      "pages_changed",
      "deliver",
      "ship_note",
      "ship",
    ]);
    expect(results(events)).toMatchObject([
      {
        result: "deliver",
        checks: "unused",
        reason: expect.stringContaining("the checks were not waited for"),
      },
    ]);
  });
});

describe.concurrent("what else the early checks touch in factory/", () => {
  // A task that was open when the script came to main has a worktree without it.
  it("lets the review decide in a worktree without the script, whatever its verdict", async () => {
    const seed = Object.fromEntries(
      Object.entries(SEED).filter(([path]) => !path.endsWith("early.mjs")),
    );
    const s = await setup(
      temp,
      [{ verdict: "changes_requested", forge: GREEN }, { forge: GREEN }],
      { seed },
    );
    const task = await s.run();
    expect(task.status, task.why).toBe("waiting_gate");
    const without = {
      checks: "unused",
      reason: expect.stringContaining("no factory/land/early.mjs"),
    };
    expect(results(s.events(task.id))).toMatchObject([
      {
        ...without,
        result: "implement",
        review: {
          verdict: "changes_requested",
          findings: [{ description: FINDING }],
        },
      },
      {
        ...without,
        result: "deliver",
        review: { verdict: "approved", findings: [] },
      },
    ]);
  });

  // Two rounds in place of the six it ships: the gate is the same, and each round is a delivery.
  it("shows the review's findings at the gate of the visit limit", async () => {
    const refused: Round = { verdict: "changes_requested", forge: GREEN };
    const s = await setup(temp, [refused, refused], { maxVisits: 2 });
    const task = await s.run();
    expect(task.status, task.why).toBe("waiting_gate");
    const opened = s
      .events(task.id)
      .flatMap((e) => (e.type === "gate.opened" ? [e.payload] : []));
    expect(opened).toMatchObject([
      { gate: "visit-limit", visitLimit: { to: "implement" } },
    ]);
    expect(JSON.stringify(opened)).toContain(FINDING);
  });

  // docs/delivery.md says so: the early delivery follows `implement` with no review in between.
  it("refuses a task that is told to start at implement", async () => {
    const s = await setup(temp, []);
    const run = await s.cli(["run", "Add greet().", "--stage", "implement"]);
    expect(run.code).not.toBe(0);
    expect(run.out + run.err).toMatch(
      /reaches the delivering stage early_checks/,
    );
  });

  // The early delivery publishes the reworked commit before `deliver` comes to it, so a stage that
  // kept its words would deliver those of the version before (674).
  it("has the description written again after a rework", async () => {
    const s = await setup(temp, [{ forge: GREEN }, { forge: GREEN }]);
    const task = await s.run();
    await s.answer("rework");
    const again = await s.run(task.id);
    expect(again.status, again.why).toBe("waiting_gate");
    expect(s.turnsOf("deliver")).toBe(2);
  });
});
