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
import { UNTRANSLATED } from "../registry/git.js";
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
  // Untranslated: a held lock is read from git's message (`git-locks.ts`).
  const env = buildCommandEnv(ask.commands, { ...TOOL_ENV, ...UNTRANSLATED });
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

/** What `safeGitIn` gives: `git` to run, or why it does not run there, in the runtime's words. */
export type SafeGit = { git: Git } | { refused: string };

/** Why a sync beside a refusal of `safeGitIn` does nothing: the refusal, and what comes of it. */
export const syncRefused = (refused: string): string =>
  `${refused}, so the sync merges nothing`;

/**
 * The settings whose name matches `pattern` that the checkout's own configuration holds, which an
 * agent can write: every scope but the `trusted` ones. Undefined when git could not say.
 */
async function ownSettings(
  git: Git,
  pattern: string,
  trusted: ReadonlySet<string> = TRUSTED_SCOPES,
): Promise<{ scope: string; name: string }[] | undefined> {
  const r = await git([
    "config",
    "--null",
    "--show-scope",
    "--name-only",
    "--get-regexp",
    pattern,
  ]);
  // `git config --get-regexp` exits 1 when nothing matches.
  if (r.code === 1 && r.stdout === "") return [];
  if (r.code !== 0) return undefined;
  const fields = r.stdout.split("\0");
  const own: { scope: string; name: string }[] = [];
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const scope = fields[i] ?? "";
    if (!trusted.has(scope)) own.push({ scope, name: fields[i + 1] ?? "" });
  }
  return own;
}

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
  const own = await ownSettings(git, DRIVERS);
  if (own === undefined) return { refused: CONFIG_UNREAD };
  const merges = new Set<string>();
  for (const { scope, name } of own) {
    const section = name.slice(0, name.lastIndexOf("."));
    if (section.startsWith("filter."))
      return {
        refused: `the checkout's own git configuration (${scope}) declares the filter ${JSON.stringify(section.slice("filter.".length))}, which the runtime does not run`,
      };
    if (/[=\n\r]/.test(section)) return { refused: CONFIG_UNREAD };
    merges.add(section);
  }
  // A driver's `recursive` names another driver, which is switched off in its own right.
  const off = [...merges].flatMap((m) => ["-c", `${m}.driver=exit 1`]);
  return { settings: [...QUIET, ...off] };
}

const CONFIG_UNREAD =
  "the checkout's git configuration could not be read, or names a merge driver the runtime cannot switch off";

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

/**
 * The settings by which a checkout can make a fetch start a program of its choice, or use a
 * transport that is one: ssh, the proxy, the password prompt, the credential helper, the command
 * that lists the refs of an alternate store, the remote's side of the fetch, a remote helper, the
 * rules on transports, and a hook declared in the configuration, which git 2.54 runs whatever
 * `core.hooksPath` says (a fetch moves a ref, so `reference-transaction` runs). Filters are among
 * them although a fetch runs none: a look would refuse the checkout, so there is nothing to fetch
 * for. git prints section and key in lower case.
 */
const FETCH_PROGRAMS =
  "^(core\\.(sshcommand|gitproxy|askpass|alternaterefscommand)|credential\\.(.+\\.)?helper|remote\\..+\\.(uploadpack|vcs)|protocol\\.(.+\\.)?allow|hook\\..+|filter\\..+\\.(clean|smudge|process))$";

/**
 * The scopes a fetch trusts. Apple's git names its credential helper in a file it brings along,
 * and gives that file's scope as `unknown`; a checkout's own files are `local` or `worktree`.
 */
const FETCH_TRUSTED: ReadonlySet<string> = new Set([
  ...TRUSTED_SCOPES,
  "unknown",
]);

/**
 * With `GIT_PROTOCOL_FROM_USER=0` (`FETCH_ENV`) git uses only the transports it knows to be safe
 * (ssh, https, http, git): no remote helper unless the person's own configuration always allows
 * it. A path on this machine is allowed besides, and `ext::`, which is a command, never.
 */
const FETCH_TRANSPORTS = [
  "-c",
  "protocol.file.allow=always",
  "-c",
  "protocol.ext.allow=never",
];

/**
 * `git` in `dir` for a fetch nobody asked for (`src/runtime/target-fetch.ts`), or why the runtime
 * does not fetch there: its own configuration holds a setting of `FETCH_PROGRAMS`. The same
 * setting in the user's or the machine's configuration is theirs, and is used.
 */
export async function fetchGitIn(
  tool: { gitPath: string; run: RunTool },
  dir: string,
): Promise<SafeGit> {
  const { gitPath, run } = tool;
  const own = await ownSettings(
    gitIn(gitPath, run, dir, QUIET),
    FETCH_PROGRAMS,
    FETCH_TRUSTED,
  );
  if (own === undefined)
    return { refused: "the checkout's git configuration could not be read" };
  const [first] = own;
  if (first === undefined)
    return { git: gitIn(gitPath, run, dir, [...QUIET, ...FETCH_TRANSPORTS]) };
  // Without the middle of the name: it can be an address, and hold a credential.
  const parts = first.name.split(".");
  const name = [parts[0], ...(parts.length > 2 ? ["*"] : []), parts.at(-1)];
  return {
    refused: `the checkout's own git configuration (${first.scope}) sets ${name.join(".")}, with which a fetch could start a program the runtime does not run`,
  };
}

export async function revParse(
  git: Git,
  rev: string,
): Promise<string | undefined> {
  const r = await git(["rev-parse", "--verify", "--quiet", rev]);
  const sha = r.stdout.trim();
  return r.code === 0 && SHA.test(sha) ? sha : undefined;
}
