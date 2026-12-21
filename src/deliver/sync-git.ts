/**
 * `git` as the target sync runs it (`x-ofs.deliver.sync`, docs/delivery.md): with the delivery's
 * environment and no prompt, never running the user's hooks or a file-system monitor, never
 * signing, and with every merge driver and filter of the checkout's configuration switched off —
 * that configuration is writable by an agent, and each of those names a program git would start
 * with the runtime's environment.
 */
import { buildCommandEnv, type CommandEnvRule } from "../exec/command-env.js";
import type { OfsEvent } from "../exec/events.js";
import type { FactoryPaths } from "../exec/home.js";
import type { Identities } from "../identity/tokens.js";
import { gitEnvironment } from "./identity.js";
import { programPath, TOOL_ENV, type ProgramResult } from "./programs.js";
import type { DeliverSpec } from "./settings.js";
import { toolRunner, type RunTool } from "./target.js";

/** Never run the user's hooks or a file-system monitor, never sign. */
export const QUIET = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "commit.gpgsign=false",
];

/** The settings of a merge driver or a filter: each names a program git would start. */
const DRIVERS = "^(merge|filter)\\..+\\.(driver|clean|smudge|process)$";

export const SHA = /^[0-9a-f]{40,64}$/;

/** What every use of `git` here needs from the executor. */
export interface GitAsk {
  paths: FactoryPaths;
  taskId: string;
  spec: DeliverSpec;
  /** Every event of the task: the workspace record, the parent of a stacked task. */
  events: readonly OfsEvent[];
  commands?: CommandEnvRule | undefined;
  identities?: Identities | undefined;
}

/** `git` in the task's worktree. */
export type Git = (args: readonly string[]) => Promise<ProgramResult>;

/** The tools of one sync: the environment, `git`'s path and its runner. */
export interface SyncTools {
  env: NodeJS.ProcessEnv;
  gitPath: string;
  run: RunTool;
}

/** The tools of one sync, or undefined when there is no `git`. */
export function tools(ask: GitAsk): SyncTools | undefined {
  const env = buildCommandEnv(ask.commands, TOOL_ENV);
  const gitPath = programPath("git", env);
  if (gitPath === undefined) return undefined;
  const run = toolRunner(
    gitEnvironment({ env, as: ask.spec.as, identities: ask.identities }),
  );
  return { env, gitPath, run };
}

function gitIn(
  gitPath: string,
  run: RunTool,
  dir: string,
  settings: readonly string[] = [],
): Git {
  return (args) => run(gitPath, ["-C", dir, ...settings, ...args], dir);
}

/**
 * `-c` settings that switch off every merge driver and filter the checkout's configuration
 * declares. A driver's merge then fails as a conflict (the shell's own `exit 1`), and a filter
 * does nothing; git's own drivers (`text`, `union`, `binary`) are not touched. Undefined when the
 * configuration cannot be read, or names a driver no `-c` can name: the caller merges nothing then.
 */
async function withoutDrivers(git: Git): Promise<string[] | undefined> {
  const r = await git([
    "config",
    "--null",
    "--name-only",
    "--get-regexp",
    DRIVERS,
  ]);
  // `git config --get-regexp` exits 1 when nothing matches: no driver, nothing to switch off.
  if (r.code === 1 && r.stdout === "") return [];
  if (r.code !== 0) return undefined;
  const sections = new Set(
    r.stdout
      .split("\0")
      .filter((n) => n !== "")
      .map((n) => n.slice(0, n.lastIndexOf("."))),
  );
  const out: string[] = [];
  for (const section of sections) {
    if (/[=\n\r]/.test(section)) return undefined;
    // A driver's `recursive` names another driver, which is switched off in its own right.
    if (section.startsWith("merge."))
      out.push("-c", `${section}.driver=exit 1`);
    else
      for (const key of ["process", "clean", "smudge"])
        out.push("-c", `${section}.${key}=`);
    if (section.startsWith("filter."))
      out.push("-c", `${section}.required=false`);
  }
  return out;
}

/** `git` in `dir` with every driver of its configuration switched off, or undefined. */
export async function safeGitIn(
  tool: { gitPath: string; run: RunTool },
  dir: string,
): Promise<Git | undefined> {
  const settings = await withoutDrivers(gitIn(tool.gitPath, tool.run, dir));
  return settings === undefined
    ? undefined
    : gitIn(tool.gitPath, tool.run, dir, settings);
}

/** What `safeGitIn` cannot run with, in the runtime's words. */
export const DRIVERS_UNREAD =
  "the checkout's git configuration could not be read, or names a merge driver or a filter the runtime cannot switch off";

export async function revParse(
  git: Git,
  rev: string,
): Promise<string | undefined> {
  const r = await git(["rev-parse", "--verify", "--quiet", rev]);
  const sha = r.stdout.trim();
  return r.code === 0 && SHA.test(sha) ? sha : undefined;
}
