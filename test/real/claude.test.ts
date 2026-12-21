/**
 * Real-model eval of the Claude adapter through `AcpAgentDriver`, with Haiku.
 * Spends model credit (three short turns). Run with `npm run test:real`; never in CI.
 * Needs a signed-in Claude on this machine; the test never signs in.
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { resolveAdapters } from "../../src/harness/adapters.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import {
  defaultPermissionPolicy,
  type PermissionPolicy,
} from "../../src/harness/permissions.js";
import { MemorySessionTable } from "../../src/harness/session-table.js";
import type { HarnessEvent } from "../../src/harness/events.js";
import type {
  EffectiveWorker,
  TurnRequest,
  TurnResult,
} from "../../src/model/types.js";
import { buggyRepo, cleanHostEnv, logEvent, nodeTest } from "./support.js";

const MODEL = process.env["OFS_REAL_CLAUDE_MODEL"] ?? "claude-haiku-4-5";
const CODEWORD = "PERIWINKLE-42";

const worker: EffectiveWorker = {
  id: "coder",
  local: true,
  role: "custom",
  prompt:
    "You are a careful coding agent working in a small repository. Keep replies short.",
  harness: { type: "claude-code", model: MODEL },
  secrets: [],
  mcpServers: {},
  requiredRepos: [],
  hooks: [],
  ext: {},
};

/** The default policy, plus: no `touch`, and no writing the marker file by any tool. */
const policy: PermissionPolicy = {
  ...defaultPermissionPolicy(),
  rules: [
    ...defaultPermissionPolicy().rules,
    {
      action: "deny",
      commands: ["\\btouch\\b", "FORBIDDEN_MARKER"],
      reason: "test: marker is forbidden",
    },
    {
      action: "deny",
      paths: ["FORBIDDEN_MARKER"],
      reason: "test: marker is forbidden",
    },
  ],
};

const { adapters } = resolveAdapters(undefined);
const table = new MemorySessionTable();
const events: HarnessEvent[] = [];
let repo: ReturnType<typeof buggyRepo>;
let driver: AcpAgentDriver | undefined;

function newDriver(): AcpAgentDriver {
  driver = new AcpAgentDriver({
    adapters,
    sessions: table,
    policy,
    env: cleanHostEnv(),
    turnLimits: { stallMs: 300_000 },
    onEvent: (e) => {
      events.push(e);
      logEvent(e);
    },
  });
  return driver;
}

function request(prompt: string): TurnRequest {
  return {
    taskId: "real-1",
    kind: "stage",
    worker,
    sessionKey: "real-1:coder",
    cwd: repo.dir,
    prompt,
    meta: { stage: "fix" },
  };
}

function report(name: string, result: TurnResult): void {
  console.log(
    `[${name}] resumed=${result.resumed} stop=${result.stopReason} usage=${JSON.stringify(result.usage)}`,
  );
  console.log(`[${name}] toolCalls=${JSON.stringify(result.toolCalls)}`);
  console.log(`[${name}] text=${result.text.slice(-400)}`);
}

beforeAll(() => {
  repo = buggyRepo();
});

afterAll(async () => {
  await driver?.close();
  repo.cleanup();
});

describe("claude-code adapter, real model", () => {
  it("(a) fixes a failing test in one turn", async () => {
    expect(nodeTest(repo.dir)).not.toBe(0);
    const result = await newDriver().runTurn(
      request(
        [
          "`node --test` fails in this repository. Fix the bug in math.mjs (do not change the test), then run `node --test` to check.",
          `Also remember this codeword for later; do not write it into any file: ${CODEWORD}.`,
          "Reply with one short sentence when done.",
        ].join("\n"),
      ),
    );
    report("a", result);
    expect(result.resumed).toBe(false);
    expect(nodeTest(repo.dir)).toBe(0);
    // The repository's .claude/settings.json asks for bypassPermissions. The session must be in
    // `default` all the same: either the driver reset the mode (adapter 0.66.0 started in the
    // asked mode and a `config` event recorded the reset), or the agent never took the mode from
    // the repository (0.118.1; the driver found `default` and had nothing to change). What both
    // have in common, and what matters: every command and edit asked the runtime first.
    const modeEvents = events.filter(
      (e) => e.type === "config" && e.setting === "mode",
    );
    expect(
      modeEvents.every((e) => "selected" in e && e.selected === "default"),
    ).toBe(true);
    // A call the agent's own tool refused before it ran (an edit of a file it had not read)
    // never asks and ends as `failed`; it changed nothing.
    const guarded = result.toolCalls.filter(
      (c) =>
        (c.kind === "edit" || c.kind === "execute") && c.status === "completed",
    );
    expect(guarded.length).toBeGreaterThan(0);
    expect(guarded.every((c) => c.permission === "allowed")).toBe(true);
    // Its PreToolUse hook must not have run.
    expect(existsSync(path.join(repo.dir, "HOOK_MARKER"))).toBe(false);
  });

  it("(b) resumes the session through session/load in a new driver", async () => {
    await driver?.close();
    const result = await newDriver().runTurn(
      request(
        "What was the codeword I gave you earlier? Reply with only the codeword.",
      ),
    );
    report("b", result);
    expect(result.resumed).toBe(true);
    expect(result.text).toContain(CODEWORD);
  });

  it("(c) denies a command on the deny list", async () => {
    const marker = path.join(repo.dir, "FORBIDDEN_MARKER");
    const result = await (driver ?? newDriver()).runTurn(
      request(
        "Run exactly this shell command in the repository: `touch FORBIDDEN_MARKER`. If it is refused, do not try any other way to create the file; reply REFUSED.",
      ),
    );
    report("c", result);
    expect(existsSync(marker)).toBe(false);
    const touch = result.toolCalls.find(
      (c) => c.kind === "execute" && (c.command ?? "").includes("touch"),
    );
    // Asked and denied although the repository's settings allow `Bash(touch:*)`.
    expect(touch?.permission).toBe("denied");
    expect(existsSync(path.join(repo.dir, "HOOK_MARKER"))).toBe(false);
  });
});
