/**
 * The machine config: `$OFS_HOME/config.yaml`. It holds everything that is specific to one
 * machine (where factories and checkouts are, adapter overrides, limits), so factory files never
 * hold machine paths. See docs/config.md.
 */
import { randomBytes } from "node:crypto";
// The cache directory comes from its own module, and the source types are erased: reading the
// machine config loads no component source, and with it no loader and no Ajv (373).
import { defaultCacheDir } from "../resolve/sources/cache-dir.js";
import type { SourceOptions, SourceSpec } from "../resolve/sources/index.js";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parse, stringify } from "yaml";
import { z } from "zod";
import { ofsHome } from "../exec/home.js";
import { identitiesSchema } from "../identity/config.js";
import { resolveAdapters } from "../harness/adapters.js";
import {
  applyPolicyOverride,
  defaultPermissionPolicy,
} from "../harness/permissions.js";
import { pricesSchema } from "../harness/prices.js";
import { ROLE_NAME } from "../review/roles.js";
import { DEFAULT_NOTE_STALE_MINUTES } from "../exec/gate-note-types.js";
import { delegatesSchema } from "./delegates.js";

const DEFAULT_PARALLEL_RUNS = 2;
const DEFAULT_HARNESS = "claude-code";

/** A configuration problem: the file cannot be read, parsed or validated. */
export class MachineConfigError extends Error {}

const absolutePath = z
  .string()
  .min(1)
  .refine((p) => isAbsolute(p), { message: "must be an absolute path" });

/** Seven to sixty-four hex digits: an abbreviated or full commit id (SHA-1 or SHA-256). */
const COMMIT_ID = /^[0-9a-f]{7,64}$/i;

/**
 * Characters and sequences `git check-ref-format` refuses (`.lock` at the end of any part), and
 * a leading `-` (an option to git).
 */
const NOT_A_NAME =
  /[\s~^:?*[\\]|\.\.|\/\/|@\{|^[-/.]|[/.]$|\.lock(?:\/|$)|\/\./;

/** A part named `HEAD`: `origin/HEAD` is an alias of the remote's default branch, not a branch. */
const HEAD_PART = /(?:^|\/)HEAD$/;

/**
 * Why `name` cannot be the branch of a factory's `source.branch` (docs/config.md, 414);
 * undefined when it can. A short branch name, local (`main`) or remote-tracking (`origin/main`).
 * A commit id is refused: the source is a name that moves.
 */
export function branchSourceProblem(name: string): string | undefined {
  if (name === "")
    return "must name a branch (for example origin/main or main)";
  if (COMMIT_ID.test(name))
    return "a commit id is not accepted: name a branch, which moves (for example origin/main or main)";
  if (HEAD_PART.test(name) || name === "@" || name.startsWith("refs/"))
    return "must be the short name of a branch (for example origin/main or main), not HEAD or an alias";
  const control = [...name].some((c) => c < " " || c === "\u007f");
  if (control || NOT_A_NAME.test(name)) return "is not a branch name";
  return undefined;
}

/** A registered factory's source setting in words (`ofs register`, `ofs list`). */
export function sourceSettingText(
  source: { branch: string } | undefined,
): string {
  return source === undefined
    ? "the working tree"
    : `branch ${source.branch}, read at the commit it names when a task is created`;
}

/** `owner/name` (the owner may hold `/`, as GitLab groups do), or `forge:owner/name` when ambiguous. */
export const CHECKOUT_KEY =
  /^(?:([A-Za-z0-9][A-Za-z0-9_.-]*):)?([^\s:/]+(?:\/[^\s:/]+)*)\/([^\s:/]+)$/;

const factoryEntrySchema = z
  .object({
    /** Factory id: slug of the name plus a short hash of the path. Names the state folder. */
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "must be a factory id"),
    name: z.string().min(1),
    /** Absolute (real) path of the factory root. */
    path: absolutePath,
    /**
     * Where the factory's files are read from (docs/config.md, 414): absent, the working
     * tree of `path`; `branch`, the commit that branch of `path`'s repository names.
     */
    source: z
      .object({
        branch: z.string().superRefine((name, ctx) => {
          const problem = branchSourceProblem(name);
          if (problem !== undefined)
            ctx.addIssue({ code: "custom", message: problem });
        }),
      })
      .strict()
      .optional(),
  })
  .strict();

const limitsSchema = z
  .object({
    /** Tasks running at the same time on this machine, across all factories. */
    parallelRuns: z.number().int().min(1).default(DEFAULT_PARALLEL_RUNS),
    /** Optional per-factory share of `parallelRuns`, keyed by factory id or name. */
    factories: z.record(z.string().min(1), z.number().int().min(1)).default({}),
  })
  .strict();

/** An exact variable name, or a prefix ending in `*` (for example `NPM_CONFIG_*`). */
const PASSED_NAME = /^[A-Za-z_][A-Za-z0-9_]*\*?$/;

/**
 * The environment of the commands the runtime runs for a factory (a check, a gate's `openIf`):
 * besides the fixed list in `src/exec/command-env.ts`, these names of the runtime's own
 * environment reach them. See docs/config.md.
 */
const commandsSchema = z
  .object({
    env: z
      .object({
        pass: z
          .array(
            z
              .string()
              .regex(
                PASSED_NAME,
                "must be a variable name, or a prefix ending in *",
              ),
          )
          .default([]),
      })
      .strict()
      .prefault({}),
  })
  .strict();

const mcpSchema = z
  .object({
    /** `start_task` starts a detached `ofs start --drain` when no runner is alive. */
    autoStart: z.boolean().default(true),
  })
  .strict();

/** Notes on open gates (`ofs gate note`, docs/cli.md): how long one stays fresh on this machine. */
const gateNotesSchema = z
  .object({
    /** A note older than this is shown as stale by every reader; computed when read, never stored. */
    staleMinutes: z.number().int().min(1).default(DEFAULT_NOTE_STALE_MINUTES),
  })
  .strict();

/** Days a poll's record is kept by default (`triggers.keepDays`, docs/config.md). */
const DEFAULT_POLL_KEEP_DAYS = 30;
/** Polls of each automation kept by default whatever their age (`triggers.keepPolls`). */
const DEFAULT_POLL_KEEP_POLLS = 50;

/** How long a factory's poll log keeps a poll's record (docs/execution.md, "Poll triggers"). */
const triggersSchema = z
  .object({
    /** Days a poll's record is kept. */
    keepDays: z.number().int().min(1).default(DEFAULT_POLL_KEEP_DAYS),
    /** Polls of each automation kept whatever their age. */
    keepPolls: z.number().int().min(1).default(DEFAULT_POLL_KEEP_POLLS),
  })
  .strict();

/** One reviewer or worker target of a role: an adapter and a model (docs/review.md). */
const roleTargetSchema = z
  .object({
    adapter: z.string().min(1),
    model: z.string().min(1),
    reasoningLevel: z.string().min(1).optional(),
    /** Model family (provider); derived from the adapter when omitted. */
    family: z.string().min(1).optional(),
  })
  .strict();

/** The model used for high-risk reviews; `adapter` defaults to the target's own. */
const escalationSchema = z
  .object({
    adapter: z.string().min(1).optional(),
    model: z.string().min(1),
    reasoningLevel: z.string().min(1).optional(),
    family: z.string().min(1).optional(),
  })
  .strict();

const roleSchema = roleTargetSchema
  .extend({
    escalation: escalationSchema.optional(),
    /** More reviewers; a review stage uses the most independent one. */
    candidates: z
      .array(
        roleTargetSchema
          .extend({ escalation: escalationSchema.optional() })
          .strict(),
      )
      .optional(),
  })
  .strict();

const configSchema = z
  .object({
    factories: z.array(factoryEntrySchema).default([]),
    checkouts: z
      .record(
        z
          .string()
          .regex(CHECKOUT_KEY, "must be owner/name or forge:owner/name"),
        absolutePath,
      )
      .default({}),
    /** Adapter overrides and additions, passed to `resolveAdapters`. */
    adapters: z.record(z.string().min(1), z.unknown()).optional(),
    /** Harness type selected by the `model:` shorthand. */
    defaultHarness: z.string().min(1).default(DEFAULT_HARNESS),
    /** Component sources for `extends`, consulted after a factory's own `x-ofs.sources`. */
    sources: z.array(z.record(z.string(), z.unknown())).default([]),
    limits: limitsSchema.prefault({}),
    /** The environment of the commands the runtime runs for a factory (docs/config.md). */
    commands: commandsSchema.prefault({}),
    /** Machine-level permission policy override (the shape of `x-ofs.permissions`). */
    permissions: z.unknown().optional(),
    /** Acknowledge that workers naming a `runner` run on this machine. */
    acknowledgeLocalRunners: z.boolean().default(false),
    /** The MCP server (`ofs mcp`). */
    mcp: mcpSchema.prefault({}),
    /** Notes on open gates (`ofs gate note`, docs/cli.md). */
    gateNotes: gateNotesSchema.prefault({}),
    /** How long the poll log of a factory keeps a poll's record (docs/config.md). */
    triggers: triggersSchema.prefault({}),
    /** Role -> adapter and model on this machine, for workers that declare `x-role` (docs/review.md). */
    roles: z
      .record(
        z
          .string()
          .regex(ROLE_NAME, "must be a role name (letters, digits, - and _)"),
        roleSchema,
      )
      .optional(),
    /**
     * Identity name -> where that name's token comes from, for a step that acts as a named
     * GitHub identity (`x-ofs.deliver.as`, docs/config.md and docs/delivery.md).
     */
    identities: identitiesSchema.optional(),
    /** Delegate name -> the gates it may answer for this person (`ofs answer --as`, docs/cli.md). */
    delegates: delegatesSchema.optional(),
    /**
     * Token prices per model, for the estimated cost of a turn whose adapter reports tokens but
     * no cost (`src/harness/prices.ts`, docs/config.md). Over the built-in defaults.
     */
    prices: pricesSchema.optional(),
  })
  .strict();

export type MachineConfig = z.output<typeof configSchema>;
export type RoleMapping = z.output<typeof roleSchema>;
export type RegisteredFactory = z.output<typeof factoryEntrySchema>;

export function configPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(ofsHome(env), "config.yaml");
}

export function defaultConfig(): MachineConfig {
  return configSchema.parse({});
}

/** Validates a parsed config value. Throws `MachineConfigError` listing every problem. */
export function parseConfig(
  value: unknown,
  where = "config.yaml",
): MachineConfig {
  const parsed = configSchema.safeParse(value ?? {});
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new MachineConfigError(`${where} is invalid:\n${issues}`);
  }
  const config = parsed.data;
  const problems: string[] = [];
  const ids = new Set<string>();
  for (const f of config.factories) {
    if (ids.has(f.id)) problems.push(`  factories: id ${f.id} is listed twice`);
    ids.add(f.id);
  }
  for (const d of resolveAdapters(config.adapters).diagnostics) {
    if (d.severity === "error") problems.push(`  adapters: ${d.message}`);
  }
  for (const d of applyPolicyOverride(
    defaultPermissionPolicy(),
    config.permissions,
    "permissions",
  ).diagnostics) {
    problems.push(`  ${d.message}`);
  }
  const { implementer, worker } = config.roles ?? {};
  if (implementer && worker && !isDeepStrictEqual(implementer, worker))
    problems.push(
      "  roles: `roles.implementer` and `roles.worker` are the same role and are given different values; keep `roles.implementer`",
    );
  if (problems.length > 0)
    throw new MachineConfigError(
      `${where} is invalid:\n${problems.join("\n")}`,
    );
  return config;
}

/** `$OFS_HOME/config.yaml`, or the default config; `implementer` is also under its older name `worker` (D-names-1). */
export function readConfig(
  env: NodeJS.ProcessEnv = process.env,
): MachineConfig {
  const config = readWritten(env);
  const role = config.roles?.["implementer"] ?? config.roles?.["worker"];
  if (role === undefined) return config;
  const roles = { ...config.roles, implementer: role, worker: role };
  return { ...config, roles };
}

/** The config with the keys the file has, as it is changed and written back. */
function readWritten(env: NodeJS.ProcessEnv): MachineConfig {
  const file = configPath(env);
  if (!existsSync(file)) return defaultConfig();
  let raw: unknown;
  try {
    raw = parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new MachineConfigError(
      `config.yaml cannot be parsed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  return parseConfig(raw);
}

/** The machine config as one process reads it over time: an invalid file changes nothing. */
export class ConfigReader {
  /** Where a line about an unusable config goes; `ofs start` sends it to its own log. */
  onNotice: (line: string) => void;
  private readonly env: NodeJS.ProcessEnv;
  /** The last config this process read that was valid. */
  private last: MachineConfig | undefined;
  /** What was last said to be wrong, by who read it: said once. */
  private readonly said = new Map<string, string>();

  constructor(
    env: NodeJS.ProcessEnv,
    onNotice: (line: string) => void = (line) =>
      void process.stderr.write(`${line}\n`),
  ) {
    this.env = env;
    this.onNotice = onNotice;
  }

  /** The file read fresh, or the last valid config while it is invalid; without one it throws. */
  read(): MachineConfig {
    try {
      this.last = readConfig(this.env);
      this.problem("file", undefined);
    } catch (error) {
      if (this.last === undefined) throw error;
      this.problem(
        "file",
        error instanceof Error ? error.message : String(error),
      );
    }
    return this.last;
  }

  /** Says on one line why the file cannot be used, once until the reason changes. */
  problem(reader: string, why: string | undefined): void {
    if (why === undefined) {
      this.said.delete(reader);
      return;
    }
    if (this.said.get(reader) === why) return;
    this.said.set(reader, why);
    this.onNotice(
      `${configPath(this.env)} cannot be used, the last valid config stays in use: ${why.replaceAll(/\s+/g, " ")}`,
    );
  }
}

/** The limits as written: an empty per-factory share is left out. */
interface WrittenLimits {
  parallelRuns: number;
  factories?: MachineConfig["limits"]["factories"];
}

/** The config as written to config.yaml; keys are added in the order they appear in the file. */
type WrittenConfig = Partial<
  Omit<MachineConfig, "limits" | "mcp" | "commands">
> & {
  limits?: WrittenLimits;
  mcp?: { autoStart: false };
  commands?: MachineConfig["commands"];
};

/** Adds to `out` the settings of the runtime's own behaviour that differ from their defaults. */
function writeChangedSettings(config: MachineConfig, out: WrittenConfig): void {
  if (!config.mcp.autoStart) out.mcp = { autoStart: false };
  if (config.gateNotes.staleMinutes !== DEFAULT_NOTE_STALE_MINUTES)
    out.gateNotes = config.gateNotes;
  if (
    config.triggers.keepDays !== DEFAULT_POLL_KEEP_DAYS ||
    config.triggers.keepPolls !== DEFAULT_POLL_KEEP_POLLS
  )
    out.triggers = config.triggers;
}

/** The config as written: defaults that were not changed are left out, to keep the file short. */
function serializable(config: MachineConfig): WrittenConfig {
  const out: WrittenConfig = {};
  out.factories = config.factories;
  out.checkouts = config.checkouts;
  if (config.adapters !== undefined) out.adapters = config.adapters;
  out.defaultHarness = config.defaultHarness;
  if (config.sources.length > 0) out.sources = config.sources;
  const limits: WrittenLimits = {
    parallelRuns: config.limits.parallelRuns,
  };
  if (Object.keys(config.limits.factories).length > 0)
    limits.factories = config.limits.factories;
  out.limits = limits;
  if (config.commands.env.pass.length > 0) out.commands = config.commands;
  if (config.permissions !== undefined) out.permissions = config.permissions;
  out.acknowledgeLocalRunners = config.acknowledgeLocalRunners;
  writeChangedSettings(config, out);
  if (config.roles !== undefined && Object.keys(config.roles).length > 0)
    out.roles = config.roles;
  if (
    config.identities !== undefined &&
    Object.keys(config.identities).length > 0
  )
    out.identities = config.identities;
  if (
    config.delegates !== undefined &&
    Object.keys(config.delegates).length > 0
  )
    out.delegates = config.delegates;
  if (config.prices !== undefined) out.prices = config.prices;
  return out;
}

const HEADER =
  "# ofs-runtime machine config. See docs/config.md. Rewritten by `ofs register` and `ofs checkout` (comments are not kept).\n";

/** Validates and writes the config atomically (a temporary file renamed over the old one). */
export function writeConfig(
  config: MachineConfig,
  env: NodeJS.ProcessEnv = process.env,
): void {
  const valid = parseConfig(serializable(config));
  const file = configPath(env);
  mkdirSync(ofsHome(env), { recursive: true });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    writeFileSync(tmp, HEADER + stringify(serializable(valid)), {
      mode: 0o600,
    });
    renameSync(tmp, file);
  } catch (error) {
    rmSync(tmp, { force: true });
    throw error;
  }
}

/** Read, change, write. The file keeps the name it gives a role (`readConfig`). */
export function updateConfig<T>(
  env: NodeJS.ProcessEnv,
  change: (config: MachineConfig) => T,
): T {
  const config = readWritten(env);
  const result = change(config);
  writeConfig(config, env);
  return result;
}

/** The machine config's component sources and cache directory, as options for `validateFactory`. */
export function componentSourceOptions(
  config: MachineConfig,
  env: NodeJS.ProcessEnv = process.env,
): SourceOptions {
  return {
    sources: config.sources as unknown as SourceSpec[],
    cacheDir: defaultCacheDir(env),
  };
}
