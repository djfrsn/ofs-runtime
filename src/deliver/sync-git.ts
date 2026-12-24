/**
 * `git` as the target sync runs it (`x-ofs.deliver.sync`, docs/delivery.md): with the delivery's
 * environment and no prompt, never running the user's hooks or a file-system monitor, never
 * signing, and with every merge driver of the checkout's own configuration switched off — that
 * configuration is writable by an agent, and a driver names a program git would start with the
 * runtime's environment. A filter there stops the sync instead (`safeGitIn`).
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
const QUIET = [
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

/** `git` in the task's worktree, with `input` on its standard input. */
export type Git = (
  args: readonly string[],
  input?: string,
) => Promise<ProgramResult>;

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
  return (args, input) =>
    run(gitPath, ["-C", dir, ...settings, ...args], dir, input);
}

/** The scopes of the configuration an agent cannot write: the user's and the machine's. */
const TRUSTED_SCOPES: ReadonlySet<string> = new Set(["global", "system"]);

/** What `safeGitIn` gives: `git` to run, or why the sync does not run, in the runtime's words. */
export type SafeGit = { git: Git } | { refused: string };

/**
 * The `-c` settings `safeGitIn` runs with, or why the sync does not run. A driver or a filter of
 * the user's or the machine's own configuration is theirs, and runs as it does in every checkout
 * (a filter like Git LFS's is needed to write the files right). One the checkout's own
 * configuration declares (`local`, `worktree`, or a `-c` of the environment) can be an agent's:
 * its merge driver is switched off — the shell's own `exit 1`, so its merge is a conflict — and
 * the sync refuses to run beside its filter, which no setting can switch off without changing
 * the files git writes.
 */
async function settingsFor(
  git: Git,
): Promise<{ settings: string[] } | { refused: string }> {
  const r = await git([
    "config",
    "--null",
    "--show-scope",
    "--name-only",
    "--get-regexp",
    DRIVERS,
  ]);
  // `git config --get-regexp` exits 1 when nothing matches: no driver, nothing to switch off.
  if (r.code === 1 && r.stdout === "") return { settings: QUIET };
  if (r.code !== 0) return { refused: CONFIG_UNREAD };
  const fields = r.stdout.split("\0");
  const merges = new Set<string>();
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const scope = fields[i] ?? "";
    const name = fields[i + 1] ?? "";
    if (TRUSTED_SCOPES.has(scope)) continue;
    const section = name.slice(0, name.lastIndexOf("."));
    if (section.startsWith("filter."))
      return {
        refused: `the checkout's own git configuration (${scope}) declares the filter ${JSON.stringify(section.slice("filter.".length))}, which the runtime does not run, so the sync merges nothing`,
      };
    if (/[=\n\r]/.test(section)) return { refused: CONFIG_UNREAD };
    merges.add(section);
  }
  // A driver's `recursive` names another driver, which is switched off in its own right.
  const off = [...merges].flatMap((m) => ["-c", `${m}.driver=exit 1`]);
  return { settings: [...QUIET, ...off] };
}

const CONFIG_UNREAD =
  "the checkout's git configuration could not be read, or names a merge driver the runtime cannot switch off, so the sync merges nothing";

/**
 * `git` in `dir` with hooks, the file-system monitor and signing off (`QUIET`) and every merge
 * driver of the checkout's own configuration switched off, for every command it runs; or why the
 * sync does not run (`refused`). A refusal stops the delivery: the target is then not known, and
 * the commit is never pushed unlooked-at for a cause an agent can make.
 */
export async function safeGitIn(
  tool: { gitPath: string; run: RunTool },
  dir: string,
): Promise<SafeGit> {
  const found = await settingsFor(gitIn(tool.gitPath, tool.run, dir, QUIET));
  return "refused" in found
    ? found
    : { git: gitIn(tool.gitPath, tool.run, dir, found.settings) };
}

export async function revParse(
  git: Git,
  rev: string,
): Promise<string | undefined> {
  const r = await git(["rev-parse", "--verify", "--quiet", rev]);
  const sha = r.stdout.trim();
  return r.code === 0 && SHA.test(sha) ? sha : undefined;
}
