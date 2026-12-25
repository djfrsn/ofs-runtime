/**
 * Capability checks. Before a run, `checkCapabilities` compares what a factory's workers
 * need with what their adapters (and this runtime) can do; the runtime refuses to start a
 * factory with an error diagnostic. At session start, `checkInitializeCapabilities` compares
 * an adapter's declared capabilities with what the agent's `initialize` reports.
 */
import { basename } from "node:path";
import type { AgentCapabilities } from "@agentclientprotocol/sdk";
import { z } from "zod";
import type {
  Diagnostic,
  EffectiveFactory,
  EffectiveWorker,
  Json,
  JsonObject,
} from "../model/types.js";
import {
  type AdapterCapabilities,
  type AdapterConfig,
  locateAdapter,
} from "./adapters.js";

/**
 * Adapters a worker can run on besides the one in its own `harness.type`, by worker id: the ones
 * this machine's role mapping reaches for it (an escalation's adapter, a review candidate's).
 * `workerRoleAdapters` (`src/review/roles.ts`) builds it from the machine config.
 */
export interface AdaptersByWorker {
  readonly [workerId: string]: readonly string[];
}

export interface CapabilityCheckOptions {
  /**
   * The caller acknowledges that workers which name a `runner` run on the local machine.
   * Without it a `runner` is an error, because this version has no remote runners.
   */
  acknowledgeLocalRunner?: boolean;
  /**
   * More adapters a worker can run on. Only the two warnings look at them, because a turn
   * may really run on one of them; the error checks are about the harness the worker has.
   */
  alsoRunsOn?: AdaptersByWorker;
}

export type McpTransport = "stdio" | "http" | "sse";

/** The fields of an `mcpServers` entry that select its transport; a field of another form is read as absent. */
const mcpEntrySchema = z.object({
  command: z.string().optional().catch(undefined),
  url: z.string().optional().catch(undefined),
  "x-ofs": z
    .object({ transport: z.json().optional() })
    .optional()
    .catch(undefined),
});

/** A hook's `format`, or `?` when it names none. */
const hookFormatSchema = z.string().catch("?");

/** The transport an OFS `mcpServers` entry selects (`command`: stdio; `url`: http, or sse with `x-ofs.transport: sse`). */
export function mcpTransport(
  entry: Json | undefined,
): McpTransport | undefined {
  const parsed = mcpEntrySchema.safeParse(entry);
  if (!parsed.success) return undefined;
  if (parsed.data.command !== undefined) return "stdio";
  if (parsed.data.url !== undefined)
    return parsed.data["x-ofs"]?.transport === "sse" ? "sse" : "http";
  return undefined;
}

function workerFile(worker: EffectiveWorker): string | undefined {
  return worker.local ? `workers/${worker.id}/worker.md` : undefined;
}

function diag(
  code: string,
  message: string,
  worker: EffectiveWorker,
  pointer?: string,
): Diagnostic {
  const d: Diagnostic = { code, severity: "error", message };
  const file = workerFile(worker);
  if (file) d.file = file;
  if (pointer) d.pointer = pointer;
  return d;
}

function isNonEmptyObject(
  value: JsonObject | null | undefined,
): value is JsonObject {
  return value !== null && value !== undefined;
}

/** Hooks of the worker in formats the adapter cannot enforce. */
function hookDiagnostics(
  worker: EffectiveWorker,
  caps: AdapterCapabilities,
  type: string,
): Diagnostic[] {
  if (worker.hooks.length === 0) return [];
  const formats = [
    ...new Set(worker.hooks.map((h) => hookFormatSchema.parse(h["format"]))),
  ];
  const unsupported = formats.filter((f) => !caps.hooks.includes(f));
  if (unsupported.length === 0) return [];
  return [
    diag(
      "harness/hooks-unsupported",
      `Worker \`${worker.id}\` declares hooks (${unsupported.join(", ")}), but the runtime cannot enforce hooks for adapter \`${type}\`. The spec requires rejecting a configuration whose hooks cannot be enforced.`,
      worker,
      "/hooks",
    ),
  ];
}

/** MCP servers of the worker that have no transport, or one the adapter does not support. */
function mcpDiagnostics(
  worker: EffectiveWorker,
  caps: AdapterCapabilities,
  type: string,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const [name, entry] of Object.entries(worker.mcpServers)) {
    const transport = mcpTransport(entry);
    if (!transport) {
      out.push(
        diag(
          "harness/mcp-invalid",
          `Worker \`${worker.id}\`: MCP server \`${name}\` has neither \`command\` nor \`url\`.`,
          worker,
          `/mcpServers/${name}`,
        ),
      );
    } else if (!caps.mcp[transport]) {
      out.push(
        diag(
          "harness/mcp-unsupported",
          `Worker \`${worker.id}\`: MCP server \`${name}\` uses the ${transport} transport, which adapter \`${type}\` does not support.`,
          worker,
          `/mcpServers/${name}`,
        ),
      );
    }
  }
  return out;
}

/** The adapters a worker can run on that never ask for permission, in the order they are named, without repeats. */
function silentAdapters(
  worker: EffectiveWorker,
  adapters: Record<string, AdapterConfig>,
  alsoRunsOn: AdaptersByWorker,
): string[] {
  const out: string[] = [];
  for (const name of [worker.harness.type, ...(alsoRunsOn[worker.id] ?? [])]) {
    const adapter = adapters[name];
    // An unknown adapter is `harness/unknown-type`, not this: nothing is known about it.
    if (!adapter || adapter.capabilities.permissionRequests) continue;
    if (!out.includes(name)) out.push(name);
  }
  return out;
}

/**
 * One warning per worker that can run on an adapter which never asks (the `codex` preset,
 * 289): the runtime's permission policy — its deny rules and the rules of the turn's kind —
 * decides nothing for such a turn, and only the guard by result still holds a turn that may not
 * change files. Always a warning: running an agent inside its own sandbox is allowed, it is just
 * not policed from here. `ofs validate` reports these on their own; `checkCapabilities` includes
 * them.
 */
export function permissionDiagnostics(
  factory: Pick<EffectiveFactory, "workers">,
  adapters: Record<string, AdapterConfig>,
  options: Pick<CapabilityCheckOptions, "alsoRunsOn"> = {},
): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const worker of Object.values(factory.workers)) {
    const silent = silentAdapters(worker, adapters, options.alsoRunsOn ?? {});
    if (silent.length === 0) continue;
    const which = silent.map((name) => `\`${name}\``).join(", ");
    const one = silent.length === 1;
    out.push({
      ...diag(
        "harness/permissions-not-enforced",
        `Worker \`${worker.id}\` can run on ${one ? "adapter" : "adapters"} ${which}, which ${one ? "does" : "do"} not ask for permission, so the runtime's permission policy cannot apply to its turns. For a turn that may not change files the guard by result still undoes what it changed; see docs/harness.md.`,
        worker,
      ),
      severity: "warning",
    });
  }
  return out;
}

/**
 * One warning per worker and adapter it can run on whose program is not on this machine. A warning:
 * the files are as valid as before, and `ofs doctor` says what of it stops a registered factory. Says
 * the program's name and never a path of the machine.
 */
export function programDiagnostics(
  factory: Pick<EffectiveFactory, "workers">,
  adapters: Record<string, AdapterConfig>,
  env: NodeJS.ProcessEnv,
  alsoRunsOn: AdaptersByWorker,
): Diagnostic[] {
  return Object.values(factory.workers).flatMap((worker) =>
    [
      ...new Set([worker.harness.type, ...(alsoRunsOn[worker.id] ?? [])]),
    ].flatMap((name): Diagnostic[] => {
      const adapter = adapters[name];
      if (!adapter || locateAdapter(adapter, env).found) return [];
      return [
        {
          ...diag(
            "harness/program-missing",
            `Worker \`${worker.id}\` can run on adapter \`${name}\`, whose program \`${basename(adapter.command)}\` is not on this machine. Install it, or give the worker another agent.`,
            worker,
          ),
          severity: "warning",
        },
      ];
    }),
  );
}

/** Checks every effective worker against its adapter. Returns error diagnostics for anything the runtime cannot honour. */
export function checkCapabilities(
  factory: Pick<EffectiveFactory, "workers">,
  adapters: Record<string, AdapterConfig>,
  options: CapabilityCheckOptions = {},
): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const worker of Object.values(factory.workers)) {
    const type = worker.harness.type;
    const adapter = adapters[type];
    if (!adapter) {
      const known = Object.keys(adapters).toSorted().join(", ");
      out.push(
        diag(
          "harness/unknown-type",
          `Worker \`${worker.id}\` uses harness type \`${type}\`, which has no adapter. Known adapters: ${known}. Add one under \`adapters\` in the machine config.`,
          worker,
          "/harness/type",
        ),
      );
      continue;
    }
    const caps: AdapterCapabilities = adapter.capabilities;

    out.push(...hookDiagnostics(worker, caps, type));
    out.push(...mcpDiagnostics(worker, caps, type));

    if (worker.harness.reasoningLevel && !caps.reasoningLevel) {
      out.push(
        diag(
          "harness/reasoning-unsupported",
          `Worker \`${worker.id}\` sets reasoningLevel \`${worker.harness.reasoningLevel}\`, but adapter \`${type}\` cannot select a reasoning level.`,
          worker,
          "/harness/reasoningLevel",
        ),
      );
    }

    if (worker.harness.model && !caps.modelSelection) {
      out.push(
        diag(
          "harness/model-unsupported",
          `Worker \`${worker.id}\` sets model \`${worker.harness.model}\`, but adapter \`${type}\` cannot select a model.`,
          worker,
          "/harness/model",
        ),
      );
    }

    if (isNonEmptyObject(worker.networkPolicy)) {
      out.push(
        diag(
          "harness/network-policy-unsupported",
          `Worker \`${worker.id}\` declares a networkPolicy. This runtime cannot enforce outbound network rules, so it refuses to run rather than ignore them. Remove networkPolicy (or set it to null) to run locally without egress control.`,
          worker,
          "/networkPolicy",
        ),
      );
    }

    if (worker.runner && !options.acknowledgeLocalRunner) {
      out.push(
        diag(
          "harness/runner-local-only",
          `Worker \`${worker.id}\` names runner \`${worker.runner}\`. This version runs agents on the local machine only; pass the option that acknowledges local execution to run it here.`,
          worker,
          "/runner",
        ),
      );
    }

    const auth = worker.harness.auth;
    if (auth && auth["source"] === "secret") {
      out.push(
        diag(
          "harness/auth-secret-unsupported",
          `Worker \`${worker.id}\` takes harness credentials from a secret. This runtime never handles credential values; sign in to the agent on this machine and use \`auth.source: environment\` or omit auth.`,
          worker,
          "/harness/auth",
        ),
      );
    }

    out.push(
      ...permissionDiagnostics({ workers: { [worker.id]: worker } }, adapters, {
        alsoRunsOn: options.alsoRunsOn ?? {},
      }),
    );
  }
  return out;
}

/** Compares an adapter's declared capabilities with the agent's `initialize` response. Every entry is an error. */
export function checkInitializeCapabilities(
  adapterName: string,
  declared: AdapterCapabilities,
  reported: AgentCapabilities | undefined,
): string[] {
  const problems: string[] = [];
  if (declared.loadSession && !reported?.loadSession) {
    problems.push(
      `adapter \`${adapterName}\` declares session loading, but the agent does not report \`loadSession\``,
    );
  }
  if (declared.mcp.http && !reported?.mcpCapabilities?.http) {
    problems.push(
      `adapter \`${adapterName}\` declares HTTP MCP servers, but the agent does not report \`mcpCapabilities.http\``,
    );
  }
  if (declared.mcp.sse && !reported?.mcpCapabilities?.sse) {
    problems.push(
      `adapter \`${adapterName}\` declares SSE MCP servers, but the agent does not report \`mcpCapabilities.sse\``,
    );
  }
  return problems;
}
