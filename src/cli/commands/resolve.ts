import { existsSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { resolve } from "node:path";
import type { Command } from "commander";
import { validateFactory } from "../../load/index.js";
import { countBySeverity } from "../../load/diagnostics.js";
import type { Diagnostic, JsonObject } from "../../model/types.js";
import { renderEffective, renderEffectiveText } from "../../resolve/render.js";
import type { SourceOptions, SourceSpec } from "../../resolve/sources/index.js";
import { componentSourceOptions, readConfig } from "../../registry/config.js";
import { TASK_ID_PATTERN } from "../../exec/ids.js";
import type { CliCommand, CliContext } from "../context.js";
import { formatDiagnostic, formatSummary } from "../format.js";
import { resolveTaskAction, type ResolveTaskFlags } from "./resolve-task.js";

function expandHome(path: string): string {
  return path === "~" || path.startsWith("~/")
    ? homedir() + path.slice(1)
    : path;
}

const GIT_ADDRESS =
  /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+|[A-Za-z][A-Za-z0-9+.-]*:\/\/\S+|[^\s@/]+@[^\s:/]+:\S+)$/;

/**
 * Parses one `--source` value: `path:<dir>`, `git:<address>[#<ref>]`, a path (starting
 * with `.`, `/`, `~` or a drive letter, or an existing directory), or a git address
 * (`owner/repo`, a URL, `user@host:path`) with an optional `#<ref>`.
 */
export function parseSourceArg(value: string): SourceSpec {
  const git = (address: string): SourceSpec => {
    const hash = address.lastIndexOf("#");
    const [addr, ref] =
      hash > 0
        ? [address.slice(0, hash), address.slice(hash + 1)]
        : [address, ""];
    if (!GIT_ADDRESS.test(addr) || addr.startsWith("-"))
      throw new Error(
        `--source ${JSON.stringify(value)}: not a git address (owner/repo, a URL or user@host:path)`,
      );
    return ref === "" ? { git: addr } : { git: addr, ref };
  };
  if (value.startsWith("path:"))
    return { path: resolve(expandHome(value.slice(5))) };
  if (value.startsWith("git:")) return git(value.slice(4));
  // Anything that looks like a path is a path (a missing directory then fails as a source),
  // so a mistyped relative path is never fetched from GitHub as owner/repo.
  if (/^(\.{1,2}(\/|\\|$)|\/|~(\/|$)|[A-Za-z]:[\\/])/.test(value))
    return { path: resolve(expandHome(value)) };
  if (existsSync(value) && statSync(value).isDirectory())
    return { path: resolve(value) };
  return git(value);
}

export interface SourceFlags {
  source?: string[];
  refresh?: boolean;
  offline?: boolean;
}

/**
 * Source options for `validate` and `resolve`: the `--source` flags, then the machine
 * config's `sources`, so both commands resolve what `ofs register` and `ofs run` resolve.
 */
export function sourceOptions(
  flags: SourceFlags,
  env: NodeJS.ProcessEnv = process.env,
): SourceOptions {
  const machine = componentSourceOptions(readConfig(env), env);
  const options: SourceOptions = {
    sources: [
      ...(flags.source ?? []).map(parseSourceArg),
      ...(machine.sources ?? []),
    ],
  };
  if (machine.cacheDir !== undefined) options.cacheDir = machine.cacheDir;
  if (flags.refresh) options.refresh = true;
  if (flags.offline) options.offline = true;
  return options;
}

/** Adds `--source`, `--refresh` and `--offline` to a command. */
export function withSourceFlags(command: Command): Command {
  return command
    .option(
      "--source <path-or-git>",
      "extra component source, after the factory's x-ofs.sources (repeatable): a directory, owner/repo[#ref] or a git URL",
      (v: string, all: string[]) => [...all, v],
      [],
    )
    .option("--refresh", "fetch git component sources again even when cached")
    .option("--offline", "never fetch; use only cached git component sources");
}

/** What `ofs resolve --json` prints; `factory` only when the factory resolved. */
interface ResolveJson {
  valid: boolean;
  errors: number;
  warnings: number;
  diagnostics: readonly Diagnostic[];
  factory?: JsonObject;
}

/** `ofs resolve <dir>`: prints the expanded factory; exit 0 only for a valid factory. */
async function resolveFactory(
  context: CliContext,
  dir: string,
  opts: SourceFlags & { json?: boolean },
): Promise<void> {
  const { io, setExitCode, options: cli } = context;
  let options: SourceOptions;
  try {
    options = sourceOptions(opts, cli.env ?? process.env);
  } catch (err) {
    io.stderr(`${err instanceof Error ? err.message : String(err)}\n`);
    setExitCode(2);
    return;
  }
  const { diagnostics, effective } = await validateFactory(dir, options);
  const { errors, warnings } = countBySeverity(diagnostics);
  if (opts.json) {
    const out: ResolveJson = {
      valid: errors === 0,
      errors,
      warnings,
      diagnostics,
    };
    if (effective) out.factory = renderEffective(effective);
    io.stdout(JSON.stringify(out, null, 2) + "\n");
  } else {
    for (const d of diagnostics) io.stdout(formatDiagnostic(d) + "\n");
    if (effective) io.stdout(renderEffectiveText(effective));
    else io.stdout(formatSummary(diagnostics) + "\n");
  }
  setExitCode(errors === 0 ? 0 : 1);
}

/**
 * `ofs resolve <dir | task>`: one command for two things the word means in this runtime
 * (decision 336). An argument shaped like a task id (`t-k3m9qa`) resolves **a task** a
 * person finished by hand (`resolve-task.ts`); anything else is a factory folder whose expanded
 * factory is printed. A factory folder whose own name looks like a task id is named as a path
 * (`./t-k3m9qa`).
 *
 * A task may also be named by its **ticket key** (decision D-key-2), which is not a shape a folder
 * can be told from, so `--note` — required for a task and meaningless for a factory — is what says
 * the argument is a task: `ofs resolve 0.2.5-2 --note "..."`.
 */
export const resolveCommand: CliCommand = {
  register(program, context) {
    withSourceFlags(
      program
        .command("resolve")
        .description(
          "Resolve shared components and print the expanded factory, or mark a failed task as finished by hand (a task id)",
        )
        .argument(
          "<dir-or-task>",
          "factory root (the directory holding factory.yaml), or the id of a failed or cancelled task (its ticket key with --note)",
        )
        .option("--json", "print the expanded factory, or the task, as JSON")
        .option(
          "--note <text>",
          "a task: why it counts as done (required, kept in the log)",
        )
        .option(
          "--commit <sha>",
          "a task: the commit the work is in, full or abbreviated",
        ),
    ).action(
      (
        target: string,
        opts: SourceFlags & ResolveTaskFlags & { json?: boolean },
      ) =>
        TASK_ID_PATTERN.test(target) || opts.note !== undefined
          ? resolveTaskAction(context, target, opts)
          : resolveFactory(context, target, opts),
    );
  },
};
