/**
 * The test plan of a description, built by the runtime from its own log and from nothing an agent
 * says (docs/delivery.md): one line per check it ran on the delivered commit and one per criterion
 * of the approved proof plan, and a box ticked only where the log holds a passing result on that
 * commit.
 */
import { describe, expect, it } from "vitest";
import { testPlan, type LogEvent } from "../../src/deliver/test-plan.js";

const DELIVERED = "a".repeat(40);
const EARLIER = "b".repeat(40);

/** A `check.ran` of a stage visit, as the log holds it. */
function checkRan(
  stage: string,
  name: string,
  passed: boolean,
  visit = 1,
  checkedCommit?: string,
): LogEvent {
  return {
    type: "check.ran",
    stage,
    payload: {
      visit,
      checkedCommit,
      attempt: 1,
      name,
      command: `npm run ${name}`,
      passed,
      exitCode: passed ? 0 : 1,
      timedOut: false,
      durationMs: 1,
      output: { text: "" },
    },
  };
}

function committed(stage: string, commit: string, visit = 1): LogEvent {
  return {
    type: "workspace.committed",
    stage,
    payload: {
      visit,
      repository: "github:example/demo-app",
      dir: ".",
      commit,
      paths: ["greet.js"],
      pathCount: 1,
    },
  };
}

/** A plan of one criterion, recorded and approved, and the evidence the runtime collected. */
function proof(
  status: string,
  over: { headCommit?: string | null; reason?: string } = {},
): LogEvent[] {
  const planDigest = "d".repeat(64);
  return [
    {
      type: "proof.plan.recorded",
      stage: "plan",
      payload: {
        visit: 1,
        planDigest,
        gate: "approve-plan",
        approve: ["approve"],
        plan: {
          criteria: [
            {
              id: "c1",
              text: "greet(name) returns a greeting",
              proof: { type: "command", run: "node --test" },
            },
          ],
        },
        unproven: [],
        commands: ["node --test"],
      },
    },
    {
      type: "proof.plan.approved",
      payload: {
        planDigest,
        planStage: "plan",
        planVisit: 1,
        gateId: "g1",
        gate: "approve-plan",
        choice: "approve",
        by: "person",
      },
    },
    {
      type: "proof.evidence.collected",
      stage: "implement",
      payload: {
        visit: 1,
        attempt: 1,
        planDigest,
        criterion: "c1",
        text: "greet(name) returns a greeting",
        type: "command",
        status,
        reason: over.reason ?? "it passed",
        repository: "example/demo-app",
        baseCommit: EARLIER,
        headCommit: over.headCommit === undefined ? DELIVERED : over.headCommit,
        runs: [
          {
            label: "head",
            command: "node --test",
            commit: DELIVERED,
            exitCode: 0,
            timedOut: false,
            durationMs: 1,
            output: { text: "" },
          },
        ],
        files: [],
      },
    },
  ];
}

describe("the check lines of a test plan", () => {
  it("are the checks that ran on the delivered commit, ticked when they passed", () => {
    const lines = testPlan(
      [checkRan("implement", "tests", true), committed("implement", DELIVERED)],
      DELIVERED,
    );
    expect(lines).toEqual([
      { done: true, text: "check tests: `npm run tests` — passed, exit 0" },
    ]);
  });

  it("uses the candidate recorded by a delivery check even when the worker committed", () => {
    const events = [
      committed("implement", EARLIER),
      checkRan("deliver", "gate", true, 1, DELIVERED),
    ];
    expect(testPlan(events, EARLIER)).toEqual([]);
    expect(testPlan(events, DELIVERED)).toEqual([
      { done: true, text: "check gate: `npm run gate` — passed, exit 0" },
    ]);
  });
  it("leave out a check that ran on another commit", () => {
    const lines = testPlan(
      [
        checkRan("implement", "tests", true),
        committed("implement", EARLIER),
        checkRan("fix", "tests", true, 2),
        committed("fix", DELIVERED, 2),
      ],
      DELIVERED,
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]?.done).toBe(true);
  });

  // A stage that commits nothing (a review, a delivering stage) leaves the worktree where it was.
  it("belong to the last commit before them when their stage committed nothing", () => {
    const lines = testPlan(
      [committed("implement", DELIVERED), checkRan("deliver", "lint", false)],
      DELIVERED,
    );
    expect(lines).toEqual([
      { done: false, text: "check lint: `npm run lint` — failed, exit 1" },
    ]);
  });

  it("keep the latest result of a check that ran more than once", () => {
    const lines = testPlan(
      [
        checkRan("implement", "tests", false),
        checkRan("implement", "tests", true),
        committed("implement", DELIVERED),
      ],
      DELIVERED,
    );
    expect(lines).toEqual([
      { done: true, text: "check tests: `npm run tests` — passed, exit 0" },
    ]);
  });
});

describe("the criteria of a test plan", () => {
  it("are ticked with how they were proven on the delivered commit", () => {
    const lines = testPlan(proof("passed"), DELIVERED);
    expect(lines).toEqual([
      {
        done: true,
        text: "c1 greet(name) returns a greeting — proven by `node --test`",
      },
    ]);
  });

  it("say which of failed, unproven and left for a person a criterion is", () => {
    const failed = testPlan(
      proof("failed", { reason: "the command exited 1" }),
      DELIVERED,
    );
    expect(failed[0]).toEqual({
      done: false,
      text: "c1 greet(name) returns a greeting — failed: the command exited 1",
    });
    const human = testPlan(
      proof("needs_human", { reason: "a person must check this criterion" }),
      DELIVERED,
    );
    expect(human[0]?.text).toContain(
      "— left for a person: a person must check",
    );
    const unproven = testPlan(
      proof("unproven", { reason: "the plan gives no proof method" }),
      DELIVERED,
    );
    expect(unproven[0]?.text).toContain(
      "— unproven: the plan gives no proof method",
    );
    expect([failed[0], human[0], unproven[0]].map((l) => l?.done)).toEqual([
      false,
      false,
      false,
    ]);
  });

  it("keep an empty box for a criterion proven on another commit", () => {
    const lines = testPlan(proof("passed", { headCommit: EARLIER }), DELIVERED);
    expect(lines[0]?.done).toBe(false);
    expect(lines[0]?.text).toContain("unproven on the delivered commit");
    expect(lines[0]?.text).toContain(EARLIER.slice(0, 12));
  });

  // A factory without a proof plan gets the lines of its checks only.
  it("are none when the log holds no approved plan", () => {
    const unapproved = proof("passed").filter(
      (event) => event.type !== "proof.plan.approved",
    );
    const lines = testPlan(
      [
        ...unapproved,
        checkRan("implement", "tests", true),
        committed("implement", DELIVERED),
      ],
      DELIVERED,
    );
    expect(lines.map((l) => l.text)).toEqual([
      "check tests: `npm run tests` — passed, exit 0",
    ]);
  });
});
