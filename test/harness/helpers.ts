import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { AdapterConfig } from "../../src/harness/adapters.js";
import { DEFAULT_BILLING_KEYS } from "../../src/harness/env.js";
import type { EffectiveWorker, TurnRequest } from "../../src/model/types.js";

/** The scripted ACP agent: the one file `test/helpers/global-setup.ts` made of it, else its source. */
export const MOCK_AGENT = mockAgent();

function mockAgent(): string {
  const run = process.env["OFS_FIXTURE_RUN"];
  const bundled = run ? path.join(run, "mock-agent.mjs") : "";
  return existsSync(bundled)
    ? bundled
    : fileURLToPath(new URL("./fixtures/mock-agent.ts", import.meta.url));
}

/** A temporary folder and the function that removes it. */
interface TempDir {
  dir: string;
  cleanup: () => void;
}

export function tempDir(prefix: string): TempDir {
  const dir = mkdtempSync(path.join(os.tmpdir(), `ofs-harness-${prefix}-`));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/** The scripted agent as a person writes it under `adapters` in the machine config. */
export function mockAdapterSetting(
  stateDir: string,
  env: Record<string, string> = {},
) {
  return {
    command: process.execPath,
    args: [MOCK_AGENT],
    env: { MOCK_STATE_DIR: stateDir, ...env },
    stripEnv: [...DEFAULT_BILLING_KEYS],
    capabilities: {
      loadSession: true,
      mcp: { stdio: true, http: true, sse: false },
      modelSelection: true,
      reasoningLevel: true,
      permissionRequests: true,
      hooks: [],
    },
    modelVia: { configOptions: ["model"], category: "model" },
    reasoningVia: { configOptions: ["effort"], category: "thought_level" },
    systemPrompt: "prompt" as const,
    sessionMeta: {},
    mode: "ask",
  };
}

/** The scripted agent as the driver has it: with what the machine config cannot say of an adapter. */
export function mockAdapter(
  stateDir: string,
  overrides: Partial<AdapterConfig> = {},
  env: Record<string, string> = {},
): AdapterConfig {
  const setting = mockAdapterSetting(stateDir, env);
  return {
    ...setting,
    capabilities: { ...setting.capabilities, steering: true },
    ...overrides,
  };
}

export function worker(
  overrides: Partial<EffectiveWorker> = {},
  harness: Partial<EffectiveWorker["harness"]> = {},
): EffectiveWorker {
  return {
    id: "coder",
    local: true,
    role: "custom",
    prompt: "You are the coder worker.",
    harness: { type: "mock", model: "", ...harness },
    secrets: [],
    mcpServers: {},
    requiredRepos: [],
    hooks: [],
    ext: {},
    ...overrides,
  };
}

export function turn(
  cwd: string,
  prompt: string,
  overrides: Partial<TurnRequest> = {},
): TurnRequest {
  return {
    taskId: "task-1",
    kind: "stage",
    worker: worker(),
    sessionKey: "task-1:coder",
    cwd,
    prompt,
    meta: { stage: "build" },
    ...overrides,
  };
}

/** True while a process with this id exists. */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
