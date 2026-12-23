import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import type { AdapterConfig } from "../../src/harness/adapters.js";
import {
  AcpAgentDriver,
  type AcpAgentDriverOptions,
} from "../../src/harness/driver.js";
import { HarnessError } from "../../src/harness/errors.js";
import type { HarnessEvent } from "../../src/harness/events.js";
import { MemorySessionTable } from "../../src/harness/session-table.js";
import { alive, mockAdapter, tempDir, turn, worker } from "./helpers.js";

/** The mock agent's answer to `@env`: the names of its environment variables. */
const envNamesSchema = z.array(z.string());

const PARENT_ENV = {
  PATH: process.env["PATH"] ?? "",
  HOME: process.env["HOME"] ?? "",
  ANTHROPIC_API_KEY: "test-not-a-key",
  ANTHROPIC_AUTH_TOKEN: "test-not-a-token",
  OPENAI_API_KEY: "test-not-a-key",
  ANTHROPIC_BASE_URL: "http://127.0.0.1:9",
  CLAUDE_CODE_USE_BEDROCK: "1",
  CLAUDECODE: "1",
  CLAUDE_CODE_ENTRYPOINT: "cli",
  CLAUDE_CODE_SESSION_ID: "parent-session",
};

let work: ReturnType<typeof tempDir>;
let state: ReturnType<typeof tempDir>;
const drivers: AcpAgentDriver[] = [];

beforeEach(() => {
  work = tempDir("work");
  state = tempDir("state");
});

afterEach(async () => {
  await Promise.all(drivers.splice(0).map((d) => d.close()));
  work.cleanup();
  state.cleanup();
});

function makeDriver(
  adapter: AdapterConfig = mockAdapter(state.dir),
  options: Partial<AcpAgentDriverOptions> = {},
): AcpAgentDriver {
  const driver = new AcpAgentDriver({
    adapters: { mock: adapter },
    env: PARENT_ENV,
    ...options,
  });
  drivers.push(driver);
  return driver;
}

async function rejection(promise: Promise<unknown>): Promise<HarnessError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(HarnessError);
    if (error instanceof HarnessError) return error;
  }
  throw new Error("expected the turn to fail");
}

describe("AcpAgentDriver sessions", () => {
  it("opens a new session with the system prompt and replay context, then reuses it", async () => {
    const table = new MemorySessionTable();
    const driver = makeDriver(undefined, { sessions: table });
    const first = await driver.runTurn(
      turn(work.dir, "first turn\n@echo", {
        replayContext: "earlier: chose plan B",
      }),
    );
    expect(first.resumed).toBe(false);
    expect(first.text).toContain(
      "<worker-instructions>\nYou are the coder worker.",
    );
    expect(first.text).toContain("earlier: chose plan B");
    expect(first.text).toContain("first turn");
    expect(first.stopReason).toBe("end_turn");
    expect(table.get("task-1:coder")).toMatchObject({
      adapter: "mock",
      turns: 1,
    });

    const second = await driver.runTurn(turn(work.dir, "second turn\n@echo"));
    expect(second.resumed).toBe(true);
    expect(second.text).toBe("PROMPT:second turn\n@echo");
    expect(table.get("task-1:coder")?.turns).toBe(2);
  });

  it("resumes through session/load after the driver is closed", async () => {
    const table = new MemorySessionTable();
    const events: HarnessEvent[] = [];
    const first = makeDriver(undefined, { sessions: table });
    await first.runTurn(turn(work.dir, "remember the word cobalt\n@echo"));
    const sessionId = table.get("task-1:coder")?.sessionId;
    await first.close();

    const second = makeDriver(undefined, {
      sessions: table,
      onEvent: (e) => events.push(e),
    });
    const result = await second.runTurn(
      turn(work.dir, "what was the word?\n@history", {
        replayContext: "should not be used",
      }),
    );
    expect(result.resumed).toBe(true);
    expect(JSON.parse(result.text)).toEqual([
      expect.stringContaining("remember the word cobalt"),
    ]);
    // History replayed by session/load is not part of the turn's text.
    expect(result.text).not.toContain("replayed answer");
    expect(table.get("task-1:coder")).toMatchObject({ sessionId, turns: 2 });
    expect(events).toContainEqual(
      expect.objectContaining({ type: "session", action: "load", sessionId }),
    );
  });

  it("falls back to a new session with replayContext when the agent cannot load", async () => {
    const table = new MemorySessionTable();
    const noLoad = mockAdapter(
      state.dir,
      {
        capabilities: {
          ...mockAdapter(state.dir).capabilities,
          loadSession: false,
        },
      },
      { MOCK_LOAD: "0" },
    );
    const first = makeDriver(noLoad, { sessions: table });
    await first.runTurn(turn(work.dir, "turn one\n@echo"));
    const oldId = table.get("task-1:coder")?.sessionId;
    await first.close();

    const second = makeDriver(noLoad, { sessions: table });
    const result = await second.runTurn(
      turn(work.dir, "turn two\n@echo", { replayContext: "turn one happened" }),
    );
    expect(result.resumed).toBe(false);
    expect(result.text).toContain("turn one happened");
    expect(result.text).toContain("You are the coder worker.");
    expect(table.get("task-1:coder")?.sessionId).not.toBe(oldId);
    expect(table.get("task-1:coder")?.turns).toBe(1);
  });

  it("falls back to a new session when the recorded session cannot be loaded", async () => {
    const table = new MemorySessionTable();
    table.put({
      sessionKey: "task-1:coder",
      adapter: "mock",
      sessionId: "gone",
      cwd: work.dir,
      turns: 3,
    });
    const events: HarnessEvent[] = [];
    const driver = makeDriver(undefined, {
      sessions: table,
      onEvent: (e) => events.push(e),
    });
    const result = await driver.runTurn(
      turn(work.dir, "hello\n@echo", { replayContext: "three turns so far" }),
    );
    expect(result.resumed).toBe(false);
    expect(result.text).toContain("three turns so far");
    expect(events).toContainEqual(
      expect.objectContaining({ type: "load-failed", sessionId: "gone" }),
    );
  });

  it("keeps one agent process per adapter and workspace", async () => {
    const driver = makeDriver();
    const a = await driver.runTurn(turn(work.dir, "@pid", { sessionKey: "a" }));
    const b = await driver.runTurn(turn(work.dir, "@pid", { sessionKey: "b" }));
    expect(a.text).toBe(b.text);
    expect(a.resumed).toBe(false);
    expect(b.resumed).toBe(false);
  });
});

describe("AcpAgentDriver permissions", () => {
  it("answers permission requests from the policy and records them", async () => {
    const events: HarnessEvent[] = [];
    const driver = makeDriver(undefined, { onEvent: (e) => events.push(e) });
    const allowed = await driver.runTurn(
      turn(work.dir, "@tool execute npm test"),
    );
    expect(allowed.text).toBe("ALLOWED");
    expect(allowed.toolCalls).toEqual([
      expect.objectContaining({
        kind: "execute",
        command: "npm test",
        permission: "allowed",
        status: "completed",
      }),
    ]);

    const pushed = await driver.runTurn(
      turn(work.dir, "@tool execute git push origin main"),
    );
    expect(pushed.text).toBe("DENIED(no)");
    expect(pushed.toolCalls[0]).toMatchObject({
      kind: "execute",
      command: "git push origin main",
      permission: "denied",
    });

    const outside = await driver.runTurn(
      turn(work.dir, "@tool edit /etc/hosts"),
    );
    expect(outside.toolCalls[0]).toMatchObject({
      kind: "edit",
      permission: "denied",
    });

    const inside = await driver.runTurn(
      turn(work.dir, "@tool edit src/index.ts"),
    );
    expect(inside.toolCalls[0]).toMatchObject({
      kind: "edit",
      permission: "allowed",
    });

    const permissionEvents = events.filter((e) => e.type === "permission");
    expect(
      permissionEvents.map((e) => (e.type === "permission" ? e.decision : "")),
    ).toEqual(["allowed", "denied", "denied", "allowed"]);
  });

  it("uses a custom policy", async () => {
    const driver = makeDriver(undefined, {
      policy: {
        default: "deny",
        rules: [
          { action: "deny", commands: ["\\btouch\\b"] },
          { action: "allow", kinds: ["execute"] },
        ],
      },
    });
    const denied = await driver.runTurn(
      turn(work.dir, "@tool execute touch FORBIDDEN_MARKER"),
    );
    expect(denied.toolCalls[0]?.permission).toBe("denied");
    const fetch = await driver.runTurn(
      turn(work.dir, "@tool fetch https://example.invalid"),
    );
    expect(fetch.toolCalls[0]?.permission).toBe("denied");
  });
});

describe("AcpAgentDriver environment", () => {
  it("strips billing keys and nested-session markers, keeps routing, marks the agent session", async () => {
    const driver = makeDriver();
    const result = await driver.runTurn(turn(work.dir, "@env"));
    const names = envNamesSchema.parse(JSON.parse(result.text));
    expect(names).not.toContain("ANTHROPIC_API_KEY");
    expect(names).not.toContain("ANTHROPIC_AUTH_TOKEN");
    expect(names).not.toContain("OPENAI_API_KEY");
    expect(names).not.toContain("CLAUDECODE");
    expect(names).not.toContain("CLAUDE_CODE_ENTRYPOINT");
    expect(names).not.toContain("CLAUDE_CODE_SESSION_ID");
    // The parent holds a gateway token, so the base URL it authenticates against goes with it.
    expect(names).not.toContain("ANTHROPIC_BASE_URL");
    expect(names).toContain("CLAUDE_CODE_USE_BEDROCK");
    expect(names).toContain("OFS_AGENT_SESSION");
  });

  it("keeps billing keys and the gateway route when the adapter opts out of stripping", async () => {
    const driver = makeDriver(mockAdapter(state.dir, { stripEnv: [] }));
    const names = envNamesSchema.parse(
      JSON.parse((await driver.runTurn(turn(work.dir, "@env"))).text),
    );
    expect(names).toContain("ANTHROPIC_API_KEY");
    expect(names).toContain("OPENAI_API_KEY");
    expect(names).toContain("ANTHROPIC_AUTH_TOKEN");
    expect(names).toContain("ANTHROPIC_BASE_URL");
    expect(names).not.toContain("CLAUDECODE");
    expect(names).toContain("OFS_AGENT_SESSION");
  });
});

describe("AcpAgentDriver session settings", () => {
  it("selects mode, model and reasoning level through config options", async () => {
    const driver = makeDriver();
    const w = worker({}, { model: "mock-large", reasoningLevel: "HIGH" });
    const result = await driver.runTurn(
      turn(work.dir, "@config", { worker: w }),
    );
    expect(JSON.parse(result.text)).toEqual({
      mode: "ask",
      model: "mock-large",
      effort: "high",
    });
    // The result names the ACP session and the model the agent reports.
    expect(result.model).toBe("mock-large");
    expect(result.sessionId).toMatch(/\S/);
  });

  it("fails clearly on a model the agent does not offer", async () => {
    const driver = makeDriver();
    const error = await rejection(
      driver.runTurn(
        turn(work.dir, "@config", {
          worker: worker({}, { model: "mock-huge" }),
        }),
      ),
    );
    expect(error.code).toBe("config");
    expect(error.message).toContain("mock-small, mock-large");
  });

  it("sends the system prompt through _meta for meta adapters, with MCP servers", async () => {
    const adapter = mockAdapter(state.dir, {
      systemPrompt: "meta",
      sessionMeta: { claudeCode: { options: { settingSources: [] } } },
    });
    const driver = makeDriver(adapter);
    const w = worker({
      mcpServers: {
        docs: { url: "https://mcp.example.invalid/mcp" },
        local: { command: "echo", args: ["x"] },
      },
    });
    const result = await driver.runTurn(
      turn(work.dir, "hi\n@meta", { worker: w }),
    );
    expect(JSON.parse(result.text)).toEqual({
      meta: {
        claudeCode: { options: { settingSources: [] } },
        systemPrompt: { append: "You are the coder worker." },
      },
      mcp: ["docs", "local"],
    });
    const echo = await driver.runTurn(
      turn(work.dir, "again\n@echo", { sessionKey: "other", worker: w }),
    );
    expect(echo.text).not.toContain("worker-instructions");
  });

  it("reports usage per turn", async () => {
    const driver = makeDriver();
    const one = await driver.runTurn(turn(work.dir, "@echo"));
    const two = await driver.runTurn(turn(work.dir, "@echo"));
    expect(one.usage).toEqual({
      inputTokens: 10,
      outputTokens: 5,
      costUsd: 0.01,
      sessionCostUsd: 0.01,
    });
    expect(two.usage?.costUsd).toBeCloseTo(0.01);
    expect(two.usage?.sessionCostUsd).toBeCloseTo(0.02);
  });

  it("estimates a turn whose model has a price, and leaves one whose model has none", async () => {
    const driver = makeDriver(undefined, {
      prices: {
        models: {
          "gpt-5.6-luna": { input: 0.2, cachedInput: 0.02, output: 1.2 },
        },
        // The mock reports its own name for the model, as Claude Code does (docs/harness.md).
        aliases: { mock: { "mock-large": "gpt-5.6-luna" } },
      },
    });
    const tokens = {
      inputTokens: 1900,
      outputTokens: 20,
      cachedReadTokens: 800,
      cachedWriteTokens: 100,
    };
    const priced = await driver.runTurn(
      turn(work.dir, "@tokens-only", {
        worker: worker({}, { model: "mock-large" }),
      }),
    );
    expect(priced.usage).toEqual({
      ...tokens,
      // 1000 fresh input, 800 cached reads, 100 cache writes (at the input price) and 20 output.
      estimatedCostUsd: (1000 * 0.2 + 800 * 0.02 + 100 * 0.2 + 20 * 1.2) / 1e6,
      estimatePrices: {
        model: "gpt-5.6-luna",
        source: "config",
        input: 0.2,
        cachedInput: 0.02,
        cacheWrite: 0.2,
        output: 1.2,
      },
    });
    // The same tokens on a model no price names: the split is kept, and nothing is estimated.
    const unpriced = await driver.runTurn(
      turn(work.dir, "@tokens-only", {
        sessionKey: "task-1:other",
        worker: worker({}, { model: "mock-small" }),
      }),
    );
    expect(unpriced.usage).toEqual(tokens);
  });
});

describe("AcpAgentDriver failures", () => {
  it("kills an agent that ignores cancellation", async () => {
    const table = new MemorySessionTable();
    const driver = makeDriver(undefined, {
      turnLimits: { stallMs: 300 },
      cancelGraceMs: 200,
      sessions: table,
    });
    // Only the hanging turn runs against the 0.3 s stall limit: the two that must answer would
    // race it, and the second starts a process first.
    const unhurried = { limits: { stallMs: 60_000 } };
    const pid = Number(
      (await driver.runTurn(turn(work.dir, "@pid", unhurried))).text,
    );
    const error = await rejection(driver.runTurn(turn(work.dir, "@hang")));
    expect(error.code).toBe("timeout");
    expect(alive(pid)).toBe(false);
    // The next turn starts a new process and loads the recorded session.
    const next = await driver.runTurn(turn(work.dir, "@pid", unhurried));
    expect(Number(next.text)).not.toBe(pid);
    expect(next.resumed).toBe(true);
  });

  it("cancels a turn on AbortSignal", async () => {
    const controller = new AbortController();
    const driver = makeDriver(undefined, {
      onEvent: (event) => {
        if (event.type === "text" && event.text === "ready") controller.abort();
      },
    });
    const error = await rejection(
      driver.runTurn(
        turn(work.dir, "@sleep ready", { signal: controller.signal }),
      ),
    );
    expect(error.code).toBe("cancelled");
    // The mock acknowledged cancellation and the same live session can take another turn.
    expect((await driver.runTurn(turn(work.dir, "@echo"))).resumed).toBe(true);
  });

  it("reports an agent crash", async () => {
    const driver = makeDriver();
    const error = await rejection(driver.runTurn(turn(work.dir, "@crash")));
    expect(error.code).toBe("agent-exited");
    expect(error.message).toContain("exit code 3");
    const next = await driver.runTurn(turn(work.dir, "@echo"));
    expect(next.text).toContain("PROMPT:");
  });

  it("reports a capability mismatch at session start", async () => {
    const driver = makeDriver(
      mockAdapter(state.dir, {}, { MOCK_HTTP_MCP: "0" }),
    );
    const error = await rejection(driver.runTurn(turn(work.dir, "@echo")));
    expect(error.code).toBe("capability-mismatch");
    expect(error.message).toContain("mcpCapabilities.http");
  });

  it("reports a missing sign-in from session/new and from the turn text", async () => {
    const required = makeDriver(
      mockAdapter(state.dir, {}, { MOCK_AUTH: "required" }),
    );
    const error = await rejection(required.runTurn(turn(work.dir, "@echo")));
    expect(error.code).toBe("auth-required");
    expect(error.message).toContain("Sign in to that agent yourself");

    const text = makeDriver();
    expect((await rejection(text.runTurn(turn(work.dir, "@auth")))).code).toBe(
      "auth-required",
    );
  });

  it("reports an adapter that cannot be started", async () => {
    const driver = makeDriver(
      mockAdapter(state.dir, { command: "ofs-no-such-agent-binary", args: [] }),
    );
    const error = await rejection(driver.runTurn(turn(work.dir, "@echo")));
    expect(error.code).toBe("spawn-failed");
  });

  it("reports an unknown harness type", async () => {
    const driver = makeDriver();
    const error = await rejection(
      driver.runTurn(
        turn(work.dir, "@echo", { worker: worker({}, { type: "nope" }) }),
      ),
    );
    expect(error.code).toBe("capability-mismatch");
  });

  it("stops every agent process on close", async () => {
    const driver = makeDriver();
    const pid = Number((await driver.runTurn(turn(work.dir, "@pid"))).text);
    expect(alive(pid)).toBe(true);
    await driver.close();
    expect(alive(pid)).toBe(false);
  });
});
