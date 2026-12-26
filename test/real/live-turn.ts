/** One turn of an adapter with a real model in a throwaway repository, and what is kept of it. */
import { resolveAdapters } from "../../src/harness/adapters.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { HarnessError } from "../../src/harness/errors.js";
import type { TurnResult } from "../../src/model/types.js";
import { MemorySink } from "../harness/conversation-kit.js";
import { buggyRepo, cleanHostEnv, logEvent } from "./support.js";

/** The adapters and the model of each; an empty one is the agent's default. */
export const LIVE_CASES: [string, string][] = [
  ["claude-code", process.env["OFS_REAL_CLAUDE_MODEL"] ?? "claude-haiku-4-5"],
  ["codex", process.env["OFS_REAL_CODEX_MODEL"] ?? ""],
  ["opencode", process.env["OFS_REAL_OPENCODE_MODEL"] ?? ""],
  ["antigravity", process.env["OFS_REAL_ANTIGRAVITY_MODEL"] ?? ""],
];

/** The turn could not begin here. */
const NOT_HERE = new Set(["spawn-failed", "auth-required", "usage-limit"]);

/** The turn, or the code that says why this machine cannot run one of this agent. */
export async function liveTurn(
  [type, model]: [string, string],
  prompt: string,
): Promise<{ result: TurnResult; sink: MemorySink } | { notHere: string }> {
  const repo = buggyRepo();
  const driver = new AcpAgentDriver({
    adapters: resolveAdapters(undefined).adapters,
    env: cleanHostEnv(),
    turnLimits: { stallMs: 180_000 },
    onEvent: logEvent,
  });
  const sink = new MemorySink();
  try {
    const result = await driver.runTurn({
      taskId: "live",
      kind: "stage",
      worker: {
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
      },
      sessionKey: `live:${type}`,
      cwd: repo.dir,
      prompt,
      meta: {},
      results: sink,
    });
    return { result, sink };
  } catch (error) {
    if (error instanceof HarnessError && NOT_HERE.has(error.code))
      return { notHere: error.code };
    throw error;
  } finally {
    await driver.close();
    repo.cleanup();
  }
}
