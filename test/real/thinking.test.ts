// @module-tag ordinary
/**
 * One short turn of each adapter in which the model has to think, to see that its thinking is kept,
 * in what form, and what the turn cost. Spends a little model credit. Run with
 * `npm run test:real -- test/real/thinking.test.ts`; never in CI. The models are chosen with
 * OFS_REAL_CLAUDE_MODEL and the variables of `presets.test.ts`. An agent that is not installed or
 * not signed in is skipped. Codex sends headings, and not in every turn.
 */
import { afterEach, describe, expect, it } from "vitest";
import { resolveAdapters } from "../../src/harness/adapters.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { HarnessError } from "../../src/harness/errors.js";
import type { TurnResult } from "../../src/model/types.js";
import { MemorySink } from "../harness/conversation-kit.js";
import { buggyRepo, cleanHostEnv, logEvent } from "./support.js";

const cases: [string, string][] = [
  ["claude-code", process.env["OFS_REAL_CLAUDE_MODEL"] ?? "claude-haiku-4-5"],
  ["codex", process.env["OFS_REAL_CODEX_MODEL"] ?? ""],
  ["opencode", process.env["OFS_REAL_OPENCODE_MODEL"] ?? ""],
  ["antigravity", process.env["OFS_REAL_ANTIGRAVITY_MODEL"] ?? ""],
];
const PROMPT =
  "Read math.mjs with a tool. Then, without tools: how many ordered triples (a,b,c) of positive integers with a<b<c have a+b+c=30 and a product divisible by 10? Think step by step, then reply with the number only.";
/** The turn could not begin here. */
const NOT_HERE = new Set(["spawn-failed", "auth-required", "usage-limit"]);

let cleanup: (() => void) | undefined;
let driver: AcpAgentDriver | undefined;

afterEach(async () => {
  await driver?.close();
  cleanup?.();
});

describe.each(cases)("the thinking of %s, real model", (type, model) => {
  it("is in the record of the turn", async (t) => {
    const repo = buggyRepo();
    cleanup = repo.cleanup;
    driver = new AcpAgentDriver({
      adapters: resolveAdapters(undefined).adapters,
      env: cleanHostEnv(),
      turnLimits: { stallMs: 180_000 },
      onEvent: logEvent,
    });
    const sink = new MemorySink();
    const began = Date.now();
    let result: TurnResult;
    try {
      result = await driver.runTurn({
        taskId: "thinking",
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
        sessionKey: `thinking:${type}`,
        cwd: repo.dir,
        prompt: PROMPT,
        meta: {},
        results: sink,
      });
    } catch (error) {
      if (!(error instanceof HarnessError) || !NOT_HERE.has(error.code))
        throw error;
      return t.skip(`${type}: ${error.code}`);
    }
    const entries = result.conversation ?? [];
    const thoughts = entries.flatMap((entry) =>
      entry.type === "thinking" ? [sink.text(entry.text)] : [],
    );
    console.log(
      `[${type}] ${Date.now() - began} ms, usage=${JSON.stringify(result.usage)}, thoughts of ${thoughts.map((text) => text.length).join(", ") || "none"} characters: ${JSON.stringify(thoughts[0]?.slice(0, 200))}`,
    );
    expect(entries.map((entry) => entry.type)).toContain("call");
    if (type !== "codex") expect(thoughts.join("").trim()).not.toBe("");
  });
});
