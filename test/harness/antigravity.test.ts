// @module-tag protection
/**
 * The preset of Antigravity, and the forms of its messages the runtime reads. The messages are the
 * ones `agy` 1.6.4 sent in the trial (docs/harness.md, "Antigravity"); nothing here starts it.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  builtinAdapters,
  locateAdapter,
  resolveAdapters,
} from "../../src/harness/adapters.js";
import { attendedOnly } from "../../src/harness/attended.js";
import { AcpAgentDriver } from "../../src/harness/driver.js";
import { MemorySessionTable } from "../../src/harness/session-table.js";
import { stripFor } from "../../src/harness/env.js";
import {
  toolCommand,
  toolName,
  toolPaths,
} from "../../src/harness/tool-call.js";
import { mockAdapter, tempDir, turn } from "./helpers.js";

let work: ReturnType<typeof tempDir>;
let state: ReturnType<typeof tempDir>;

beforeEach(() => {
  work = tempDir("work");
  state = tempDir("state");
});

afterEach(() => {
  work.cleanup();
  state.cleanup();
});

const preset = builtinAdapters()["antigravity"]!;
/** The preset on a machine whose config sets `stripEnv`. */
const set = (stripEnv: boolean) =>
  resolveAdapters({ antigravity: { stripEnv } }).adapters["antigravity"]!;

describe("the antigravity preset", () => {
  it("starts agy in a folder of its own and in the mode in which it asks", () => {
    expect(preset).toMatchObject({
      command: "agy",
      args: ["acp", "--gemini-dir", ".gemini/ofs-runtime"],
      mode: "default",
      capabilities: { permissionRequests: true, loadSession: true },
    });
  });

  it("is given no Gemini key, unless the machine says so", () => {
    const keys = { GEMINI_API_KEY: "x", GOOGLE_API_KEY: "x" };
    expect(stripFor(preset, keys)).toEqual([
      "GEMINI_API_KEY",
      "GOOGLE_API_KEY",
    ]);
    expect(stripFor(set(false), keys)).toEqual([]);
    // `true` is the default billing keys and the preset's own.
    expect(set(true).stripEnv).toEqual([
      "ANTHROPIC_API_KEY",
      "ANTHROPIC_AUTH_TOKEN",
      "OPENAI_API_KEY",
      "GEMINI_API_KEY",
      "GOOGLE_API_KEY",
    ]);
  });

  it("is for attended work only, unless a key reaches it", () => {
    const key = { GOOGLE_API_KEY: "x" };
    expect(attendedOnly(preset, {})).toBe(true);
    expect(attendedOnly(preset, key)).toBe(true);
    expect(attendedOnly(set(false), {})).toBe(true);
    expect(attendedOnly(set(false), { GEMINI_API_KEY: " " })).toBe(true);
    expect(attendedOnly(set(false), key)).toBe(false);
    expect(attendedOnly({ ...preset, env: key }, {})).toBe(false);
    for (const [name, adapter] of Object.entries(builtinAdapters()))
      expect(attendedOnly(adapter, {}), name).toBe(name === "antigravity");
  });

  it("keeps what the machine config cannot say when an entry overrides a field", () => {
    const { adapters } = resolveAdapters({ antigravity: { env: { A: "b" } } });
    expect(adapters["antigravity"]).toMatchObject({
      ways: {
        metaName: "antigravity",
        endsOnRefusal: true,
        echoesAnswers: true,
      },
    });
  });

  it("is missing on a machine without agy", () => {
    expect(locateAdapter(preset, { PATH: work.dir }).found).toBe(false);
  });
});

it("gives the system prompt under the agent's own name in _meta, for a new session and a loaded one", async () => {
  const adapter = mockAdapter(state.dir, {
    systemPrompt: "meta",
    ways: { metaName: "antigravity" },
  });
  // The second driver has the first one's sessions and an agent process of its own.
  const sessions = new MemorySessionTable();
  const meta = async () => {
    const driver = new AcpAgentDriver({
      adapters: { mock: adapter },
      env: { PATH: process.env["PATH"] ?? "", HOME: process.env["HOME"] ?? "" },
      sessions,
    });
    try {
      return await driver.runTurn(turn(work.dir, "@meta"));
    } finally {
      await driver.close();
    }
  };
  const first = await meta();
  const loaded = await meta();
  expect([first.resumed, loaded.resumed]).toEqual([false, true]);
  for (const { text } of [first, loaded])
    expect(JSON.parse(text)).toMatchObject({
      meta: {
        antigravity: { systemPrompt: { append: "You are the coder worker." } },
      },
    });
});

describe("a tool call of Antigravity", () => {
  it("states its command and its path in fields of its own", () => {
    const run = {
      name: "run_command",
      kind: "execute" as const,
      title: "Run the tests",
      rawInput: { CommandLine: "npm test", WaitMsBeforeAsync: 500 },
    };
    expect(toolCommand(run)).toBe("npm test");
    expect(toolName(run)).toBe("run_command");
    expect(toolPaths({ kind: "read", rawInput: { Path: "/w/a.txt" } })).toEqual(
      ["/w/a.txt"],
    );
  });

  it("names a tool of an MCP server as the rules of a policy do", () => {
    const call = {
      name: "call_mcp_tool",
      kind: "execute" as const,
      title: "MCP Tool secret_word",
      rawInput: { ServerName: "deploy", ToolName: "production" },
    };
    expect(toolName(call)).toBe("mcp__deploy__production");
    // Without both names it is what it says it is.
    expect(toolName({ ...call, rawInput: {} })).toBe("call_mcp_tool");
  });
});
