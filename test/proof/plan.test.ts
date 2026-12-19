/**
 * The proof plan: validation, approval before implementation, agent-supplied evidence, the deny
 * list, tamper flags and the mutation check.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reply } from "../../src/exec/fake-agent.js";
import type { JsonObject } from "../../src/model/types.js";
import {
  checkPlan,
  deniedReason,
  findAgentEvidence,
  planDigest,
} from "../../src/proof/plan.js";
import { proofSummary } from "../../src/proof/summary.js";
import {
  BASE_FILES,
  evidenceById,
  harness,
  IMPLEMENTATION,
  makeRepo,
  ofType,
  proofFactory,
  proofRules,
  runTask,
  useProofTemp,
  type ProofFactoryOptions,
} from "./helpers.js";

const t = useProofTemp();

const crit = (
  id: string,
  proof: JsonObject | null | undefined,
  text = `criterion ${id}`,
): JsonObject => (proof === undefined ? { id, text } : { id, text, proof });
const COMMAND = { type: "command", run: "grep -q 2 value.txt" };

function setup(
  plan: JsonObject,
  options: ProofFactoryOptions & {
    base?: Record<string, string>;
    files?: Record<string, string | null>;
    extra?: Parameters<typeof proofRules>[2];
    implementOutputs?: JsonObject;
  } = {},
) {
  const repo = makeRepo(join(t.dir("repo"), "app"), options.base ?? BASE_FILES);
  const factory = proofFactory(t.dir("factory"), options);
  return harness(
    factory,
    { "example-org/app": repo },
    proofRules(
      plan,
      options.files ?? IMPLEMENTATION,
      options.extra ?? [],
      options.implementOutputs,
    ),
  );
}

describe("a criterion without a proof method", () => {
  it("blocks the start: the plan is rejected with feedback, and implementation never runs", async () => {
    const h = setup({
      criteria: [
        crit("c1", COMMAND),
        crit("c2", undefined, "The page looks nice"),
      ],
    });
    const { outcome, events } = await runTask(h, undefined, []);
    expect(outcome.status).toBe("failed");
    const rejected = ofType(events, "output.rejected").filter(
      (e) => e.stage === "plan",
    );
    expect(rejected).toHaveLength(2); // the first answer and one re-ask (maxAttempts 1)
    expect(rejected[0]?.payload.reason).toContain(
      "every criterion needs a proof method; c2 has none",
    );
    expect(
      h.agent.calls.filter((c) => c.meta.stage === "plan")[1]?.prompt,
    ).toContain("c2 has none");
    expect(h.agent.calls.some((c) => c.meta.stage === "implement")).toBe(false);
    expect(ofType(events, "proof.plan.recorded")).toEqual([]);
  });

  it("is carried as unproven when the factory allows it, never dropped", async () => {
    const h = setup(
      {
        criteria: [
          crit("c1", COMMAND),
          crit("c2", null, "The page looks nice"),
        ],
      },
      { x: { proof: { allowUnproven: true } } },
    );
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    expect(ofType(events, "proof.plan.recorded")[0]?.payload.unproven).toEqual([
      "c2",
    ]);
    expect(evidenceById(events).get("c2")).toMatchObject({
      status: "unproven",
      type: null,
    });
    const summary = proofSummary(events);
    expect(summary.criteria.map((c) => [c.id, c.status])).toEqual([
      ["c1", "passed"],
      ["c2", "unproven"],
    ]);
    expect(summary.notProven).toContain(
      "c2: no proof method; carried as unproven.",
    );
    // The gate showed it.
    const opened = ofType(events, "gate.opened")[0];
    expect(opened?.payload.prompt).toContain("c2: The page looks nice");
    expect(opened?.payload.prompt).toContain(
      "no proof method: carried as UNPROVEN",
    );
  });
});

describe("approval before implementation", () => {
  it("records the plan with its digest and the approval, and shows every command at the gate", async () => {
    const plan = {
      criteria: [
        crit("c1", COMMAND),
        crit("c2", {
          type: "test",
          run: "sh tests/value.test.sh",
          files: ["tests/value.test.sh"],
        }),
      ],
    };
    const h = setup(plan);
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const recorded = ofType(events, "proof.plan.recorded")[0];
    expect(recorded?.stage).toBe("plan");
    expect(recorded?.payload).toMatchObject({
      visit: 1,
      gate: "approve-plan",
      approve: ["approve"],
      unproven: [],
    });
    expect(recorded?.payload.planDigest).toBe(
      planDigest(recorded?.payload.plan as never),
    );
    expect(recorded?.payload.commands).toEqual([
      "c1 (command, on the head commit): grep -q 2 value.txt",
      "c2 (test, must fail on the base commit and pass on the head commit): sh tests/value.test.sh",
    ]);
    const opened = ofType(events, "gate.opened")[0];
    for (const command of recorded?.payload.commands ?? [])
      expect(opened?.payload.prompt).toContain(command);
    expect(opened?.payload.prompt.startsWith("Approve the proof plan?")).toBe(
      true,
    );
    const approved = ofType(events, "proof.plan.approved")[0];
    expect(approved?.payload).toMatchObject({
      planDigest: recorded?.payload.planDigest,
      planStage: "plan",
      planVisit: 1,
      gate: "approve-plan",
      choice: "approve",
      by: "person",
    });
    // Approval precedes implementation.
    const approvedAt = events.indexOf(approved as never);
    const implementStart = events.findIndex(
      (e) => e.type === "stage.started" && e.stage === "implement",
    );
    expect(approvedAt).toBeLessThan(implementStart);
    // The implementer was told what the runtime will prove.
    const prompt =
      h.agent.calls.find((c) => c.meta.stage === "implement")?.prompt ?? "";
    expect(prompt).toContain("## Proof");
    expect(prompt).toContain("grep -q 2 value.txt");
  });

  it("an evidence stage refuses to start when the plan was not approved", async () => {
    const h = setup({ criteria: [crit("c1", COMMAND)] });
    const { outcome, events } = await runTask(h, undefined, [
      { gate: "approve-plan", choice: "revise", by: "person" },
    ]);
    expect(outcome.status).toBe("failed");
    expect(outcome.failureReason).toMatch(
      /stage implement collects evidence, but the latest proof plan .* is not approved; a person must answer gate approve-plan with approve first/,
    );
    expect(ofType(events, "proof.plan.approved")).toEqual([]);
    expect(
      events.some((e) => e.type === "stage.started" && e.stage === "implement"),
    ).toBe(false);
    expect(h.agent.calls.some((c) => c.meta.stage === "implement")).toBe(false);
  });

  it("an evidence stage refuses to start without any plan", async () => {
    const repo = makeRepo(join(t.dir("repo"), "app"), BASE_FILES);
    const h = harness(
      proofFactory(t.dir("factory")),
      { "example-org/app": repo },
      proofRules({ criteria: [crit("c1", COMMAND)] }),
    );
    const task = h.executor.createTask("skip the plan", {
      entryStage: "implement",
    });
    const outcome = await h.executor.run(task.id);
    expect(outcome.status).toBe("failed");
    expect(outcome.failureReason).toContain("the task has no proof plan");
  });

  it("a configured approving answer is used instead of the first one", async () => {
    const h = setup(
      { criteria: [crit("c1", COMMAND)] },
      {
        proofPlan: { gate: "approve-plan", approve: ["go"] },
        gateX: { answers: ["hold", "go"] },
      },
    );
    const held = await runTask(h, undefined, [
      { gate: "approve-plan", choice: "hold" },
    ]);
    expect(held.outcome.status).toBe("failed");
    const h2 = setup(
      { criteria: [crit("c1", COMMAND)] },
      {
        proofPlan: { gate: "approve-plan", approve: ["go"] },
        gateX: { answers: ["hold", "go"] },
      },
    );
    const went = await runTask(h2, undefined, [
      { gate: "approve-plan", choice: "go" },
    ]);
    expect(went.outcome.status, went.outcome.failureReason).toBe("completed");
  });

  it("the plan gate cannot be asked for mid-work", async () => {
    const h = setup(
      { criteria: [crit("c1", COMMAND)] },
      {
        extra: [
          {
            kind: "stage",
            stage: "plan",
            attempt: 1,
            reply: reply.needsGate("approve-plan", "Approve my plan?"),
          },
        ],
      },
    );
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    expect(ofType(events, "output.rejected")[0]?.payload.reason).toContain(
      "gate approve-plan approves the proof plan",
    );
    expect(ofType(events, "gate.opened").map((e) => e.payload.mode)).toEqual([
      "completion",
    ]);
  });

  it("the plan stage is told the x-proof format", async () => {
    const h = setup({ criteria: [crit("c1", COMMAND)] });
    await runTask(h);
    const prompt =
      h.agent.calls.find((c) => c.meta.stage === "plan")?.prompt ?? "";
    expect(prompt).toContain("## Proof plan");
    expect(prompt).toContain('"x-proof"');
    expect(prompt).toContain("gate `approve-plan`");
  });
});

describe("agent-supplied evidence", () => {
  it("is ignored and recorded, and never changes a status", async () => {
    const plan = {
      criteria: [
        {
          ...crit("c1", { type: "command", run: "grep -q 3 value.txt" }),
          status: "passed",
          evidence: "I ran it, it passed",
        },
      ],
    };
    const h = setup(plan, {
      implementOutputs: {
        summary: "done",
        "x-proof-results": { c1: "passed" },
        evidence: ["all green"],
      },
    });
    const { outcome, events } = await runTask(h);
    expect(outcome.status).toBe("failed");
    const ignored = ofType(events, "proof.agent_evidence.ignored");
    expect(ignored.map((e) => [e.stage, e.payload.keys])).toEqual([
      [
        "plan",
        [
          "outputs.x-proof.criteria[0].status",
          "outputs.x-proof.criteria[0].evidence",
        ],
      ],
      ["implement", ["outputs.x-proof-results", "outputs.evidence"]],
    ]);
    expect(ignored[0]?.payload.digest).toMatch(/^[0-9a-f]{64}$/);
    // The plan as recorded carries no status; the runtime's proof decides.
    const recorded = ofType(events, "proof.plan.recorded")[0];
    expect(recorded?.payload.plan.criteria[0]).toEqual({
      id: "c1",
      text: "criterion c1",
      proof: { type: "command", run: "grep -q 3 value.txt" },
    });
    expect(evidenceById(events).get("c1")?.status).toBe("failed");
    expect(proofSummary(events).criteria[0]?.status).toBe("failed");
  });

  it("is not looked for on stages without proof settings", () => {
    expect(findAgentEvidence({ summary: "x" })).toBeUndefined();
  });
});

describe("the deny list", () => {
  it("rejects a plan whose proof command an agent could not run", async () => {
    const h = setup({
      criteria: [crit("c1", { type: "command", run: "git push origin main" })],
    });
    const { outcome, events } = await runTask(h, undefined, []);
    expect(outcome.status).toBe("failed");
    expect(ofType(events, "output.rejected")[0]?.payload.reason).toContain(
      'the command "git push origin main" is not allowed (pushing is the runtime’s job, not the agent’s)',
    );
  });

  it("matches the default policy, also for destructive commands outside the checkout", () => {
    expect(deniedReason("sudo make install")).toBe("no privilege escalation");
    expect(deniedReason("ofs answer g-abcdef approve")).toBe(
      "an agent must not answer its own gate",
    );
    expect(deniedReason("rm -rf /")).toBe(
      "destructive command outside the workspace",
    );
    expect(deniedReason("rm -rf build && npm test")).toBeUndefined();
    expect(deniedReason("node --test")).toBeUndefined();
  });
});

describe("plan validation", () => {
  const ctx = { repositories: ["example-org/app"], allowUnproven: false };
  it("checks the schema of x-proof", () => {
    expect(checkPlan({}, ctx)).toMatchObject({
      ok: false,
      error: expect.stringContaining('under the key "x-proof"'),
    });
    expect(checkPlan({ "x-proof": { criteria: [] } }, ctx)).toMatchObject({
      ok: false,
    });
    expect(
      checkPlan(
        { "x-proof": { criteria: [crit("c1", { type: "test", run: "x" })] } },
        ctx,
      ),
    ).toMatchObject({ ok: false, error: expect.stringContaining("files") });
    expect(
      checkPlan(
        {
          "x-proof": {
            criteria: [
              crit("c1", { type: "test", run: "x", files: ["../escape.sh"] }),
            ],
          },
        },
        ctx,
      ),
    ).toMatchObject({ ok: false });
    expect(
      checkPlan(
        {
          "x-proof": {
            criteria: [
              crit("c1", { type: "metric", run: "x", direction: "lower" }),
            ],
          },
        },
        ctx,
      ),
    ).toMatchObject({ ok: false });
    expect(
      checkPlan(
        {
          "x-proof": {
            criteria: [
              crit("c1", {
                type: "artifact",
                path: "a",
                digest: "f".repeat(64),
                run: "x",
              }),
            ],
          },
        },
        ctx,
      ),
    ).toMatchObject({ ok: false });
    expect(
      checkPlan(
        { "x-proof": { criteria: [crit("c1", COMMAND), crit("c1", COMMAND)] } },
        ctx,
      ),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("used twice"),
    });
    expect(
      checkPlan(
        {
          "x-proof": {
            criteria: [
              crit("c1", {
                type: "screenshot",
                run: "x",
                viewports: [{ width: 10, height: 10 }],
                files: ["a.png"],
              }),
            ],
          },
        },
        ctx,
      ),
    ).toMatchObject({ ok: true });
  });

  it("needs a named repository when the factory has several", () => {
    const two = {
      repositories: ["example-org/app", "example-org/api"],
      allowUnproven: false,
    };
    expect(
      checkPlan({ "x-proof": { criteria: [crit("c1", COMMAND)] } }, two),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("name the repository"),
    });
    expect(
      checkPlan(
        {
          "x-proof": {
            criteria: [
              crit("c1", { ...COMMAND, repository: "example-org/api" }),
            ],
          },
        },
        two,
      ),
    ).toMatchObject({ ok: true });
    expect(
      checkPlan(
        {
          "x-proof": {
            criteria: [
              crit("c1", { ...COMMAND, repository: "example-org/web" }),
            ],
          },
        },
        two,
      ),
    ).toMatchObject({
      ok: false,
      error: expect.stringContaining("is not a repository"),
    });
  });
});

describe("tamper flags", () => {
  it("flags a modified pre-existing test file named in a proof, not a new one", async () => {
    const base = {
      ...BASE_FILES,
      "tests/old.test.sh": 'test "$(cat value.txt)" = "9"\n',
    };
    const plan = {
      criteria: [
        crit("c1", {
          type: "test",
          run: "sh tests/old.test.sh",
          files: ["tests/old.test.sh"],
        }),
        crit("c2", {
          type: "test",
          run: "sh tests/value.test.sh",
          files: ["tests/value.test.sh"],
        }),
      ],
    };
    // The agent weakens the old test so that it passes.
    const h = setup(plan, {
      base,
      files: {
        ...IMPLEMENTATION,
        "tests/old.test.sh": 'test "$(cat value.txt)" = "2"\n',
      },
    });
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const flags = ofType(events, "proof.tamper.flagged");
    expect(
      flags.map((f) => [f.payload.criterion, f.payload.file, f.payload.change]),
    ).toEqual([["c1", "tests/old.test.sh", "modified"]]);
    expect(proofSummary(events).tamper).toHaveLength(1);
  });

  it("flags a deleted one", async () => {
    const base = { ...BASE_FILES, "tests/old.test.sh": "true\n" };
    const plan = {
      criteria: [
        crit("c1", {
          type: "test",
          run: "sh tests/old.test.sh",
          files: ["tests/old.test.sh"],
        }),
      ],
    };
    const h = setup(plan, {
      base,
      files: { ...IMPLEMENTATION, "tests/old.test.sh": null },
    });
    const { events } = await runTask(h);
    expect(
      ofType(events, "proof.tamper.flagged").map((f) => f.payload.change),
    ).toEqual(["deleted"]);
  });
});

describe("the mutation check", () => {
  const files = { ...IMPLEMENTATION, "notes.txt": "unrelated\n" };

  it("is off by default: a proof that does not test the change passes", async () => {
    const h = setup(
      { criteria: [crit("c1", { type: "command", run: "test -f value.txt" })] },
      { files },
    );
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    expect(evidenceById(events).get("c1")?.mutation).toBeUndefined();
  });

  it("on: fails a proof that no revert makes fail", async () => {
    const h = setup(
      { criteria: [crit("c1", { type: "command", run: "test -f value.txt" })] },
      { files, x: { proof: { mutation: true } } },
    );
    const { outcome, events } = await runTask(h);
    expect(outcome.status).toBe("failed");
    const ev = evidenceById(events).get("c1");
    expect(ev?.mutation).toEqual({
      reverted: ["notes.txt", "tests/value.test.sh", "value.txt"],
      killed: [],
      survived: ["notes.txt", "tests/value.test.sh", "value.txt"],
      skipped: 0,
    });
    expect(ev?.reason).toContain(
      "no revert of a changed source file made it fail",
    );
  });

  it("on: passes a proof that a revert makes fail, and skips the plan's test files", async () => {
    const plan = {
      criteria: [
        crit("c1", {
          type: "test",
          run: "sh tests/value.test.sh",
          files: ["tests/value.test.sh"],
        }),
      ],
    };
    const h = setup(plan, { files, x: { proof: { mutation: true } } });
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const ev = evidenceById(events).get("c1");
    expect(ev?.mutation).toEqual({
      reverted: ["notes.txt", "value.txt"],
      killed: ["value.txt"],
      survived: ["notes.txt"],
      skipped: 0,
    });
    expect(ev?.runs.map((r) => r.label)).toEqual([
      "base",
      "head",
      "mutation notes.txt",
      "mutation value.txt",
    ]);
    expect(ev?.reason).toContain("mutation check: 1 of 2 reverts made it fail");
  });
});

describe("setup command", () => {
  it("runs in each clean checkout before the proof", async () => {
    const plan = {
      criteria: [
        crit("c1", {
          type: "command",
          run: "test -f .setup-done && grep -q 2 value.txt",
        }),
      ],
    };
    const h = setup(plan, { x: { proof: { setup: "touch .setup-done" } } });
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    expect(
      evidenceById(events)
        .get("c1")
        ?.runs.map((r) => r.label),
    ).toEqual(["setup head", "head"]);
    expect(ofType(events, "proof.plan.recorded")[0]?.payload.commands[0]).toBe(
      "setup (in each clean checkout): touch .setup-done",
    );
  });
});

describe("several repositories", () => {
  it("runs each proof in its named repository", async () => {
    const app = makeRepo(join(t.dir("repo"), "app"), BASE_FILES);
    const api = makeRepo(join(t.dir("repo"), "api"), { "api.txt": "v1\n" });
    const factory = proofFactory(t.dir("factory"), {
      repositories: [
        { owner: "example-org", name: "app" },
        { owner: "example-org", name: "api" },
      ],
    });
    const plan = {
      criteria: [
        crit("c1", {
          type: "command",
          run: "grep -q 2 value.txt",
          repository: "example-org/app",
        }),
        crit("c2", {
          type: "command",
          run: "grep -q v2 api.txt",
          repository: "example-org/api",
        }),
      ],
    };
    const h = harness(
      factory,
      { "example-org/app": app, "example-org/api": api },
      proofRules(plan, { "app/value.txt": "2\n", "api/api.txt": "v2\n" }),
    );
    const { outcome, events } = await runTask(h);
    expect(outcome.status, outcome.failureReason).toBe("completed");
    const ev = evidenceById(events);
    expect(ev.get("c1")?.repository).toBe("example-org/app");
    expect(ev.get("c2")?.repository).toBe("example-org/api");
    expect(ev.get("c2")?.status).toBe("passed");
  });
});
