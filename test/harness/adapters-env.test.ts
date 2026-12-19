import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  builtinAdapters,
  claudeAdapterEntry,
  resolveAdapters,
} from "../../src/harness/adapters.js";
import {
  buildAgentEnv,
  DEFAULT_BILLING_KEYS,
  NESTED_SESSION_MARKERS,
} from "../../src/harness/env.js";

describe("adapter presets", () => {
  it("starts the Claude adapter from this package, never from PATH", () => {
    const claude = builtinAdapters()["claude-code"]!;
    expect(claude.command).toBe(process.execPath);
    expect(claude.args).toEqual([claudeAdapterEntry()]);
    expect(existsSync(claudeAdapterEntry())).toBe(true);
    expect(claudeAdapterEntry().split(path.sep).join("/")).toContain(
      "node_modules/@agentclientprotocol/claude-agent-acp/dist/index.js",
    );
  });

  it("names codex and opencode commands", () => {
    const presets = builtinAdapters();
    expect([presets["codex"]?.command, presets["codex"]?.args]).toEqual([
      "codex-acp",
      [],
    ]);
    expect([presets["opencode"]?.command, presets["opencode"]?.args]).toEqual([
      "opencode",
      ["acp"],
    ]);
    expect(presets["codex"]?.stripEnv).toEqual(["OPENAI_API_KEY"]);
    expect(presets["claude-code"]?.stripEnv).toEqual([
      "ANTHROPIC_API_KEY",
      "ANTHROPIC_AUTH_TOKEN",
    ]);
  });
});

describe("resolveAdapters", () => {
  it("returns the presets without overrides", () => {
    const { adapters, diagnostics } = resolveAdapters(undefined);
    expect(Object.keys(adapters).toSorted()).toEqual([
      "claude-code",
      "codex",
      "opencode",
    ]);
    expect(diagnostics).toEqual([]);
  });

  it("overrides only the fields an entry sets", () => {
    const { adapters } = resolveAdapters({
      "claude-code": {
        stripEnv: false,
        env: { ANTHROPIC_MODEL: "claude-haiku-4-5" },
      },
    });
    const claude = adapters["claude-code"]!;
    expect(claude.stripEnv).toEqual([]);
    expect(claude.env).toEqual({ ANTHROPIC_MODEL: "claude-haiku-4-5" });
    expect(claude.command).toBe(process.execPath);
    expect(claude.capabilities.loadSession).toBe(true);
  });

  it("adds a new adapter by config alone", () => {
    const { adapters, diagnostics } = resolveAdapters({
      gemini: {
        command: "gemini",
        args: ["--experimental-acp"],
        capabilities: {
          loadSession: true,
          permissionRequests: true,
          mcp: { stdio: true },
        },
      },
    });
    expect(diagnostics).toEqual([]);
    expect(adapters["gemini"]).toMatchObject({
      command: "gemini",
      args: ["--experimental-acp"],
      stripEnv: [...DEFAULT_BILLING_KEYS],
      capabilities: {
        loadSession: true,
        permissionRequests: true,
        mcp: { stdio: true, http: false, sse: false },
        hooks: [],
      },
      systemPrompt: "prompt",
    });
  });

  it("reports invalid entries", () => {
    expect(resolveAdapters({ x: { args: [] } }).diagnostics[0]?.code).toBe(
      "adapters/missing-command",
    );
    expect(
      resolveAdapters({ codex: { stripEnv: "yes" } }).diagnostics[0]?.code,
    ).toBe("adapters/invalid");
    expect(
      resolveAdapters({ codex: { unknownField: 1 } }).diagnostics[0]?.code,
    ).toBe("adapters/invalid");
    expect(resolveAdapters(["x"]).diagnostics[0]?.code).toBe(
      "adapters/invalid",
    );
  });
});

describe("buildAgentEnv", () => {
  const parent = {
    PATH: "/bin",
    ANTHROPIC_API_KEY: "k",
    ANTHROPIC_BASE_URL: "u",
    CLAUDE_CODE_USE_VERTEX: "1",
    AWS_PROFILE: "p",
    CLAUDE_CONFIG_DIR: "c",
    CLAUDECODE: "1",
    CLAUDE_CODE_ENTRYPOINT: "cli",
    UNSET: undefined,
  };

  it("removes the strip list and nested-session markers, keeps routing, sets the agent marker", () => {
    const env = buildAgentEnv(parent, {
      strip: ["ANTHROPIC_API_KEY"],
      extra: { EXTRA: "x" },
    });
    expect(Object.keys(env).toSorted()).toEqual(
      [
        "ANTHROPIC_BASE_URL",
        "AWS_PROFILE",
        "CLAUDE_CODE_USE_VERTEX",
        "CLAUDE_CONFIG_DIR",
        "EXTRA",
        "OFS_AGENT_SESSION",
        "PATH",
      ].toSorted(),
    );
    expect(env["OFS_AGENT_SESSION"]).toBe("1");
  });

  it("keeps billing keys when the strip list is empty", () => {
    expect(buildAgentEnv(parent, { strip: [] })).toHaveProperty(
      "ANTHROPIC_API_KEY",
    );
  });

  it("with the Claude preset: the subscription token stays, API billing keys go", () => {
    const preset = builtinAdapters()["claude-code"];
    const strip = Array.isArray(preset?.stripEnv) ? preset.stripEnv : [];
    const env = buildAgentEnv(
      {
        PATH: "/bin",
        CLAUDE_CODE_OAUTH_TOKEN: "subscription",
        ANTHROPIC_API_KEY: "api",
        ANTHROPIC_AUTH_TOKEN: "bearer",
      },
      { strip },
    );
    expect(env["CLAUDE_CODE_OAUTH_TOKEN"]).toBe("subscription");
    expect(env).not.toHaveProperty("ANTHROPIC_API_KEY");
    expect(env).not.toHaveProperty("ANTHROPIC_AUTH_TOKEN");
    // The token is not one of the markers of a parent Claude Code session either.
    expect(NESTED_SESSION_MARKERS).not.toContain("CLAUDE_CODE_OAUTH_TOKEN");
  });

  it("always removes the nested-session markers", () => {
    const env = buildAgentEnv(
      Object.fromEntries(NESTED_SESSION_MARKERS.map((n) => [n, "x"])),
      { strip: [] },
    );
    expect(Object.keys(env)).toEqual(["OFS_AGENT_SESSION"]);
  });
});
