// @module-tag protection
import { describe, expect, it } from "vitest";
import {
  builtinAdapters,
  resolveAdapters,
} from "../../src/harness/adapters.js";
import {
  checkCapabilities,
  checkInitializeCapabilities,
  permissionDiagnostics,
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
    const [d] = check({}, { type: "example-agent" });
    expect(d).toMatchObject({
      code: "harness/unknown-type",
      severity: "error",
      file: "workers/coder/worker.md",
      pointer: "/harness/type",
    });
    expect(d?.message).toContain("antigravity, claude-code, codex, opencode");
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
    // The `codex` preset asks for no permission, so its warning comes with the error.
    expect(
      checkCapabilities({ workers: codex }, adapters).map((d) => d.code),
    ).toEqual(["harness/mcp-unsupported", "harness/permissions-not-enforced"]);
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

describe("the codex preset asks the runtime for no permission", () => {
  it("warns once per worker on the codex preset, and the factory still validates", () => {
    const workers = {
      implementer: worker({ id: "implementer" }, { type: "codex" }),
      reviewer: worker({ id: "reviewer" }, { type: "codex" }),
      writer: worker({ id: "writer" }, { type: "claude-code" }),
    };
    const result = checkCapabilities({ workers }, adapters);
    expect(result.map((d) => [d.code, d.severity, d.file])).toEqual([
      [
        "harness/permissions-not-enforced",
        "warning",
        "workers/implementer/worker.md",
      ],
      [
        "harness/permissions-not-enforced",
        "warning",
        "workers/reviewer/worker.md",
      ],
    ]);
    expect(result[0]?.message).toContain("`implementer`");
    expect(result[1]?.message).toContain("`reviewer`");
    // A warning, not an error: a factory with a codex worker still runs here.
    expect(result.filter((d) => d.severity === "error")).toEqual([]);
  });

  it("drops the warning when the machine config says codex asks for permission", () => {
    const { adapters: configured, diagnostics } = resolveAdapters({
      codex: { capabilities: { permissionRequests: true } },
    });
    expect(diagnostics).toEqual([]);
    expect(configured["codex"]?.capabilities.permissionRequests).toBe(true);
    const workers = { coder: worker({}, { type: "codex" }) };
    expect(checkCapabilities({ workers }, configured)).toEqual([]);
  });

  it("warns for a worker whose role only names codex as a review candidate", () => {
    // `applyRoles` puts the role's own adapter in the harness; the policy may pick a candidate.
    const workers = { reviewer: worker({ id: "reviewer" }, { type: "mock" }) };
    const asking = {
      ...adapters,
      mock: { ...adapters["claude-code"]!, command: "mock" },
    };
    const result = checkCapabilities({ workers: workers }, asking, {
      alsoRunsOn: { reviewer: ["claude-code", "codex"] },
    });
    expect(result.map((d) => [d.code, d.severity])).toEqual([
      ["harness/permissions-not-enforced", "warning"],
    ]);
    expect(result[0]?.message).toContain("adapter `codex`");
  });

  it("names every adapter a worker can run on that does not ask, once", () => {
    const quiet = {
      ...adapters,
      hush: {
        ...adapters["codex"]!,
        command: "hush",
      },
    };
    const workers = { coder: worker({}, { type: "codex" }) };
    const result = permissionDiagnostics({ workers }, quiet, {
      alsoRunsOn: { coder: ["codex", "hush", "claude-code"] },
    });
    expect(result).toHaveLength(1);
    expect(result[0]?.message).toContain("adapters `codex`, `hush`, which do");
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
