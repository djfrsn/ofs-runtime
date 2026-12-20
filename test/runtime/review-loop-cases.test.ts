/**
 * The answers a person can give in the review loop of `examples/review-loop-factory`: at the plan
 * gate (revise, stop) and at the loop's visit limit (docs/review-loop.md). Deterministic: the
 * scripted agent, a fake `gh` and a local bare repository as the remote.
 *
 * What the plan gate fixes about the fix's validation level is in `review-loop-factory.test.ts`,
 * with the loop that runs it; the read-only stage itself is in `test/exec/read-only-stage.test.ts`.
 */
import { describe, expect, it } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { createsPr, editsPr, noPrThen } from "../helpers/fake-gh.js";
import {
  COMMENTS,
  logOf,
  PR_NUMBER,
  PR_URL,
  reviewLoopRules,
  reviewOutputs,
  reviewState,
  setupLoop,
} from "../helpers/review-loop.js";
import { cli, gateIdFrom, present, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp();

/** The wait answers "changes requested" at once; nothing is approved afterwards. */
function changesRequestedOnly() {
  return [
    ...noPrThen(PR_NUMBER, PR_URL),
    createsPr(PR_URL),
    editsPr(PR_URL),
    reviewState("OPEN CHANGES_REQUESTED"),
    reviewOutputs("changes_requested", COMMENTS),
  ];
}

/** The stages a task entered, in order. */
function visits(events: readonly OfsEvent[]): string[] {
  return events.flatMap((e) =>
    e.type === "visit.counted" && e.stage !== undefined ? [e.stage] : [],
  );
}

/** The choice of each gate answer in the task's log, in order. */
function answers(events: readonly OfsEvent[]): string[] {
  return events.flatMap((e) =>
    e.type === "gate.answered"
      ? [`${e.payload.gate} ${String(e.payload.choice)}`]
      : [],
  );
}

describe("the plan gate of examples/review-loop-factory", () => {
  it("sends the plan back on revise, and ends the task on stop", async () => {
    const s = await setupLoop(temp, { replies: changesRequestedOnly() });
    let taskId = "";
    try {
      const run = await cli(["run", "Add a greeting."], s.opts);
      taskId = taskIdFrom(run.out);
      const first = gateIdFrom(run.out);
      // `revise` with notes: the planning stage is entered again and writes a new plan, which
      // voids the approval of the one before it.
      const revised = await cli(
        [
          "answer",
          first,
          "revise",
          "--text",
          "Name the test file in the plan.",
        ],
        s.opts,
      );
      expect(revised.out).toContain("gate approve-plan");
      const second = gateIdFrom(revised.out);
      expect(second).not.toBe(first);
      // `stop`: the task ends where it is, and the pull request is left to the people on it.
      const stopped = await cli(["answer", second, "stop"], s.opts);
      expect(stopped.out, stopped.err).toContain(`task ${taskId} completed`);
    } finally {
      s.clock.stop();
    }
    const events = logOf(s.home, s.factory, taskId);
    expect(visits(events)).toEqual([
      "implement",
      "deliver",
      "wait_for_review",
      "plan_fix",
      "plan_fix",
    ]);
    expect(answers(events)).toEqual([
      "approve-plan revise",
      "approve-plan stop",
    ]);
    // Two plans recorded and neither approved: the fix never ran, so nothing was proven, and
    // the pull request stays as the first delivery left it.
    expect(events.filter((e) => e.type === "proof.plan.recorded")).toHaveLength(
      2,
    );
    expect(events.filter((e) => e.type === "proof.plan.approved")).toHaveLength(
      0,
    );
    expect(
      events.filter((e) => e.type === "proof.evidence.collected"),
    ).toHaveLength(0);
    expect(
      events.filter((e) => e.type === "deliver.pull_request"),
    ).toHaveLength(1);
    expect(events.some((e) => e.type === "task.failed")).toBe(false);
    // Git, the fake `gh` and a wait that runs its command: the limit finds a test that hangs,
    // it does not measure that (see vitest.config.ts).
  }, 120_000);
});

describe("the visit limit of the loop", () => {
  it("asks a person at the limit instead of failing the task", async () => {
    // The wait's limit is lowered to one round in this copy of the example, so the test does one
    // round instead of three; the setting under test is the example's own `x-ofs.atVisitLimit`.
    // The plan is one command criterion, the cheapest level to prove: what the fix is checked at
    // is `review-loop-factory.test.ts`'s subject, not this one's.
    const s = await setupLoop(temp, {
      replies: changesRequestedOnly(),
      maxVisits: 1,
      rules: reviewLoopRules({
        criteria: [
          {
            id: "c1",
            text: "greet('') greets the reader",
            proof: { type: "command", run: "node --test greet.test.mjs" },
          },
        ],
      }),
    });
    let taskId = "";
    try {
      const run = await cli(["run", "Add a greeting."], s.opts);
      taskId = taskIdFrom(run.out);
      const approved = await cli(
        ["answer", gateIdFrom(run.out), "approve"],
        s.opts,
      );
      // The second entry of the wait is held: the runtime asks a person instead of failing.
      expect(approved.out).toContain("gate visit-limit");
      expect(approved.out).toContain("wait_for_review");
      const accepted = await cli(
        ["answer", gateIdFrom(approved.out), "accept"],
        s.opts,
      );
      expect(accepted.out, accepted.err).toContain(`task ${taskId} completed`);
    } finally {
      s.clock.stop();
    }
    const events = logOf(s.home, s.factory, taskId);
    const opened = present(
      events.find(
        (e) => e.type === "gate.opened" && e.payload.gate === "visit-limit",
      ),
      "the visit-limit gate",
    );
    expect(
      opened.type === "gate.opened" ? [opened.stage, opened.payload.mode] : [],
    ).toEqual(["deliver", "limit"]);
    expect(answers(events)).toEqual([
      "approve-plan approve",
      "visit-limit accept",
    ]);
    // `accept` took the forward edge the limited stage names, and the task did not fail.
    const last = events.filter((e) => e.type === "edge.chosen").at(-1);
    expect(
      last?.type === "edge.chosen" ? [last.payload.how, last.payload.to] : [],
    ).toEqual(["limit", "end"]);
    expect(events.some((e) => e.type === "task.failed")).toBe(false);
    expect(visits(events).filter((v) => v === "wait_for_review")).toHaveLength(
      1,
    );
    // A round of the loop with the runtime's proof of the approved plan, as above.
  }, 120_000);
});
