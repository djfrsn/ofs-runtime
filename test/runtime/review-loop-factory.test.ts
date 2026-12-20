/**
 * `examples/review-loop-factory` end to end with the scripted agent, a fake `gh` and a local bare
 * repository as the remote (docs/review-loop.md): the pull request is opened, the wait asks
 * GitHub until a review is in, a person approves the fix plan, the fix is proven at the level that
 * plan named, the same pull request is updated, and the approval ends the task. Every edge is
 * decided by code, by an output or by a gate's answer: no foreman turn chooses one.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import {
  COMMENTS,
  EXAMPLE,
  logOf,
  outputsOf,
  PR_NUMBER,
  PR_URL,
  setupLoop,
  type LoopSetup,
} from "../helpers/review-loop.js";
import { cli, gateIdFrom, present, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp();

/** The stages a task entered, in order. */
function visits(events: readonly OfsEvent[]): string[] {
  return events.flatMap((e) =>
    e.type === "visit.counted" && e.stage !== undefined ? [e.stage] : [],
  );
}

/** How each edge of the task was chosen, in order: `code`, `output` or `worker`. */
function edges(events: readonly OfsEvent[]): string[] {
  return events.flatMap((e) =>
    e.type === "edge.chosen" ? [`${e.payload.how} ${e.payload.to}`] : [],
  );
}

/** The arguments of each `gh` call, as the first words name it. */
function ghCalls(s: LoopSetup): string[] {
  return s.gh.calls().map((c) => {
    const fields = c.args[4];
    return c.args[1] === "view"
      ? `pr view ${String(fields)}`
      : `${String(c.args[0])} ${String(c.args[1])}`;
  });
}

describe("examples/review-loop-factory", () => {
  it("validates", async () => {
    const r = await cli(["validate", EXAMPLE], { home: temp("home") });
    expect(r.err).toBe("");
    expect(r.code).toBe(0);
  });

  it("waits for the review, plans the fix, fixes it, updates the same pull request and ends on the approval", async () => {
    const s = await setupLoop(temp);
    let taskId = "";
    try {
      const run = await cli(["run", "Add a greeting."], s.opts);
      taskId = taskIdFrom(run.out);
      // The first round stops at the plan gate: a person approves what the fix is checked at.
      expect(run.out).toContain("gate approve-plan");
      const gate = gateIdFrom(run.out);
      expect(run.out).toContain("Approve the fix plan?");
      // The gate shows the plan the person approves, with every command the runtime will run.
      expect(run.out).toContain("node --test greet.test.mjs");

      const answered = await cli(["answer", gate, "approve"], s.opts);
      expect(answered.out, answered.err).toContain(`task ${taskId} completed`);
    } finally {
      s.clock.stop();
    }

    const events = logOf(s.home, s.factory, taskId);
    expectLoopRan(events);
    expectWaitAskedUntilAnswered(events);
    expectPlanReadTheComments(s);
    expectOnePullRequestUpdated(s, events);
    expectApprovedPlanProven(events);
    expectDescriptionOfTheUpdate(s);

    // The task's rows and its log say the same thing.
    const verified = await cli(["verify", taskId], s.opts);
    expect(verified.out, verified.err).toContain("consistent");
    expect(verified.code).toBe(0);
    // A whole loop: two deliveries with git and the fake `gh`, a wait that runs its command
    // three times, and the runtime's proof of the approved plan in clean checkouts. The limit
    // is there to find a test that hangs, not to measure that (see vitest.config.ts).
  }, 120_000);
});

/**
 * The loop as it ran: one round of changes requested, then the approval ends the task — and every
 * edge was decided by the runtime, a single edge in code and the rest by an output or by the
 * gate's answer. No edge turn was made at all.
 */
function expectLoopRan(events: readonly OfsEvent[]): void {
  expect(visits(events)).toEqual([
    "implement",
    "deliver",
    "wait_for_review",
    "plan_fix",
    "fix",
    "deliver",
    "wait_for_review",
  ]);
  expect(edges(events)).toEqual([
    "code implement",
    "code deliver",
    "code wait_for_review",
    "output plan_fix",
    "output fix",
    "code deliver",
    "code wait_for_review",
    "output end",
  ]);
  expect(
    events.some(
      (e) => e.type === "turn.completed" && e.payload.kind === "edge",
    ),
  ).toBe(false);
}

/** The wait: two runs in its first visit (one that asked for another), one in its second. */
function expectWaitAskedUntilAnswered(events: readonly OfsEvent[]): void {
  const waits = events.filter((e) => e.stage === "wait_for_review");
  expect(waits.filter((e) => e.type === "command.started")).toHaveLength(3);
  expect(
    waits.filter((e) => e.type === "command.retry_scheduled"),
  ).toHaveLength(1);
  expect(waits.filter((e) => e.type === "session.started")).toHaveLength(0);
  // What it ended each visit with: the review state and the comments the next stage reads.
  const first = waits.filter((e) => e.type === "output.accepted")[0];
  expect(
    first?.type === "output.accepted" ? first.payload.outputs : null,
  ).toEqual({ state: "changes_requested", comments: COMMENTS });
  expect(outputsOf(events, "wait_for_review")).toEqual({
    state: "approved",
    comments: "",
  });
}

/** The comments are in the prompt of the planning stage's turn, as an earlier stage's outputs. */
function expectPlanReadTheComments(s: LoopSetup): void {
  const plan = present(
    s.turns().find((t) => t.meta.stage === "plan_fix"),
    "the turn of the planning stage",
  );
  expect(plan.prompt).toContain(COMMENTS);
  expect(plan.readOnly).toBe(true);
}

/** One pull request: opened once and updated by the second delivery, never opened twice. */
function expectOnePullRequestUpdated(
  s: LoopSetup,
  events: readonly OfsEvent[],
): void {
  // The address of the pull request reached the command from the delivering stage's outputs.
  expect(outputsOf(events, "deliver")).toMatchObject({
    pullRequestUrl: PR_URL,
    pullRequestNumber: PR_NUMBER,
  });
  expect(ghCalls(s)).toEqual([
    "pr list",
    "pr create",
    "pr view state,reviewDecision",
    "pr view state,reviewDecision",
    "pr view reviewDecision,reviews",
    "pr list",
    "pr edit",
    "pr view state,reviewDecision",
    "pr view reviewDecision,reviews",
  ]);
  expect(
    events.flatMap((e) =>
      e.type === "deliver.pull_request"
        ? [[e.payload.action, e.payload.number]]
        : [],
    ),
  ).toEqual([
    ["opened", PR_NUMBER],
    ["updated", PR_NUMBER],
  ]);
  expect(events.some((e) => e.type === "deliver.failed")).toBe(false);
  // The update pushed the fix: the second delivery's commit is not the first one's.
  const pushes = events.flatMap((e) =>
    e.type === "deliver.pushed" ? [e.payload.commit] : [],
  );
  expect(pushes).toHaveLength(2);
  expect(pushes[0]).not.toBe(pushes[1]);
}

/**
 * The validation level is the one the gate approved, and no stage after it decided it again: the
 * criteria the runtime proved are the approved plan's, with the proof type that plan named — not
 * the `human` level the fix stage claimed for the same criterion.
 */
function expectApprovedPlanProven(events: readonly OfsEvent[]): void {
  expect(
    events.flatMap((e) =>
      e.type === "proof.evidence.collected"
        ? [
            {
              criterion: e.payload.criterion,
              type: e.payload.type,
              status: e.payload.status,
              commands: e.payload.runs.map((r) => r.command),
            },
          ]
        : [],
    ),
  ).toMatchObject([
    {
      criterion: "c1",
      type: "test",
      status: "passed",
      commands: ["node --test greet.test.mjs", "node --test greet.test.mjs"],
    },
    { criterion: "c2", type: "human", status: "needs_human" },
  ]);
  // One plan, approved once, and the digest proven is the digest that was approved.
  const approved = events.flatMap((e) =>
    e.type === "proof.plan.approved" ? [e.payload.planDigest] : [],
  );
  expect(approved).toHaveLength(1);
  expect(
    events.flatMap((e) =>
      e.type === "proof.evidence.collected" ? [e.payload.planDigest] : [],
    ),
  ).toEqual([approved[0], approved[0]]);
  // What the fix stage said about its own level and results was recorded as ignored.
  const ignored = present(
    events.find((e) => e.type === "proof.agent_evidence.ignored"),
    "proof.agent_evidence.ignored",
  );
  expect(ignored.stage).toBe("fix");
  expect(
    ignored.type === "proof.agent_evidence.ignored" ? ignored.payload.keys : [],
  ).toContain("outputs.x-proof-results");
}

/**
 * The description of the update holds the criteria of the approved plan, ticked where the runtime
 * proved them and left open where a person has to read the diff.
 */
function expectDescriptionOfTheUpdate(s: LoopSetup): void {
  const edit = present(
    s.gh.calls().find((c) => c.args[1] === "edit"),
    "the gh pr edit call",
  );
  const body = readFileSync(
    present(edit.args[edit.args.indexOf("--body-file") + 1], "the body file"),
    "utf8",
  );
  expect(body).toContain(
    "- [x] c1 greet('') greets the reader instead of nobody — proven by `node --test greet.test.mjs`",
  );
  expect(body).toContain(
    "- [ ] c2 the new message reads well — left for a person",
  );
}
