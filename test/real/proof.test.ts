/**
 * Real-model eval of proof plans and runtime evidence (M7): a throwaway git repository with a
 * failing `node --test` test; the plan stage writes an `x-proof` record; the person (this test,
 * through `src/runtime/human.ts` with a cleaned environment) approves it at the gate; the
 * implementer fixes the bug; the runtime proves every criterion itself in clean checkouts; and
 * the evidence sheet shows every criterion proven by the runtime.
 *
 * Spends model credit (a few short turns). Run with `npm run test:real -- test/real/proof.test.ts`;
 * never in CI. The agent must already be signed in. OFS_REAL_ADAPTER (default claude-code) and
 * OFS_REAL_MODEL (default claude-haiku-4-5) choose the agent.
 */
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runCli } from "../../src/cli/program.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { HarnessError } from "../../src/harness/errors.js";
import { proofSummary } from "../../src/proof/summary.js";
import { registerFactory } from "../../src/registry/registry.js";
import { continueTask, readTaskLog, startTask } from "../../src/runtime/api.js";
import { agentMarker, answerGate } from "../../src/runtime/human.js";
import { TaskRunError } from "../../src/runtime/run.js";
import { openRuntime, type Runtime } from "../../src/runtime/runtime.js";
import { buggyRepo, cleanHostEnv, logEvent, nodeTest } from "./support.js";

const ADAPTER = process.env["OFS_REAL_ADAPTER"] || "claude-code";
const MODEL = process.env["OFS_REAL_MODEL"] || "claude-haiku-4-5";

function writeFactory(dir: string): void {
  const write = (rel: string, text: string) => {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), text);
  };
  write(
    "factory.yaml",
    `schemaVersion: "0.2.0"
name: real-proof-factory
repositories:
  - owner: ofs-test
    name: calc
workerDefaults:
  harness:
    type: ${ADAPTER}
    model: ${MODEL}
blueprint:
  worker: foreman
  start:
    to: plan
  stages:
    plan:
      worker: foreman
      prompt: |
        Plan how the fix will be proven. Do not change any file and do not run any tool.
        The repository has math.mjs (an add function) and its test math.test.mjs, which fails today.
        Use two criteria: a red/green \`test\` proof that runs \`node --test math.test.mjs\` with
        files ["math.test.mjs"], and a \`command\` proof that runs \`node --test\`.
      outputs: The acceptance criteria and how each is proven, under "x-proof".
      x-ofs:
        maxAttempts: 2
        proofPlan:
          gate: approve-plan
      gates:
        approve-plan:
          prompt: Approve the proof plan?
          outputs: approve or revise
          x-ofs:
            answers: [approve, revise]
      to: implement
    implement:
      worker: implementer
      prompt: |
        \`node --test\` fails in this repository. Find the bug in the source (do not change the test),
        fix it, and run \`node --test\` to confirm. Do not commit and do not push.
      outputs: A one-sentence summary.
      x-ofs:
        maxAttempts: 2
        evidence: collect
        checks:
          - name: tests
            run: node --test
            timeoutSeconds: 120
        outputSchema:
          type: object
          required: [summary]
          properties:
            summary: { type: string, minLength: 1 }
      to: end
`,
  );
  write(
    "workers/foreman/worker.md",
    "---\nworkerRole: foreman\n---\nYou coordinate a small software factory. Keep replies short.\n",
  );
  write(
    "workers/implementer/worker.md",
    "---\ndescription: Fixes bugs.\n---\nYou are a careful coding agent. Make the smallest correct change. Keep replies short.\n",
  );
}

let home: string;
let factoryDir: string;
let repo: ReturnType<typeof buggyRepo>;
let runtime: Runtime;
let env: NodeJS.ProcessEnv;

beforeAll(async () => {
  home = realpathSync.native(
    mkdtempSync(path.join(os.tmpdir(), "ofs-real-home-")),
  );
  factoryDir = realpathSync.native(
    mkdtempSync(path.join(os.tmpdir(), "ofs-real-factory-")),
  );
  writeFactory(factoryDir);
  repo = buggyRepo();
  execFileSync(
    "git",
    ["remote", "add", "origin", "https://github.com/ofs-test/calc.git"],
    { cwd: repo.dir },
  );
  env = { ...cleanHostEnv(), OFS_HOME: home, OFS_NO_OPEN: "1" };
  // The test may run inside a coding agent; the human answer below must not look like one.
  for (
    let marker = agentMarker(env);
    marker !== undefined;
    marker = agentMarker(env)
  )
    delete env[marker];
  await registerFactory(factoryDir, {
    env,
    checkouts: { "ofs-test/calc": repo.dir },
  });
  runtime = openRuntime({ env, cwd: repo.dir, onHarnessEvent: logEvent });
});

afterAll(async () => {
  await runtime?.close();
  repo?.cleanup();
  rmSync(factoryDir, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

function print(event: OfsEvent): void {
  const extra =
    event.type === "proof.evidence.collected"
      ? ` ${event.payload.criterion} ${event.payload.status} ${event.payload.reason}`
      : event.type === "output.rejected"
        ? ` ${event.payload.reason}`
        : "";
  console.log(
    `[event] ${event.type}${event.stage ? ` ${event.stage}` : ""}${extra}`,
  );
}

describe(`proof plans and runtime evidence, real model (${ADAPTER}, ${MODEL})`, () => {
  it("plans, waits for approval, implements, and the runtime proves every criterion", async () => {
    expect(nodeTest(repo.dir)).not.toBe(0);
    let started;
    try {
      started = await startTask(runtime, {
        request: "Make `node --test` pass by fixing the bug in math.mjs.",
        onEvent: print,
      });
    } catch (error) {
      const cause = error instanceof TaskRunError ? error.cause : error;
      if (cause instanceof HarnessError && cause.code === "auth-required") {
        throw new Error(
          `the ${ADAPTER} agent is not signed in on this machine; sign in to it yourself, then run again`,
          { cause: error },
        );
      }
      throw error;
    }
    const taskId = started.task.id;
    expect(started.outcome?.status, started.outcome?.failureReason).toBe(
      "waiting_gate",
    );
    const gate = started.outcome?.openGates[0];
    expect(gate?.gate).toBe("approve-plan");

    // The plan is recorded; the gate shows every command the runtime will run.
    let events = readTaskLog(runtime, taskId).events;
    const recorded = events.find((e) => e.type === "proof.plan.recorded");
    expect(recorded?.type).toBe("proof.plan.recorded");
    const commands =
      recorded?.type === "proof.plan.recorded" ? recorded.payload.commands : [];
    console.log(
      `[plan] ${JSON.stringify(recorded?.type === "proof.plan.recorded" ? recorded.payload.plan : null)}`,
    );
    expect(commands.length).toBeGreaterThan(0);
    for (const command of commands) expect(gate?.question).toContain(command);
    // Nothing was implemented before the approval.
    expect(
      events.some((e) => e.type === "stage.started" && e.stage === "implement"),
    ).toBe(false);

    // The person approves.
    if (gate === undefined) throw new Error("the task has no open gate");
    answerGate(runtime, gate.id, { choice: "approve" });
    const finished = await continueTask(runtime, taskId, { onEvent: print });
    expect(finished.status, finished.failureReason).toBe("completed");

    events = readTaskLog(runtime, taskId).events;
    const summary = proofSummary(events);
    expect(summary.plan?.approved).toBe(true);
    expect(summary.criteria.length).toBeGreaterThan(0);
    for (const c of summary.criteria) {
      expect(c.status, `${c.id}: ${c.reason}`).toBe("passed");
      // Proven by the runtime: it ran the proof itself, on the commit it made.
      expect(c.evidence?.runs.length, c.id).toBeGreaterThan(0);
    }
    expect(summary.allProven).toBe(true);
    const testProof = summary.criteria.find((c) => c.type === "test");
    if (testProof)
      expect(
        testProof.evidence?.runs.map((r) => [r.label, r.exitCode === 0]),
      ).toEqual([
        ["base", false],
        ["head", true],
      ]);

    // The sheet, through the CLI, from the log only.
    const out = path.join(home, "sheet.html");
    let stdout = "";
    const code = await runCli(
      ["evidence", taskId, "--no-open", "--out", out],
      { stdout: (t) => void (stdout += t), stderr: (t) => void (stdout += t) },
      { env, cwd: repo.dir },
    );
    expect(code, stdout).toBe(0);
    const html = readFileSync(out, "utf8");
    expect(html).toContain(
      `All ${summary.criteria.length} criteria proven by the runtime.`,
    );
    console.log(`[sheet] ${stdout.trim().split("\n").join(" | ")}`);

    let cost = 0;
    let turns = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    for (const e of events) {
      if (e.type !== "turn.completed") continue;
      turns += 1;
      cost += e.payload.usage?.costUsd ?? 0;
      inputTokens += e.payload.usage?.inputTokens ?? 0;
      outputTokens += e.payload.usage?.outputTokens ?? 0;
    }
    const rejected = events.filter((e) => e.type === "output.rejected").length;
    const models = [
      ...new Set(
        events.filter((e) => e.type === "turn.completed").map((e) => e.model),
      ),
    ];
    console.log(
      `[result] turns=${turns} rejected=${rejected} costUsd=${cost.toFixed(4)} inputTokens=${inputTokens} outputTokens=${outputTokens} models=${models.join(",")} criteria=${summary.criteria.map((c) => `${c.id}:${c.type}:${c.status}`).join(",")}`,
    );
  });
});
