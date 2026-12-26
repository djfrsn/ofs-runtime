// @module-tag protection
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

  it("asks Claude Code for the text of its thinking, unless the machine config says otherwise", () => {
    const name = "CLAUDE_CODE_THINKING_DISPLAY";
    const env = { [name]: "omitted" };
    expect(builtinAdapters()["claude-code"]?.env[name]).toBe("summarized");
    const { adapters } = resolveAdapters({ "claude-code": { env } });
    expect(adapters["claude-code"]?.env[name]).toBe("omitted");
  });

  it("says which agents send a summary of their thinking", () => {
    const summed = Object.entries(builtinAdapters())
      .filter(([, { thinking }]) => thinking === "summary")
      .map(([name]) => name);
    expect(summed.toSorted()).toEqual(["antigravity", "claude-code", "codex"]);
  });

  it("declares no SSE for OpenCode, which reports none and would start no turn", () => {
    const { mcp } = builtinAdapters()["opencode"]!.capabilities;
    expect(mcp).toEqual({ stdio: true, http: true, sse: false });
  });

  it("says that codex asks for no permission, and that the others do", () => {
    const presets = builtinAdapters();
    // Codex runs in its own default mode (no `mode`, no `sessionMeta`) and has never sent
    // `session/request_permission` in a real turn, so the runtime's policy decides nothing.
    expect(presets["codex"]?.capabilities.permissionRequests).toBe(false);
    expect(presets["codex"]?.mode).toBeUndefined();
    expect(presets["codex"]?.sessionMeta).toEqual({});
    expect(presets["claude-code"]?.capabilities.permissionRequests).toBe(true);
    expect(presets["opencode"]?.capabilities.permissionRequests).toBe(true);
    expect(presets["antigravity"]?.capabilities.permissionRequests).toBe(true);
  });
});

describe("resolveAdapters", () => {
  it("returns the presets without overrides", () => {
    const { adapters, diagnostics } = resolveAdapters(undefined);
    expect(Object.keys(adapters).toSorted()).toEqual([
      "antigravity",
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
    expect(claude.env).toEqual({
      ANTHROPIC_MODEL: "claude-haiku-4-5",
      CLAUDE_CODE_THINKING_DISPLAY: "summarized",
    });
    expect(claude.command).toBe(process.execPath);
    expect(claude.capabilities.loadSession).toBe(true);
  });

  it("adds a new adapter by config alone", () => {
    const { adapters, diagnostics } = resolveAdapters({
      "example-agent": {
        command: "example-agent",
        args: ["--acp"],
        capabilities: {
          loadSession: true,
          permissionRequests: true,
          mcp: { stdio: true },
        },
      },
    });
    expect(diagnostics).toEqual([]);
    expect(adapters["example-agent"]).toMatchObject({
      command: "example-agent",
      args: ["--acp"],
      stripEnv: [...DEFAULT_BILLING_KEYS],
      capabilities: {
        loadSession: true,
        permissionRequests: true,
        mcp: { stdio: true, http: false, sse: false },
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

/** A gateway's route and the token that authenticates against it: one credential (decision 228). */
describe("buildAgentEnv: a route and its credential", () => {
  const gateway = {
    PATH: "/bin",
    ANTHROPIC_BASE_URL: "https://gateway.invalid",
    ANTHROPIC_AUTH_TOKEN: "bearer",
  };

  it("keeps or removes a gateway's base URL and its token together", () => {
    // The default strip list removes the token, so the route it authenticates against goes too:
    // the agent would otherwise reach the gateway with nothing to authenticate with.
    const stripped = buildAgentEnv(gateway, {
      strip: [...DEFAULT_BILLING_KEYS],
    });
    expect(stripped).not.toHaveProperty("ANTHROPIC_AUTH_TOKEN");
    expect(stripped).not.toHaveProperty("ANTHROPIC_BASE_URL");
    // `stripEnv: false` keeps both, so the gateway is used deliberately.
    const kept = buildAgentEnv(gateway, { strip: [] });
    expect(kept["ANTHROPIC_AUTH_TOKEN"]).toBe("bearer");
    expect(kept["ANTHROPIC_BASE_URL"]).toBe("https://gateway.invalid");
    // A base URL without a token is provider routing and stays.
    const routing = buildAgentEnv(
      { PATH: "/bin", ANTHROPIC_BASE_URL: "https://gateway.invalid" },
      { strip: [...DEFAULT_BILLING_KEYS] },
    );
    expect(routing["ANTHROPIC_BASE_URL"]).toBe("https://gateway.invalid");
  });

  it("removes both halves whichever one the strip list names", () => {
    // A strip list that names the route: the token it authenticates with goes too, so the
    // agent does not keep a gateway credential for an endpoint it no longer talks to.
    const byRoute = buildAgentEnv(gateway, { strip: ["ANTHROPIC_BASE_URL"] });
    expect(byRoute).not.toHaveProperty("ANTHROPIC_BASE_URL");
    expect(byRoute).not.toHaveProperty("ANTHROPIC_AUTH_TOKEN");
    // Naming the route when the parent has none takes nothing apart: the token is untouched.
    const noRoute = buildAgentEnv(
      { PATH: "/bin", ANTHROPIC_AUTH_TOKEN: "bearer" },
      { strip: ["ANTHROPIC_BASE_URL"] },
    );
    expect(noRoute["ANTHROPIC_AUTH_TOKEN"]).toBe("bearer");
  });

  it("lets the adapter's own env bring the gateway route back only with a token", () => {
    // The adapter's `env` is applied after stripping, so a route it adds back would otherwise
    // leave the child pointed at the gateway with the token gone.
    const halfPair = buildAgentEnv(gateway, {
      strip: [...DEFAULT_BILLING_KEYS],
      extra: { ANTHROPIC_BASE_URL: "https://other-gateway.invalid" },
    });
    expect(halfPair).not.toHaveProperty("ANTHROPIC_BASE_URL");
    expect(halfPair).not.toHaveProperty("ANTHROPIC_AUTH_TOKEN");
    // Both halves in the adapter's `env`: that is a gateway configured on purpose.
    const wholePair = buildAgentEnv(gateway, {
      strip: [...DEFAULT_BILLING_KEYS],
      extra: {
        ANTHROPIC_BASE_URL: "https://other-gateway.invalid",
        ANTHROPIC_AUTH_TOKEN: "other-bearer",
      },
    });
    expect(wholePair["ANTHROPIC_BASE_URL"]).toBe(
      "https://other-gateway.invalid",
    );
    expect(wholePair["ANTHROPIC_AUTH_TOKEN"]).toBe("other-bearer");
    // A route in the adapter's `env` and no token anywhere is routing, and stays.
    const routingOnly = buildAgentEnv(
      { PATH: "/bin" },
      {
        strip: [...DEFAULT_BILLING_KEYS],
        extra: { ANTHROPIC_BASE_URL: "https://other-gateway.invalid" },
      },
    );
    expect(routingOnly["ANTHROPIC_BASE_URL"]).toBe(
      "https://other-gateway.invalid",
    );
    // A token the adapter pins without a route is kept: it reaches the default endpoint, which
    // is how an adapter bills a token of its own.
    const credentialOnly = buildAgentEnv(gateway, {
      strip: [...DEFAULT_BILLING_KEYS],
      extra: { ANTHROPIC_AUTH_TOKEN: "other-bearer" },
    });
    expect(credentialOnly["ANTHROPIC_AUTH_TOKEN"]).toBe("other-bearer");
    expect(credentialOnly).not.toHaveProperty("ANTHROPIC_BASE_URL");
  });
});
