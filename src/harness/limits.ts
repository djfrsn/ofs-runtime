/**
 * The usage limits of the agents of the built-in presets, all in one place (docs/harness.md,
 * "Usage limits"): whether a failed turn was refused because a usage or rate limit is reached,
 * when the agent takes turns again, what it reports of its windows, and whose limit it is.
 *
 * What the protocol says comes first (an error code, a named kind), the agent's sentence second.
 * A failure this does not recognise is a failure like any other, and so is every one of an agent
 * that is no preset. Nothing here reads a sign-in, a token or a file of an agent.
 */
import { createHash } from "node:crypto";
import { z } from "zod";
import { AgentLimit } from "../model/agent-limit.js";
import type { LimitWindow } from "../model/types.js";
import { HarnessError } from "./errors.js";
import { statedReset } from "./limit-times.js";

/** The agents whose way to report a limit is known: a preset names its own (`AdapterConfig.limits`). */
export type LimitDialect = "claude-code" | "codex" | "opencode" | "antigravity";

/** The JSON-RPC code of a turn refused because a quota is used up (the Claude and Codex adapters). */
const QUOTA_EXCEEDED = -32003;

/** The error of a failed `session/prompt`; its `data` differs from agent to agent. */
const errorSchema = z.object({
  code: z.number(),
  message: z.string().catch(""),
  data: z
    .object({
      poolId: z.string().optional().catch(undefined),
      meterId: z.string().optional().catch(undefined),
      resetsAt: z.string().optional().catch(undefined),
      errorKind: z.string().optional().catch(undefined),
      errorName: z.string().optional().catch(undefined),
      retryAfterMs: z.number().positive().optional().catch(undefined),
    })
    .catch({}),
});

type AgentError = z.output<typeof errorSchema>;

/** What a dialect reads a refused turn from. */
interface Refusal {
  error: AgentError;
  /** The windows the agent last reported. */
  windows: readonly LimitWindow[];
  /** Clock ms now: a stated time without a year, a day or a zone is read next to it. */
  now: number;
}

/** The usual names of the usual lengths; another window goes by the agent's own label. */
const BY_LENGTH = new Map([
  ["PT5H", "5-hour limit"],
  ["P7D", "weekly limit"],
]);

function windowName(window: LimitWindow | undefined): string {
  if (window === undefined) return "usage limit";
  const usual = BY_LENGTH.get(window.window ?? "");
  if (usual !== undefined) return usual;
  const { label } = window;
  return label === undefined
    ? "usage limit"
    : label.charAt(0).toLowerCase() + label.slice(1);
}

const windowId = (poolId: string | undefined, meterId: string): string =>
  poolId === undefined ? meterId : `${poolId}/${meterId}`;

/** The sentence without what a protocol library writes before it. */
const sentence = (message: string): string =>
  message.replace(/^Internal error: /, "");

/** A refusal with the protocol's own code: its data names the window and the time, else the sentence the time. */
function quotaExceeded(refusal: Refusal): AgentLimit | undefined {
  const { error, windows, now } = refusal;
  if (error.code !== QUOTA_EXCEEDED) return undefined;
  const { poolId, meterId, resetsAt } = error.data;
  const id = meterId === undefined ? undefined : windowId(poolId, meterId);
  const at = Date.parse(resetsAt ?? "");
  return new AgentLimit(
    windowName(windows.find((window) => window.id === id)),
    Number.isNaN(at) ? statedReset(sentence(error.message), now) : at,
  );
}

/** Claude Code's sentence for a limit of the plan, with the name of the limit. */
const CLAUDE_SENTENCE =
  /^You['’]ve (?:hit|reached) your (?:org['’]s )?((?:session|5-hour|weekly|usage|monthly|monthly usage|monthly spend|Opus|Sonnet|Haiku|Fable) limit)\b/;

function claudeLimit(refusal: Refusal): AgentLimit | undefined {
  const { error, now } = refusal;
  const quota = quotaExceeded(refusal);
  if (quota !== undefined) return quota;
  const { errorKind } = error.data;
  // The adapter named another kind of failure: its sentence is not asked.
  if (errorKind !== undefined && errorKind !== "rate_limit") return undefined;
  const said = sentence(error.message);
  const named = CLAUDE_SENTENCE.exec(said)?.[1];
  if (named !== undefined) return new AgentLimit(named, statedReset(said, now));
  // Too many requests at once: a limit too, with no time of its own.
  return errorKind === "rate_limit" ? new AgentLimit("rate limit") : undefined;
}

function codexLimit(refusal: Refusal): AgentLimit | undefined {
  const quota = quotaExceeded(refusal);
  if (quota !== undefined) return quota;
  const said = sentence(refusal.error.message);
  return /^You['’]ve hit your usage limit\b/.test(said)
    ? new AgentLimit("usage limit", statedReset(said, refusal.now))
    : undefined;
}

/** OpenCode names its failures. These are the ones that are a limit of the account. */
const OPENCODE_LIMITS = new Map([
  ["provider.rate-limit", "rate limit"],
  ["provider.quota", "usage limit"],
  ["provider.chatgpt-limit", "usage limit"],
  ["provider.chatgpt-workspace-limit", "workspace usage limit"],
  ["provider.free-limit", "free usage limit"],
]);

function opencodeLimit({ error, now }: Refusal): AgentLimit | undefined {
  const { errorName, retryAfterMs } = error.data;
  const what = OPENCODE_LIMITS.get(errorName ?? "");
  if (what === undefined) return undefined;
  return new AgentLimit(
    what,
    retryAfterMs === undefined ? undefined : now + retryAfterMs,
  );
}

/** Antigravity's notice of a used-up quota, which is per group of models: Google's, and all others. */
const ANTIGRAVITY_NOTICE =
  /^⚠\p{Mn}? (Individual|Third-party) quota reached\./u;

/**
 * Antigravity ends the turn as if it was done, with the notice as the last line of its text. A
 * notice anywhere else is one the agent writes about.
 */
function antigravityReply(reply: string, now: number): AgentLimit | undefined {
  const last = reply.trimEnd().split("\n").at(-1) ?? "";
  const group = ANTIGRAVITY_NOTICE.exec(last)?.[1];
  if (group === undefined) return undefined;
  const what =
    group === "Individual" ? "usage limit" : "limit for third-party models";
  return new AgentLimit(what, statedReset(last, now));
}

/** The provider in a model's name. */
const providerOf = (model: string): string | undefined =>
  model.includes("/") ? model.split("/")[0] : undefined;

/** The group whose quota a model of Antigravity uses; undefined for a name that does not say. */
function antigravityGroup(model: string): string | undefined {
  if (model.startsWith("gemini")) return "gemini";
  return /^(?:claude|gpt)/.test(model) ? "third-party" : undefined;
}

interface Dialect {
  /** Reads a turn that failed. */
  read?(refusal: Refusal): AgentLimit | undefined;
  /** Reads the text of a turn that ended, for an agent that says its limit there. */
  readReply?(reply: string, now: number): AgentLimit | undefined;
  /** The variable that moves the folder the agent keeps its sign-in in, when one is known. */
  folder?: string;
  /** What of the agent has a limit of its own, by the model. */
  part?(model: string): string | undefined;
}

const DIALECTS = {
  "claude-code": { read: claudeLimit, folder: "CLAUDE_CONFIG_DIR" },
  codex: { read: codexLimit, folder: "CODEX_HOME" },
  opencode: { read: opencodeLimit, folder: "XDG_DATA_HOME", part: providerOf },
  antigravity: { readReply: antigravityReply, part: antigravityGroup },
} satisfies Record<LimitDialect, Dialect>;

const dialectOf = (name: LimitDialect): Dialect => DIALECTS[name];

/** The limit in what the agent answered `session/prompt` with; undefined for any other failure. */
export function refusedForLimit(
  dialect: LimitDialect,
  answer: unknown,
  { windows, now }: Pick<Refusal, "windows" | "now">,
): AgentLimit | undefined {
  const parsed = errorSchema.safeParse(answer);
  if (!parsed.success) return undefined;
  return dialectOf(dialect).read?.({ error: parsed.data, windows, now });
}

/** The error of a turn that ended with the notice of a limit in place of an answer. */
export function repliedLimit(
  adapter: string,
  dialect: LimitDialect | undefined,
  reply: string,
): HarnessError | undefined {
  if (dialect === undefined) return undefined;
  const limit = dialectOf(dialect).readReply?.(reply, Date.now());
  if (limit === undefined) return undefined;
  const said = reply.trimEnd().split("\n").at(-1) ?? "";
  return new HarnessError("usage-limit", adapter, said, { limit });
}

/** The error of a turn the agent refused for its limit; undefined when it failed otherwise. */
export function limitError(
  error: unknown,
  dialect: LimitDialect | undefined,
  windows: readonly LimitWindow[],
): HarnessError | undefined {
  if (dialect === undefined) return undefined;
  if (!(error instanceof HarnessError) || error.code !== "protocol")
    return undefined;
  const { cause, adapter, message } = error;
  const limit = refusedForLimit(dialect, cause, { windows, now: Date.now() });
  if (limit === undefined) return undefined;
  return new HarnessError("usage-limit", adapter, message, { cause, limit });
}

/**
 * Whose limit a turn counts against: the adapter, and what tells two sign-ins of one agent apart
 * without looking at either, which is the folder it keeps them in and, for an agent whose models
 * have limits of their own, the provider or group of the model.
 */
export function limitKeyOf(
  { type, model }: { type: string; model: string },
  adapter: { limits?: LimitDialect; env: Record<string, string> } | undefined,
  parentEnv: NodeJS.ProcessEnv,
): string {
  if (adapter?.limits === undefined) return type;
  const { folder, part } = dialectOf(adapter.limits);
  const own = part?.(model);
  const name = own === undefined ? type : `${type}/${own}`;
  if (folder === undefined) return name;
  const moved = adapter.env[folder] ?? parentEnv[folder];
  if (moved === undefined || moved === "") return name;
  // A short digest: the path itself may name the person, and the key is in the task's log.
  const digest = createHash("sha256").update(moved).digest("hex").slice(0, 8);
  return `${name}#${digest}`;
}

const text = z.string().max(200).optional().catch(undefined);

const meterSchema = z.object({
  meterId: z.string().max(200),
  label: text,
  window: text,
  usedPercent: z.number().min(0).optional().catch(undefined),
  resetsAt: text,
});

/** The params of `quota/status_update`. A part of another shape is left out, never an error. */
const quotaStatusSchema = z.object({
  pools: z
    .array(
      z
        .object({
          poolId: z.string().max(200),
          meters: z.array(meterSchema.nullable().catch(null)).catch([]),
        })
        .nullable()
        .catch(null),
    )
    .catch([]),
});

/** The notification in which an agent sends the state of all its windows whenever one changes. */
export const QUOTA_STATUS = "quota/status_update";

/** The windows an agent reported, those that say a share or a time. */
export const quotaWindows = {
  parse(params: unknown): LimitWindow[] {
    const status = quotaStatusSchema.safeParse(params);
    if (!status.success) return [];
    return status.data.pools.flatMap((pool) =>
      (pool?.meters ?? []).flatMap((meter) => {
        if (pool === null || meter === null) return [];
        const { meterId, label, window, usedPercent, resetsAt } = meter;
        if (usedPercent === undefined && resetsAt === undefined) return [];
        const out: LimitWindow = { id: windowId(pool.poolId, meterId) };
        if (label !== undefined) out.label = label;
        if (window !== undefined) out.window = window;
        if (usedPercent !== undefined) out.usedPercent = usedPercent;
        if (resetsAt !== undefined) out.resetsAt = resetsAt;
        return [out];
      }),
    );
  },
};
