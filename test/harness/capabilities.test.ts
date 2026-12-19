import { describe, expect, it } from "vitest";
import { builtinAdapters } from "../../src/harness/adapters.js";
import {
  checkCapabilities,
  checkInitializeCapabilities,
} from "../../src/harness/capabilities.js";
import type { EffectiveWorker } from "../../src/model/types.js";
import { worker } from "./helpers.js";

const adapters = builtinAdapters();

function check(
  w: Partial<EffectiveWorker>,
  harness: Partial<EffectiveWorker["harness"]> = {},
  options = {},
) {
  const workers = { coder: worker(w, { type: "claude-code", ...harness }) };
  return checkCapabilities({ workers }, adapters, options);
}

function codes(
  w: Partial<EffectiveWorker>,
  harness: Partial<EffectiveWorker["harness"]> = {},
  options = {},
): string[] {
  return check(w, harness, options)
    .filter((d) => d.severity === "error")
    .map((d) => d.code);
}

describe("checkCapabilities", () => {
  it("accepts a plain worker", () => {
    expect(
      check({}, { model: "claude-haiku-4-5", reasoningLevel: "low" }),
    ).toEqual([]);
  });

  it("rejects an unknown harness type", () => {
    const [d] = check({}, { type: "gemini" });
    expect(d).toMatchObject({
      code: "harness/unknown-type",
      severity: "error",
      file: "workers/coder/worker.md",
      pointer: "/harness/type",
    });
    expect(d?.message).toContain("claude-code, codex, opencode");
  });

  it("rejects hooks, because the runtime cannot enforce them", () => {
    expect(codes({ hooks: [{ format: "cursor", path: ".cursor" }] })).toEqual([
      "harness/hooks-unsupported",
    ]);
  });

  it("rejects MCP transports the adapter lacks", () => {
    expect(
      codes({
        mcpServers: {
          a: { command: "x" },
          b: { url: "https://mcp.example.invalid" },
        },
      }),
    ).toEqual([]);
    const codex = {
      coder: worker(
        {
          mcpServers: {
            s: { url: "https://x.invalid", "x-ofs": { transport: "sse" } },
          },
        },
        { type: "codex" },
      ),
    };
    expect(
      checkCapabilities({ workers: codex }, adapters).map((d) => d.code),
    ).toEqual(["harness/mcp-unsupported"]);
    expect(codes({ mcpServers: { broken: {} } })).toEqual([
      "harness/mcp-invalid",
    ]);
  });

  it("rejects a reasoning level the adapter cannot select", () => {
    const limited = {
      x: {
        ...adapters["claude-code"]!,
        capabilities: {
          ...adapters["claude-code"]!.capabilities,
          reasoningLevel: false,
        },
      },
    };
    const result = checkCapabilities(
      { workers: { coder: worker({}, { type: "x", reasoningLevel: "high" }) } },
      limited,
    );
    expect(result.map((d) => d.code)).toEqual([
      "harness/reasoning-unsupported",
    ]);
  });

  it("rejects any network policy, including an empty one", () => {
    expect(codes({ networkPolicy: { allowedHosts: ["example.com"] } })).toEqual(
      ["harness/network-policy-unsupported"],
    );
    expect(codes({ networkPolicy: {} })).toEqual([
      "harness/network-policy-unsupported",
    ]);
    expect(codes({ networkPolicy: null })).toEqual([]);
  });

  it("rejects a runner unless local execution is acknowledged", () => {
    expect(codes({ runner: "cloud" })).toEqual(["harness/runner-local-only"]);
    expect(
      codes({ runner: "cloud" }, {}, { acknowledgeLocalRunner: true }),
    ).toEqual([]);
  });

  it("rejects credentials from a secret", () => {
    expect(
      codes({}, { auth: { source: "secret", secretName: "KEY" } }),
    ).toEqual(["harness/auth-secret-unsupported"]);
    expect(codes({}, { auth: { source: "environment" } })).toEqual([]);
  });

  it("warns when the adapter does not ask for permission", () => {
    const quiet = {
      q: {
        ...adapters["codex"]!,
        capabilities: {
          ...adapters["codex"]!.capabilities,
          permissionRequests: false,
        },
      },
    };
    const result = checkCapabilities(
      {
        workers: {
          coder: worker(
            { local: false, id: "warp/core/task-worker" },
            { type: "q" },
          ),
        },
      },
      quiet,
    );
    expect(result).toEqual([
      expect.objectContaining({
        code: "harness/permissions-not-enforced",
        severity: "warning",
      }),
    ]);
    expect(result[0]?.file).toBeUndefined();
  });
});

describe("checkInitializeCapabilities", () => {
  const declared = adapters["claude-code"]!.capabilities;

  it("accepts matching capabilities", () => {
    expect(
      checkInitializeCapabilities("claude-code", declared, {
        loadSession: true,
        mcpCapabilities: { http: true, sse: true },
      }),
    ).toEqual([]);
  });

  it("reports what the agent does not have", () => {
    const problems = checkInitializeCapabilities("claude-code", declared, {
      mcpCapabilities: { http: true },
    });
    expect(problems).toHaveLength(2);
    expect(problems.join(" ")).toContain("loadSession");
    expect(problems.join(" ")).toContain("mcpCapabilities.sse");
  });
});
