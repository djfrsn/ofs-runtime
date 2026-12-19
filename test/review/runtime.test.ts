/**
 * The review policy through the whole runtime (registry, git worktree, executor, CLI) with the
 * fake agent: the role mapping of this machine, the reviewer chosen per machine configuration,
 * risk tiers (low skips, medium reviews, high escalates), the raise-only rule, a fresh session
 * for every review, and a review prompt that holds only criteria, diff and evidence.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parse, stringify } from "yaml";
import { describe, expect, it } from "vitest";
import { FakeAgent, scriptTable } from "../../src/exec/fake-agent.js";
import type { TurnRequest } from "../../src/model/types.js";
import type { DriverFactory } from "../../src/runtime/runtime.js";
import { cli, fakeDrivers, taskIdFrom, useTemp } from "../runtime/helpers.js";
import {
  IMPLEMENTER_CHAT,
  IMPLEMENTER_SUMMARY,
  logOf,
  registered,
  REVIEW_INSTRUCTIONS,
  reviewRules,
  writeReviewFactory,
  writeRoles,
} from "./helpers.js";
import { ANTHROPIC_ONLY, MIXED, OPENAI_ONLY } from "./machines.js";

const temp = useTemp();

function reviewTurns(calls: TurnRequest[]): TurnRequest[] {
  return calls.filter((c) => c.kind === "stage" && c.meta.stage === "review");
}

describe("review stages on three machine configurations", () => {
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
      expect(run.out).toContain(`task ${taskId} completed`);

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
      expect(prompt).toContain("You are an adversarial code reviewer");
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
      expect(accepted?.payload["outputs"]).toEqual({
        verdict: "approved",
        findings: [],
      });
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

describe("review stages on three machine configurations", () => {
  it("a review stage always gets a new session, even when it says session: worker, and on every visit", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY, {
      reviewXofs: { review: true, session: "worker" },
    });
    const findings = {
      verdict: "changes_requested",
      findings: [
        {
          file: "src/greet.js",
          line: 1,
          severity: "high",
          description: "no name check",
        },
      ],
    };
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

describe("risk tiers", () => {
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

describe("risk tiers", () => {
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

describe("the author", () => {
  it("x-ofs.review.author overrides the author found in the log", async () => {
    const { home, repo } = await registered(temp, MIXED, {
      reviewXofs: { review: { author: "foreman" } },
    });
    const drivers = fakeDrivers(reviewRules());
    const run = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code, run.err).toBe(0);
    const log = await logOf(home, taskIdFrom(run.out));
    // The foreman has no role: its factory harness (test-model on claude-code). Codex is still another family.
    expect(
      log.find((e) => e.type === "review.assigned")?.payload,
    ).toMatchObject({
      author: "foreman",
      authorAdapter: "claude-code",
      authorModel: "test-model",
      independence: "different-family",
    });
  });

  it("a reviewer that edits a file is never the author of the next review", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
    const findings = {
      verdict: "changes_requested",
      findings: [
        { file: "src/greet.js", line: 1, severity: "low", description: "x" },
      ],
    };
    const drivers = fakeDrivers(
      reviewRules({
        extra: [
          {
            kind: "stage",
            stage: "review",
            visit: 1,
            reply: {
              result: { status: "done", outputs: findings },
              files: { "notes.txt": "reviewer was here\n" },
            },
          },
          {
            kind: "edge",
            stage: "review",
            reply: (t) => ({
              result: {
                edge: t.prompt.includes("(visit 2)") ? 2 : 1,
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
    const log = await logOf(home, taskIdFrom(run.out));
    expect(
      log.filter((e) => e.type === "workspace.committed").map((e) => e.stage),
    ).toContain("review");
    expect(
      log
        .filter((e) => e.type === "review.assigned")
        .map((e) => e.payload["author"]),
    ).toEqual(["implementer", "implementer"]);
  });
});

describe("a role with no mapping on this machine", () => {
  it("fails ofs register, naming the role, the worker and the config key", async () => {
    const home = temp("home");
    writeRoles(home, { worker: ANTHROPIC_ONLY["worker"]! });
    const factory = writeReviewFactory(temp("factory"));
    const reg = await cli(["register", factory], { home });
    expect(reg.code).toBe(2);
    expect(reg.err).toContain("roles/unmapped");
    expect(reg.err).toContain("workers/reviewer/worker.md");
    expect(reg.err).toContain("role `reviewer`");
    expect(reg.err).toContain("roles.reviewer");
  });

  it("fails ofs validate when this machine has a config, and not without one", async () => {
    const factory = writeReviewFactory(temp("factory"));
    const bare = await cli(["validate", factory], { home: temp("empty-home") });
    expect(bare.code, bare.out).toBe(0);
    const home = temp("home");
    writeRoles(home, { worker: ANTHROPIC_ONLY["worker"]! });
    const mapped = await cli(["validate", factory, "--json"], { home });
    expect(mapped.code).toBe(1);
    const out = JSON.parse(mapped.out) as {
      valid: boolean;
      diagnostics: Array<{ code: string; file?: string }>;
    };
    expect(out.valid).toBe(false);
    // The test factory's foreman has no role, so the mix is reported next to the unmapped role.
    expect(out.diagnostics).toEqual([
      expect.objectContaining({
        code: "roles/partial",
        severity: "warning",
        file: "factory.yaml",
      }),
      expect.objectContaining({
        code: "roles/unmapped",
        file: "workers/reviewer/worker.md",
      }),
    ]);
    writeRoles(home, {
      ...ANTHROPIC_ONLY,
      reviewer: { adapter: "gemini-x", model: "m" },
    });
    const unknown = await cli(["validate", factory], { home });
    expect(unknown.code).toBe(1);
    expect(unknown.out).toContain("roles/unknown-adapter");
    expect(unknown.out).toContain("roles.reviewer.adapter");
  });

  it("fails ofs doctor and the check before a run when the mapping is removed after registering", async () => {
    const { home, repo } = await registered(temp, ANTHROPIC_ONLY);
    const file = join(home, "config.yaml");
    const config = parse(readFileSync(file, "utf8")) as {
      roles: Record<string, unknown>;
      factories: unknown[];
    };
    // `ofs register` kept the roles it found.
    expect(Object.keys(config.roles)).toEqual([
      "foreman",
      "worker",
      "reviewer",
    ]);
    expect(config.factories).toHaveLength(1);
    delete config.roles["reviewer"];
    writeFileSync(file, stringify(config));

    const doctor = await cli(["doctor"], { home });
    expect(doctor.code).toBe(1);
    expect(doctor.out).toMatch(
      /fail +factory review-test .*cannot run on this machine/,
    );
    expect(doctor.out).toContain("roles/unmapped");
    // A factory that cannot run here still says which workers run on its own adapter and model.
    expect(doctor.out).toContain("warning roles/partial");
    expect(doctor.out).toContain("foreman on claude-code/test-model");

    const drivers = fakeDrivers(reviewRules());
    const run = await cli(["run", "x"], {
      home,
      cwd: repo,
      driverFactory: drivers.factory,
    });
    expect(run.code).toBe(2);
    expect(run.err).toContain("roles/unmapped");
    expect(run.err).toContain("warning roles/partial");
    expect(drivers.calls()).toEqual([]);
  });
});

describe("roles on some workers but not on all", () => {
  it("ofs doctor names the workers left on the factory harness, and is silent when every worker has a role", async () => {
    // The default test factory gives the implementer and the reviewer a role, the foreman none.
    const { home } = await registered(temp, ANTHROPIC_ONLY);
    const doctor = await cli(["doctor"], { home });
    expect(doctor.out).toMatch(
      /ok {4}factory review-test \(review-test-[0-9a-f]{8}\): valid \(1 warning\)/,
    );
    expect(doctor.out).toContain(
      "factory.yaml:/workerDefaults warning roles/partial",
    );
    expect(doctor.out).toContain("foreman on claude-code/test-model");

    const all = await registered(temp, ANTHROPIC_ONLY, {
      foremanRole: "foreman",
    });
    const clean = await cli(["doctor"], { home: all.home });
    expect(clean.out).not.toContain("roles/partial");
    expect(clean.out).toMatch(
      /ok {4}factory review-test \(review-test-[0-9a-f]{8}\): valid\n/,
    );
  });
});

describe("crash safety", () => {
  it("a review turn issued again after a crash goes to the same reviewer, and the assignment is logged once", async () => {
    const { home, repo } = await registered(temp, MIXED);
    const agents: FakeAgent[] = [];
    let crashed = false;
    const factory: DriverFactory = (ctx) => {
      const agent = new FakeAgent(scriptTable(reviewRules()), {
        sessions: ctx.sessions,
        // The first review turn of the first process dies.
        crashOnCalls: crashed ? [] : [2],
      });
      crashed = true;
      agents.push(agent);
      return agent;
    };
    const runtime = { leaseTtlMs: 30 };
    const first = await cli(["run", "Add a greet function."], {
      home,
      cwd: repo,
      driverFactory: factory,
      runtime,
    });
    expect(first.code).not.toBe(0);
    const taskId = taskIdFrom(first.out + first.err);
    // The crashed runner kept its lease (as a killed process would); let it expire.
    await new Promise((r) => setTimeout(r, 100));
    const resumed = await cli(["resume", taskId], {
      home,
      driverFactory: factory,
      runtime,
    });
    expect(resumed.code, resumed.err).toBe(0);
    const reviews = agents
      .flatMap((a) => a.calls)
      .filter((c) => c.kind === "stage" && c.meta.stage === "review");
    expect(
      reviews.map((c) => [
        c.worker.harness.type,
        c.worker.harness.model,
        c.sessionKey,
      ]),
    ).toEqual([
      ["codex", "gpt-6.1-sol", `${taskId}:reviewer:review@1`],
      ["codex", "gpt-6.1-sol", `${taskId}:reviewer:review@1`],
    ]);
    expect(reviews[0]?.prompt).toBe(reviews[1]?.prompt);
    // A new process cannot resume the session: whatever it replays holds nothing of the author's work.
    for (const r of reviews) {
      for (const text of [r.prompt, r.replayContext ?? ""]) {
        expect(text).not.toContain(IMPLEMENTER_SUMMARY);
        expect(text).not.toContain(IMPLEMENTER_CHAT);
        expect(text).not.toContain("## Context");
      }
    }
    const log = await logOf(home, taskId);
    expect(log.filter((e) => e.type === "review.assigned")).toHaveLength(1);
    expect(log.some((e) => e.type === "task.completed")).toBe(true);
  });
});
