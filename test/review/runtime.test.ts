/**
 * The review policy through the whole runtime (registry, git worktree, executor, CLI) with the
 * fake agent: the reviewer chosen per machine configuration, risk tiers (low skips, medium
 * reviews, high escalates), the raise-only rule, a fresh session for every review, and a review
 * prompt that holds only criteria, diff and evidence. The author, the role mapping of this
 * machine and crash safety are in runtime-roles.test.ts.
 */
import { defaultReviewRules } from "../../src/review/rules.js";
import { describe, expect, it } from "vitest";
import type { TurnRequest } from "../../src/model/types.js";
import { reply } from "../../src/exec/fake-agent.js";
import { BESIDE } from "../helpers/beside.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  taskIdFrom,
  useTemp,
  saysOf,
} from "../runtime/helpers.js";
import {
  APPROVED,
  IMPLEMENTER_CHAT,
  IMPLEMENTER_SUMMARY,
  logOf,
  registered,
  REVIEW_INSTRUCTIONS,
  reviewResult,
  reviewRules,
} from "./helpers.js";
import { ANTHROPIC_ONLY, MIXED, OPENAI_ONLY } from "./machines.js";

const temp = useTemp("file");

function reviewTurns(calls: TurnRequest[]): TurnRequest[] {
  return calls.filter((c) => c.kind === "stage" && c.meta.stage === "review");
}

describe("review stages on three machine configurations", BESIDE, () => {
  const machines = [
    {
      name: "anthropic-only",
      roles: ANTHROPIC_ONLY,
      reviewer: ["claude-code", "sonnet"],
      author: ["claude-code", "opus"],
      independence: "different-model",
    },
    {
      name: "openai-only",
      roles: OPENAI_ONLY,
      reviewer: ["codex", "gpt-5.6-luna"],
      author: ["codex", "gpt-6.1-sol"],
      independence: "different-model",
    },
    {
      name: "mixed",
      roles: MIXED,
      reviewer: ["codex", "gpt-6.1-sol"],
      author: ["claude-code", "opus"],
      independence: "different-family",
    },
  ] as const;

  for (const m of machines) {
    it(`${m.name}: the most independent reviewer, in a new session, seeing only criteria, diff and evidence`, async () => {
      const { home, repo } = await registered(temp, m.roles);
      const drivers = fakeDrivers(reviewRules());
      const run = await cli(["run", "Add a greet function to src/greet.js."], {
        home,
        cwd: repo,
        driverFactory: drivers.factory,
      });
      expect(run.code, run.err).toBe(0);
      const taskId = taskIdFrom(run.out);
      expect(run.out).toMatch(saysOf(taskId, "completed"));

      // The implementer ran on the machine's `worker` mapping.
      const implement = drivers
        .calls()
        .find(
          (c) => c.kind === "stage" && c.meta.stage === "implement",
        ) as TurnRequest;
      expect([
        implement.worker.harness.type,
        implement.worker.harness.model,
      ]).toEqual(m.author);

      // The reviewer: the chosen candidate, a fresh session key, the review worker's own system prompt.
      const [review, ...more] = reviewTurns(drivers.calls());
      expect(more).toEqual([]);
      expect([
        review?.worker.harness.type,
        review?.worker.harness.model,
      ]).toEqual(m.reviewer);
      expect(review?.worker.prompt).toBe("You review changes.\n");
      expect(review?.sessionKey).toBe(`${taskId}:reviewer:review@1`);
      expect(review?.replayContext).toBeUndefined();

      // Only criteria, diff and evidence; never the implementer's conversation or summary.
      const prompt = review?.prompt ?? "";
      expect(prompt).toContain(
        "You review this change against its acceptance criteria.",
      );
      expect(prompt).toContain("> Add a greet function to src/greet.js.");
      expect(prompt).toContain(
        "+export const greet = (name) => `Hello, ${name}!`;",
      );
      expect(prompt).toContain("diff --git a/src/greet.js b/src/greet.js");
      expect(prompt).toContain(
        "The runtime collected no proof evidence for this task.",
      );
      expect(prompt).toContain(REVIEW_INSTRUCTIONS);
      expect(prompt.indexOf(REVIEW_INSTRUCTIONS)).toBeGreaterThan(
        prompt.indexOf("## Your brief"),
      );
      expect(prompt).not.toContain(IMPLEMENTER_SUMMARY);
      expect(prompt).not.toContain(IMPLEMENTER_CHAT);
      expect(prompt).not.toContain("Make the change and write src/greet.js.");
      expect(prompt).not.toContain("## Context");

      // The log: risk, then the assignment, on the reviewer's adapter and model.
      const log = await logOf(home, taskId);
      const risk = log.find((e) => e.type === "risk.computed");
      expect(risk?.payload).toMatchObject({
        visit: 1,
        tier: "medium",
        mechanicalTier: "medium",
        declaredTier: null,
        modelTier: null,
      });
      const assigned = log.find((e) => e.type === "review.assigned");
      expect(assigned?.payload).toEqual({
        visit: 1,
        role: "reviewer",
        adapter: m.reviewer[0],
        model: m.reviewer[1],
        author: "implementer",
        authorAdapter: m.author[0],
        authorModel: m.author[1],
        independence: m.independence,
        escalated: false,
        escalationMissing: false,
        rules: defaultReviewRules().digest,
        // Only where there was another one to choose.
        ...(m.name === "mixed" && {
          why: "most-independent",
          candidates: [
            {
              adapter: "claude-code",
              model: "sonnet",
              independence: "different-model",
            },
            {
              adapter: "codex",
              model: "gpt-6.1-sol",
              independence: "different-family",
            },
          ],
        }),
      });
      expect([assigned?.adapter, assigned?.model]).toEqual(m.reviewer);
      const started = log.find(
        (e) => e.type === "stage.started" && e.stage === "review",
      );
      expect(started?.payload["session"]).toBe("fresh");
      const turn = log.find(
        (e) => e.type === "turn.completed" && e.stage === "review",
      );
      expect([turn?.adapter, turn?.model]).toEqual(m.reviewer);
      const accepted = log.find(
        (e) => e.type === "output.accepted" && e.stage === "review",
      );
      expect(accepted?.payload["outputs"]).toEqual(APPROVED);
      const order = log.filter((e) => e.stage === "review").map((e) => e.type);
      expect(order.slice(0, 4)).toEqual([
        "visit.counted",
        "stage.started",
        "risk.computed",
        "review.assigned",
      ]);
    });
  }
});

describe("review stages on three machine configurations", BESIDE, () => {
  it("a review stage always gets a new session, even when it says session: worker, and on every visit", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY, {
      reviewXofs: { review: true, session: "worker" },
    });
    const findings = reviewResult([
      {
        file: "src/greet.js",
        line: 1,
        severity: "high",
        description: "no name check",
      },
    ]);
    const drivers = fakeDrivers(
      reviewRules({
        extra: [
          {
            kind: "stage",
            stage: "review",
            visit: 1,
            reply: { result: { status: "done", outputs: findings } },
          },
          {
            kind: "edge",
            stage: "review",
            reply: (t) => ({
              result: {
                edge:
                  t.prompt.includes("changes_requested") &&
                  !t.prompt.includes("(visit 2)")
                    ? 1
                    : 2,
                reason: "scripted",
              },
            }),
          },
        ],
      }),
    );
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code, run.err).toBe(0);
    const taskId = taskIdFrom(run.out);
    const keys = reviewTurns(drivers.calls()).map((c) => c.sessionKey);
    expect(keys).toEqual([
      `${taskId}:reviewer:review@1`,
      `${taskId}:reviewer:review@2`,
    ]);
    // The implementer saw the findings in its own conversation on the second visit.
    const second = drivers
      .calls()
      .filter((c) => c.kind === "stage" && c.meta.stage === "implement")[1];
    expect(second?.prompt).toContain("no name check");
    // Each review is told which one it is, and the second what the first found: a reviewer
    // starts every visit in a new session, so the log is its only memory of the task.
    const [first, again] = reviewTurns(drivers.calls()).map((c) => c.prompt);
    expect(first).toContain("This is review 1 of this change in this task.");
    expect(first).toContain("No earlier review of this change");
    expect(again).toContain("This is review 2 of this change in this task.");
    expect(again).toContain("this is entry 2");
    expect(again).toContain(
      "- Review 1 (entry 1): changes_requested, 1 finding(s)",
    );
    expect(again).toContain(
      "  - `src/greet.js:1` (high, blocked: criterion): no name check",
    );
  });

  it("an invalid review result is rejected against the review schema and asked again in the same session", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
    const drivers = fakeDrivers(
      reviewRules({
        extra: [
          {
            kind: "stage",
            stage: "review",
            attempt: 1,
            reply: {
              result: {
                status: "done",
                outputs: { verdict: "changes_requested", findings: [] },
              },
            },
          },
        ],
      }),
    );
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code, run.err).toBe(0);
    const turns = reviewTurns(drivers.calls());
    expect(
      turns.map((t) => [t.sessionKey, t.worker.harness.model, t.meta.attempt]),
    ).toEqual([
      [turns[0]?.sessionKey, "sonnet", 1],
      [turns[0]?.sessionKey, "sonnet", 2],
    ]);
    // The re-ask, too, carries nothing of the author's work.
    for (const text of [
      turns[1]?.prompt ?? "",
      turns[1]?.replayContext ?? "",
    ]) {
      expect(text).not.toContain(IMPLEMENTER_SUMMARY);
      expect(text).not.toContain(IMPLEMENTER_CHAT);
      expect(text).not.toContain("## Context");
    }
    const log = await logOf(home, taskIdFrom(run.out));
    expect(
      log.find((e) => e.type === "output.rejected" && e.stage === "review")
        ?.payload["reason"],
    ).toMatch(/output schema/);
    expect(log.filter((e) => e.type === "review.assigned")).toHaveLength(1);
  });
});

describe("risk tiers", BESIDE, () => {
  it("low risk: no reviewer turn, review.skipped and a synthetic result", async () => {
    const { home, repo } = await registered(temp, MIXED, {
      risk: { default: "low" },
    });
    const drivers = fakeDrivers(reviewRules());
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code, run.err).toBe(0);
    expect(reviewTurns(drivers.calls())).toEqual([]);
    const log = await logOf(home, taskIdFrom(run.out));
    expect(log.find((e) => e.type === "risk.computed")?.payload).toMatchObject({
      tier: "low",
    });
    expect(log.find((e) => e.type === "review.skipped")?.payload).toEqual({
      visit: 1,
      tier: "low",
      reason: "risk tier low: machine checks only, no reviewer turn",
    });
    expect(log.some((e) => e.type === "review.assigned")).toBe(false);
    expect(
      log.find((e) => e.type === "output.accepted" && e.stage === "review")
        ?.payload["outputs"],
    ).toEqual({
      verdict: "approved",
      findings: [],
      skipped: true,
      reason: "risk tier low: machine checks only, no reviewer turn",
    });
    expect(run.out).toContain("review skipped (risk tier low");
    expect(log.at(-3)?.type).toBe("task.completed");
  });

  it("high risk from a path rule: the escalation model", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY, {
      risk: { default: "low", rules: [{ tier: "high", paths: ["src/**"] }] },
    });
    const drivers = fakeDrivers(reviewRules());
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code, run.err).toBe(0);
    expect(reviewTurns(drivers.calls())[0]?.worker.harness.model).toBe(
      "claude-fable-5",
    );
    const log = await logOf(home, taskIdFrom(run.out));
    expect(log.find((e) => e.type === "risk.computed")?.payload).toMatchObject({
      tier: "high",
      mechanicalTier: "high",
      reasons: ["rule 1 (high) matched: src/greet.js matches src/**"],
    });
    expect(
      log.find((e) => e.type === "review.assigned")?.payload,
    ).toMatchObject({
      model: "claude-fable-5",
      escalated: true,
      escalationMissing: false,
      independence: "different-model",
    });
  });

  it("high risk declared with --risk and no escalation model: the standard model, and the log says so", async () => {
    const roles = {
      ...ANTHROPIC_ONLY,
      reviewer: { adapter: "claude-code", model: "sonnet" },
    };
    const { home, repo } = await registered(temp, roles);
    const drivers = fakeDrivers(reviewRules());
    const run = await cli(["run", "Add a greet function.", "--risk", "high"], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code, run.err).toBe(0);
    expect(reviewTurns(drivers.calls())[0]?.worker.harness.model).toBe(
      "sonnet",
    );
    const log = await logOf(home, taskIdFrom(run.out));
    expect(log[0]?.payload["risk"]).toBe("high");
    expect(log.find((e) => e.type === "risk.computed")?.payload).toMatchObject({
      tier: "high",
      mechanicalTier: "medium",
      declaredTier: "high",
    });
    expect(
      log.find((e) => e.type === "review.assigned")?.payload,
    ).toMatchObject({
      model: "sonnet",
      escalated: false,
      escalationMissing: true,
    });
    expect(run.out).toContain("no escalation model set");
  });
});

describe("an answer that sends the task to a review", BESIDE, () => {
  it("has its text at the end of the review's prompt, with who gave it", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY, {
      reviewXofs: {
        review: true,
        maxVisits: 1,
        atVisitLimit: { gate: true, accept: "end" },
      },
    });
    const drivers = fakeDrivers(
      reviewRules({
        extra: [{ kind: "edge", stage: "review", reply: reply.edge(1) }],
      }),
    );
    const env = { home, cwd: repo, driverFactory: drivers.factory };
    const run = await cli(["run", "Add a greet function."], env);
    const words = "Look at the empty name only.";
    await cli(["answer", gateIdFrom(run.out), "again", "--text", words], env);

    const [first, second] = reviewTurns(drivers.calls());
    expect(first?.prompt).not.toContain("## Answers that sent the task");
    // Only the runtime's own notes, of the scratch folder and of messages, come after it.
    expect(second?.prompt).toMatch(
      /## Answers that sent the task to this stage\nAnswer to gate `visit-limit` of stage `implement`: choice "again", text "Look at the empty name only\." \(answered by \S.* via cli\)\n\nThe task has a scratch folder, .*\n\nA message that a person, .*$/,
    );
  });
});

describe("risk tiers", BESIDE, () => {
  it("refuses a --risk that is not a tier", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
    const run = await cli(["run", "x", "--risk", "critical"], {
      home,
      cwd: repo,
      driverFactory: fakeDrivers(reviewRules()).factory,
    });
    expect(run.code).toBe(2);
    expect(run.err).toContain("--risk must be low, medium or high");
  });

  it("a model raises the tier: applied", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY, {
      risk: { default: "low" },
    });
    const drivers = fakeDrivers(
      reviewRules({ implementOutputs: { "x-risk": "high" } }),
    );
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code, run.err).toBe(0);
    const log = await logOf(home, taskIdFrom(run.out));
    expect(log.find((e) => e.type === "risk.computed")?.payload).toMatchObject({
      tier: "high",
      mechanicalTier: "low",
      modelTier: "high",
    });
    expect(reviewTurns(drivers.calls())[0]?.worker.harness.model).toBe(
      "claude-fable-5",
    );
  });

  it("a model lowers the tier: ignored and recorded", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY, {
      risk: { default: "medium" },
    });
    const drivers = fakeDrivers(
      reviewRules({ implementOutputs: { "x-risk": "low" } }),
    );
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code, run.err).toBe(0);
    const log = await logOf(home, taskIdFrom(run.out));
    const risk = log.find((e) => e.type === "risk.computed")?.payload as {
      tier: string;
      modelTier: string;
      reasons: string[];
    };
    expect(risk).toMatchObject({
      tier: "medium",
      mechanicalTier: "medium",
      modelTier: "low",
    });
    expect(risk.reasons).toContain(
      "model tier low from stage implement is lower than the mechanical tier medium: ignored (a model may raise the tier, never lower it)",
    );
    expect(reviewTurns(drivers.calls())).toHaveLength(1);
  });
});
