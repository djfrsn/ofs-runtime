/**
 * One trivial real prompt through the `codex`, `opencode` and `antigravity` presets, to see whether each
 * works on this machine (works / needs sign-in / protocol error). Spends a little model credit.
 * Run with `npm run test:real`; never in CI. Choose cheap models with OFS_REAL_CODEX_MODEL,
 * OFS_REAL_OPENCODE_MODEL and OFS_REAL_ANTIGRAVITY_MODEL (empty: the agent's default). Never signs in.
 */
import { afterEach, describe, expect, it } from "vitest";
import { resolveAdapters } from "../../src/harness/adapters.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { HarnessError } from "../../src/harness/errors.js";
import { MemorySessionTable } from "../../src/harness/session-table.js";
import type { EffectiveWorker } from "../../src/model/types.js";
import { buggyRepo, cleanHostEnv, logEvent } from "./support.js";

const cases: [string, string][] = [
  ["codex", process.env["OFS_REAL_CODEX_MODEL"] ?? ""],
  ["opencode", process.env["OFS_REAL_OPENCODE_MODEL"] ?? ""],
  ["antigravity", process.env["OFS_REAL_ANTIGRAVITY_MODEL"] ?? ""],
];

let cleanup: (() => void) | undefined;
let driver: AcpAgentDriver | undefined;

afterEach(async () => {
  await driver?.close();
  cleanup?.();
});

describe.each(cases)("%s preset, real model", (type, model) => {
  it("answers one trivial prompt, or fails with a clear harness error", async () => {
    const repo = buggyRepo();
    cleanup = repo.cleanup;
    const worker: EffectiveWorker = {
      id: "probe",
      local: true,
      role: "custom",
      prompt: "Answer briefly.",
      harness: { type, model },
      secrets: [],
      mcpServers: {},
      requiredRepos: [],
      hooks: [],
      ext: {},
    };
    driver = new AcpAgentDriver({
      adapters: resolveAdapters(undefined).adapters,
      sessions: new MemorySessionTable(),
      env: cleanHostEnv(),
      turnLimits: { stallMs: 180_000 },
      onEvent: logEvent,
    });
    try {
      const result = await driver.runTurn({
        taskId: "probe",
        kind: "stage",
        worker,
        sessionKey: `probe:${type}`,
        cwd: repo.dir,
        prompt: "Reply with the single word OK. Do not use any tools.",
        meta: {},
      });
      console.log(
        `[${type}] WORKED stop=${result.stopReason} text=${JSON.stringify(result.text)} usage=${JSON.stringify(result.usage)}`,
      );
      expect(result.text).toMatch(/OK/i);
    } catch (error) {
      console.log(
        `[${type}] FAILED ${error instanceof HarnessError ? error.code : "unexpected"}: ${error instanceof Error ? error.message : String(error)}`,
      );
      expect(error).toBeInstanceOf(HarnessError);
    }
  });
});
