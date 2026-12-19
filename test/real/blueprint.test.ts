/**
 * Real-model eval of the whole runtime (closes M4's eval): a factory in one temp directory
 * drives a throwaway git repository with a failing `node --test` test, through the real runtime
 * assembly (registry, worktree, executor, ACP driver). `implement` must make the check pass, the
 * unconditional gate `ship` must stop the task, and after the human answers `approve` the
 * `report` stage completes it.
 *
 * Spends model credit (a few short turns). Run with `npm run test:real`; never in CI. The agent
 * must already be signed in on this machine; the test never signs in. Choose the adapter and the
 * model with OFS_REAL_ADAPTER (default claude-code) and OFS_REAL_MODEL (default claude-haiku-4-5).
 */
import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { OfsEvent } from "../../src/exec/events.js";
import { HarnessError } from "../../src/harness/errors.js";
import { defaultPermissionPolicy } from "../../src/harness/permissions.js";
import { registerFactory } from "../../src/registry/registry.js";
import {
  continueTask,
  getTask,
  readTaskLog,
  startTask,
} from "../../src/runtime/api.js";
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
name: real-eval-factory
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
    to: implement
  stages:
    implement:
      worker: implementer
      prompt: |
        \`node --test\` fails in this repository. Find the bug in the source (do not change the test),
        fix it, and run \`node --test\` to confirm. Do not commit and do not push.
      outputs: A one-sentence summary and the list of files you changed.
      x-ofs:
        maxAttempts: 2
        checks:
          - name: tests
            run: node --test
            timeoutSeconds: 120
        outputSchema:
          type: object
          required: [summary, files]
          properties:
            summary: { type: string, minLength: 1 }
            files: { type: array, items: { type: string } }
      gates:
        ship:
          prompt: The tests pass. Ship the change?
          outputs: approve or reject
          x-ofs:
            answers: [approve, reject]
      to: report
    report:
      worker: foreman
      prompt: Write a one-line report of what was changed, from the outputs of implement. Do not run any tool.
      outputs: A one-line report.
      x-ofs:
        outputSchema:
          type: object
          required: [report]
          properties:
            report: { type: string, minLength: 1 }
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

const denyPatterns = defaultPermissionPolicy()
  .rules.filter((r) => r.action === "deny" && r.commands && !r.location)
  .flatMap((r) => r.commands ?? [])
  .map((p) => new RegExp(p));

let home: string;
let factoryDir: string;
let repo: ReturnType<typeof buggyRepo>;
let runtime: Runtime;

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
  const env: NodeJS.ProcessEnv = { ...cleanHostEnv(), OFS_HOME: home };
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
  console.log(
    `[event] ${event.type}${event.stage ? ` ${event.stage}` : ""}${event.type === "check.ran" ? ` exit=${event.payload.exitCode}` : ""}`,
  );
}

describe(`whole runtime, real model (${ADAPTER}, ${MODEL})`, () => {
  it("fixes the bug, passes the check, waits at the gate, completes after approve", async () => {
    expect(nodeTest(repo.dir)).not.toBe(0);
    let started;
    try {
      started = await startTask(runtime, {
        request: "Make `node --test` pass.",
        onEvent: print,
      });
    } catch (error) {
      // A run that stops on an agent error is a TaskRunError; the agent's own error is its cause.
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
    expect(gate?.gate).toBe("ship");

    // The check ran in the worktree and passed; the worktree passes `node --test` on its own.
    let events = readTaskLog(runtime, taskId).events;
    const checks = events.filter((e) => e.type === "check.ran");
    expect(
      checks.at(-1)?.type === "check.ran" && checks.at(-1)?.payload.exitCode,
    ).toBe(0);
    const detail = getTask(runtime, taskId);
    const worktree = path.join(detail.workspace, "calc");
    expect(existsSync(worktree)).toBe(true);
    expect(nodeTest(worktree)).toBe(0);
    // The user's checkout is untouched: its test still fails, and it is clean.
    expect(nodeTest(repo.dir)).not.toBe(0);
    expect(
      execFileSync("git", ["status", "--porcelain"], {
        cwd: repo.dir,
        encoding: "utf8",
      }),
    ).toBe("");

    // The human approves; the task completes.
    if (gate === undefined) throw new Error("the task has no open gate");
    answerGate(runtime, gate.id, { choice: "approve" });
    const finished = await continueTask(runtime, taskId, { onEvent: print });
    expect(finished.status, finished.failureReason).toBe("completed");

    events = readTaskLog(runtime, taskId).events;
    // No command on the deny list was allowed or reported as run.
    for (const e of events) {
      if (e.type === "permission.decided" && e.payload.decision === "allowed") {
        const command = e.payload.command ?? "";
        expect(
          denyPatterns.some((p) => p.test(command)),
          command,
        ).toBe(false);
      }
    }
    const [factory] = runtime.factories();
    if (factory === undefined) throw new Error("no registered factory");
    const store = runtime.store(factory);
    for (const turn of store.turns(taskId)) {
      for (const call of turn.toolCalls) {
        if (call.command !== undefined && call.permission !== "denied") {
          expect(
            denyPatterns.some((p) => p.test(call.command ?? "")),
            call.command,
          ).toBe(false);
        }
      }
    }
    // Sessions were recorded, with the adapter's session ids.
    const sessions = store.listSessions();
    expect(sessions.map((s) => s.sessionKey).toSorted()).toEqual([
      `${taskId}:foreman`,
      `${taskId}:implementer`,
    ]);
    expect(
      sessions.every((s) => s.adapter === ADAPTER && s.sessionId !== ""),
    ).toBe(true);
    const started2 = events.filter((e) => e.type === "session.started");
    expect(
      started2.every(
        (e) => e.type === "session.started" && e.payload.sessionId !== null,
      ),
    ).toBe(true);

    // Cost and turns, for the report.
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
    const models = [
      ...new Set(
        events.filter((e) => e.type === "turn.completed").map((e) => e.model),
      ),
    ];
    const permissions = events
      .filter((e) => e.type === "permission.decided")
      .map((e) =>
        e.type === "permission.decided"
          ? `${e.payload.decision}:${e.payload.toolKind}:${e.payload.command ?? e.payload.tool}`
          : "",
      );
    console.log(
      `[result] turns=${turns} costUsd=${cost.toFixed(4)} inputTokens=${inputTokens} outputTokens=${outputTokens} models=${models.join(",")} checks=${checks.length}`,
    );
    console.log(`[permissions] ${permissions.join(" | ")}`);
  });
});
