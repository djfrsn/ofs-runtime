/**
 * The machine config: `$OFS_HOME/config.yaml`. It holds everything that is specific to one
 * machine (where factories and checkouts are, adapter overrides, limits), so factory files never
 * hold machine paths. See docs/config.md.
 */
// Types only: reading the machine config loads no component source, and with it no loader and no
// Ajv (373).
import type { SourceOptions, SourceSpec } from "../resolve/sources/index.js";
import { existsSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { parse, stringify } from "yaml";
import { z } from "zod";
import {
  limitsSchema,
  writtenLimits,
  type WrittenLimits,
} from "./limits-config.js";
import {
  branchSourceProblem,
  defaultCacheDir,
  ofsHome,
  parsedOnce,
  withEnvFile,
} from "../exec/home.js";
import { identitiesSchema } from "../identity/config.js";
import { locateAdapter, resolveAdapters } from "../harness/adapters.js";
import {
  chooseHarness,
  harnessToWrite,
  stripFor,
  type HarnessChoice,
} from "../harness/env.js";
import {
  applyPolicyOverride,
  defaultPermissionPolicy,
} from "../harness/permissions.js";
import { pricesSchema } from "../harness/prices.js";
import { ROLE_NAME } from "../review/roles.js";
import { actorSettingSchema } from "../exec/actor.js";
import {
  DEFAULT_NOTE_STALE_MINUTES,
  gateNotesSchema,
} from "../exec/gate-note-types.js";
import { delegatesSchema } from "./delegates.js";
import { editFile, editOf } from "./config-edit.js";
import { replaceFile } from "./config-file.js";
import { removedKeys } from "./removed-keys.js";

/** A configuration problem: the file cannot be read, parsed or validated. */
export class MachineConfigError extends Error {}

const absolutePath = z
  .string()
  .min(1)
  .refine((p) => isAbsolute(p), { message: "must be an absolute path" });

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

/** `auto`: the runner resolves a failed task whose work is in its target branch (docs/cli.md). */
const resolveSchema = z
  .object({
    auto: z.boolean().default(true),
    /** Minutes between two fetches of a target such a task may have reached; 0 fetches nothing. */
    fetchMinutes: z.number().int().min(0).default(5),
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
    /** More reviewers; a review stage uses the most independent one, and equal ones take turns. */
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
    defaultHarness: z.string().min(1).optional(),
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
    /** Failed tasks the runner resolves by itself (docs/config.md). */
    resolve: resolveSchema.prefault({}),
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
    /** The person's name in the events they cause; `OFS_ACTOR` goes over it (docs/config.md). */
    actor: actorSettingSchema.optional(),
  })
  .strict();

/** The config as the file holds it: `defaultHarness` only when a person wrote it. */
type FileConfig = z.output<typeof configSchema>;
/** The config as it is used: with the harness chosen for this machine (`chooseHarness`). */
export type MachineConfig = FileConfig & {
  defaultHarness: string;
  harness: HarnessChoice;
};
export type RoleMapping = z.output<typeof roleSchema>;
export type RegisteredFactory = z.output<typeof factoryEntrySchema>;

export function configPath(env: NodeJS.ProcessEnv = process.env): string {
  return join(ofsHome(env), "config.yaml");
}

export function defaultConfig(): MachineConfig {
  return withHarness(configSchema.parse({}), {});
}

/** The config with its harness chosen: the file's own, else what `env` says (docs/config.md). */
function withHarness(
  config: FileConfig,
  env: NodeJS.ProcessEnv,
): MachineConfig {
  const { adapters } = resolveAdapters(config.adapters);
  const harness = chooseHarness(config.defaultHarness, env, (type) => {
    const adapter = adapters[type];
    const missing = () => {
      const at = adapter ? locateAdapter(adapter, env) : undefined;
      return at?.found === false ? at.what : undefined;
    };
    const strip = adapter ? stripFor(adapter, env) : [];
    return { known: adapter !== undefined, strip, missing };
  });
  return { ...config, defaultHarness: harness.type, harness };
}

/** Validates a parsed config value. Throws `MachineConfigError` listing every problem. */
export function parseConfig(value: unknown, where = "config.yaml"): FileConfig {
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

/** `$OFS_HOME/config.yaml`, or the default config; `implementer` is also under its older name `worker` (915). */
export function readConfig(
  env: NodeJS.ProcessEnv = process.env,
): MachineConfig {
  const config = withHarness(readWritten(env), withEnvFile(env));
  const role = config.roles?.["implementer"] ?? config.roles?.["worker"];
  if (role === undefined) return config;
  const roles = { ...config.roles, implementer: role, worker: role };
  return { ...config, roles };
}

const readConfigFile = parsedOnce((text) => parseConfig(parse(text)));

/** The config with the keys the file has, as it is changed and written back. */
function readWritten(env: NodeJS.ProcessEnv): FileConfig {
  const file = configPath(env);
  if (!existsSync(file)) return configSchema.parse({});
  try {
    return readConfigFile(file);
  } catch (error) {
    if (error instanceof MachineConfigError) throw error;
    throw new MachineConfigError(
      `config.yaml cannot be parsed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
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
      for (const key of removedKeys(this.last)) {
        if (!this.said.has(key))
          this.onNotice(`warning: ${configPath(this.env)}: ${key}`);
        this.said.set(key, key);
      }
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

/** The config as written to config.yaml; keys are added in the order they appear in the file. */
type WrittenConfig = Partial<
  Omit<FileConfig, "limits" | "mcp" | "commands">
> & {
  limits?: WrittenLimits;
  mcp?: { autoStart: false };
  commands?: MachineConfig["commands"];
};

/** Adds to `out` the settings of the runtime's own behaviour that differ from their defaults. */
function writeChangedSettings(config: FileConfig, out: WrittenConfig): void {
  if (!config.mcp.autoStart) out.mcp = { autoStart: false };
  if (config.gateNotes.staleMinutes !== DEFAULT_NOTE_STALE_MINUTES)
    out.gateNotes = config.gateNotes;
  if (
    config.triggers.keepDays !== DEFAULT_POLL_KEEP_DAYS ||
    config.triggers.keepPolls !== DEFAULT_POLL_KEEP_POLLS
  )
    out.triggers = config.triggers;
  if (!isDeepStrictEqual(config.resolve, resolveSchema.parse({})))
    out.resolve = config.resolve;
}

/** The config as written: defaults that were not changed are left out, to keep the file short. */
function serializable(
  config: FileConfig & { harness?: HarnessChoice },
): WrittenConfig {
  const out: WrittenConfig = {};
  out.factories = config.factories;
  out.checkouts = config.checkouts;
  if (config.adapters !== undefined) out.adapters = config.adapters;
  // Only what a person chose: a harness the runtime chose itself is never written (772).
  out.defaultHarness = harnessToWrite(config.defaultHarness, config.harness);
  if (config.sources.length > 0) out.sources = config.sources;
  out.limits = writtenLimits(config.limits);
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
  if (config.actor !== undefined) out.actor = config.actor;
  return out;
}

const HEADER =
  "# ofs-runtime machine config. See docs/config.md. Rewritten by `ofs register` and `ofs checkout` (comments are not kept).\n";

/** Validates and writes the config atomically (a temporary file renamed over the old one). */
export function writeConfig(
  config: FileConfig & { harness?: HarnessChoice },
  env: NodeJS.ProcessEnv = process.env,
): void {
  const valid = parseConfig(serializable(config));
  replaceFile(configPath(env), HEADER + stringify(serializable(valid)));
}

/**
 * Read, change, write. The file keeps the name it gives a role (`readConfig`). A change of one
 * setting that `config-edit.ts` knows leaves the rest of the file as it is written, comments and
 * all, or is refused; a change of nothing writes nothing.
 */
export function updateConfig<T>(
  env: NodeJS.ProcessEnv,
  change: (config: FileConfig) => T,
): T {
  const config = readWritten(env);
  const before = structuredClone(config);
  const result = change(config);
  if (isDeepStrictEqual(before, config)) return result;
  const edit = editOf(before, config);
  if (edit === undefined) {
    writeConfig(config, env);
    return result;
  }
  if (!editFile(configPath(env), edit, parseConfig))
    throw new MachineConfigError(
      "config.yaml is written in a form in which the runtime cannot change this one setting and keep the rest as it is (an alias, for example); change it by hand",
    );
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
