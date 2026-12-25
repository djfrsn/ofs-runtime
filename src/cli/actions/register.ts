/** The work of `ofs register`; `src/cli/commands/register.ts` declares the command. */
import { resolve } from "node:path";
import { sourceSettingText } from "../../registry/config.js";
import {
  RegistryError,
  registerFactory,
  type RegisterResult,
} from "../../registry/registry.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { formatDiagnostic } from "../format.js";
import { json } from "../shared.js";

/** The checkouts and environment `registerFactory` takes. */
type RegisterOptions = NonNullable<Parameters<typeof registerFactory>[1]>;

export interface RegisterFlags {
  checkout: string[];
  /** Read the factory from this branch (414). */
  branch?: string;
  /** Read the factory from the working tree again. */
  worktree?: boolean;
  json?: boolean;
}

/** The source the flags ask for; both at once is a usage error. */
function sourceChoice(opts: RegisterFlags): RegisterOptions["source"] {
  if (opts.branch !== undefined && opts.worktree === true)
    throw new RegistryError(
      "--branch and --worktree name two sources; give one",
    );
  if (opts.branch !== undefined) return { branch: opts.branch };
  return opts.worktree === true ? "worktree" : undefined;
}

export async function registerAction(
  context: CliContext,
  path: string,
  opts: RegisterFlags,
): Promise<void> {
  const { io, setExitCode, options } = context;
  const base = options.cwd ?? process.cwd();
  try {
    const checkouts: Record<string, string> = {};
    for (const spec of opts.checkout) {
      const at = spec.indexOf("=");
      if (at <= 0 || at === spec.length - 1)
        throw new RegistryError(
          `--checkout ${JSON.stringify(spec)}: write owner/name=<dir>`,
        );
      checkouts[spec.slice(0, at)] = resolve(base, spec.slice(at + 1));
    }
    const env = options.env ?? process.env;
    const registerOptions: RegisterOptions = {
      checkouts,
      env,
      // Only a person changes where a registered factory, or the factory of a store's tasks,
      // is read from (414, 426).
      confirmSourceChange: async (factory) => {
        const { humanTerminal } = await import("../human-terminal.js");
        humanTerminal(
          context,
          { env },
          `change where factory ${factory} is read from`,
        );
      },
    };
    const source = sourceChoice(opts);
    if (source !== undefined) registerOptions.source = source;
    const result = await registerFactory(resolve(base, path), registerOptions);
    if (opts.json) json(io, result);
    else {
      printRegistered(io, result);
      const { askedIn } = await import("../../complaints/read.js");
      io.stdout(askedText(await askedIn(result.factory, env)));
    }
    setExitCode(EXIT.ok);
  } catch (error) {
    const { reportError } = await import("../report-error.js");
    setExitCode(reportError(io, error));
  }
}

/** Whether the factory's agents are asked what slowed them down, and how a person changes it. */
function askedText(asked: boolean | undefined): string {
  if (asked === undefined) return "";
  return asked
    ? "  complaints: agents are asked what slowed them down (ofs complaints); to turn it off, set x-ofs.complaints: false in factory.yaml\n"
    : "  complaints: agents are not asked what slowed them down (x-ofs.complaints: false in factory.yaml)\n";
}

/** The result of `ofs register` in words. */
function printRegistered(io: CliIO, result: RegisterResult): void {
  const f = result.factory;
  io.stdout(
    `${result.created ? "registered" : "updated"} ${f.name} (${f.id}) at ${f.path}\n`,
  );
  if (f.source !== undefined)
    io.stdout(`  source: ${sourceSettingText(f.source)}\n`);
  for (const d of result.diagnostics) io.stdout(`  ${formatDiagnostic(d)}\n`);
  for (const c of result.checkouts) {
    for (const w of c.warnings) io.stdout(`  warning: ${c.key}: ${w}\n`);
  }
  for (const r of result.repositories) {
    io.stdout(
      r.checkout
        ? `  repository ${r.repo}: ${r.checkout}\n`
        : `  repository ${r.repo}: no checkout; map it with: ofs checkout ${r.repo} <dir>\n`,
    );
  }
  for (const w of result.warnings) io.stdout(`  warning: ${w}\n`);
}
