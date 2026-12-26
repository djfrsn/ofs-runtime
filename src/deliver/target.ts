/**
 * Where a delivery goes: the task's worktree, the branch to push, the remote to push it to and
 * the target branch. Everything an agent could write is taken from the task's log
 * (`workspace.prepared`, decision 235), never from the workspace manifest or any other file.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { readRef } from "../registry/git-files.js";
import {
  describeRemote,
  parseCheckoutKey,
  parseRemoteUrl,
  remoteMatches,
  type RemoteRepo,
} from "../registry/remote.js";
import type { NewEvent, WorkspacePreparedPayload } from "../exec/events.js";
import type { RepoRef } from "../model/types.js";
import type { DeliverCause, DeliverRemote } from "./types.js";
import type { DeliverSpec } from "./settings.js";
import {
  PROGRAM_TIMEOUT_MS,
  programPath,
  runProgram,
  withoutCredentials,
  type ProgramResult,
} from "./programs.js";

/** How a delivery runs one command of `git` or `gh`, with `input` on its standard input. */
export type RunTool = (
  file: string,
  args: readonly string[],
  cwd: string,
  input?: string,
) => Promise<ProgramResult>;

/** Why a step of a delivery could not be done. */
export interface DeliverProblem {
  cause: DeliverCause;
  reason: string;
  /** A new try cannot change it (`lasting.ts`): the task stops at once. */
  lasts?: boolean;
}

/** A step of a delivery that produced `T`, or the problem that stopped it. */
export type Step<T> = T | { problem: DeliverProblem };

/** Whether a step of a delivery was stopped by a problem. */
export function stopped<T extends object>(
  step: Step<T>,
): step is { problem: DeliverProblem } {
  return "problem" in step;
}

/** A problem as a step's result. */
function stop<T extends object>(cause: DeliverCause, reason: string): Step<T> {
  return { problem: { cause, reason } };
}

export interface DeliveryTarget {
  /** Absolute path of the task's worktree. */
  dir: string;
  /** `owner/name` (with the forge when declared) of the repository, from the task's log. */
  repository: string;
  /** The task's branch, from the task's log. */
  branch: string;
  /** The remote's name in the checkout (usually `origin`). Its URL is never kept. */
  remote: string;
  /** Host of the remote, when its URL is a forge URL. */
  host?: string;
  /** `host/owner/name` of the remote, when its URL is a forge URL: what `gh --repo` is given. */
  repo?: string;
  /** The pull request's target branch. It is never pushed. */
  base: string;
}

/** The remote of a payload, as the log names it (never a URL). */
export function remoteOf(target: DeliveryTarget): DeliverRemote {
  const remote = { repository: target.repository, remote: target.remote };
  return target.host === undefined ? remote : { ...remote, host: target.host };
}

/**
 * Builds the runner of `git` and `gh` for one delivery.
 *
 * `secrets` are removed from both output streams of every run, before anything reads them: a `gh`
 * run made with the token of a named identity is given that token and the JSON Web Token it was
 * asked for, so no message, URL or event built from its output can carry either (docs/delivery.md).
 */
export function toolRunner(
  env: NodeJS.ProcessEnv,
  timeoutMs = PROGRAM_TIMEOUT_MS,
  secrets: readonly string[] = [],
): RunTool {
  return async (file, args, cwd, input) => {
    const options = { cwd, env, timeoutMs, input };
    const result = await runProgram(file, args, options);
    if (secrets.length === 0) return result;
    return {
      code: result.code,
      stdout: withoutCredentials(result.stdout, secrets),
      stderr: withoutCredentials(result.stderr, secrets),
    };
  };
}

/** The `git` and `gh` of one delivery, and how each is run. */
export interface DeliveryTools {
  git: string;
  gh: string;
  /**
   * Runs `git`, with the cleaned environment minus everything a named identity could speak
   * through: the push is git's own and is never given a token (`gitEnvironment`).
   */
  run: RunTool;
  /** The cleaned environment; the `gh` of a named identity adds its two variables to it. */
  env: NodeJS.ProcessEnv;
  /** What the delivery notices that somebody else did: recorded however it ends. */
  noticed: NewEvent[];
}

/**
 * `git` and `gh` as this machine has them, or why the delivery cannot run at all. Both are looked
 * up on the `PATH` of the cleaned environment; `git` is then run with `gitEnv`, which is that
 * environment without anything a named identity could speak through (decision 330).
 */
export function findTools(
  env: NodeJS.ProcessEnv,
  gitEnv: NodeJS.ProcessEnv,
): Step<DeliveryTools> {
  const git = programPath("git", env);
  if (git === undefined)
    return stop(
      "git-missing",
      "git is not on the PATH of the commands the runtime runs, so the task's branch cannot be pushed; install git, or pass its folder through commands.env.pass (docs/config.md)",
    );
  const gh = programPath("gh", env);
  if (gh === undefined)
    return stop(
      "gh-missing",
      "the GitHub CLI (gh) is not on the PATH of the commands the runtime runs, so no pull request can be opened; install it from cli.github.com and sign it in with: gh auth login",
    );
  return { git, gh, run: toolRunner(gitEnv), env, noticed: [] };
}

/**
 * Whether a remote is the repository the task's log names. The label is the one `repoLabel`
 * writes (`owner/name`, or `forge:owner/name`), so it is read back with the registry's own
 * parser and matched with the registry's own rule: owner and name, and the forge too when the
 * repository declares one. A label this runtime did not write matches nothing.
 */
function remoteIsRepository(label: string, remote: RemoteRepo): boolean {
  const key = parseCheckoutKey(label);
  if (key === undefined) return false;
  const repo: RepoRef = { owner: key.owner, name: key.name };
  if (key.forge !== undefined) repo.codeForge = key.forge;
  return remoteMatches(repo, remote);
}

/** The repository the task works in, from its log: exactly one worktree, and it is there. */
function worktree(
  record: WorkspacePreparedPayload | undefined,
  taskDir: string,
): Step<{ dir: string; repository: string; branch: string }> {
  const repos = record?.repos ?? [];
  const [only] = repos;
  if (only === undefined || repos.length !== 1) {
    return stop(
      "no-worktree",
      `delivery needs exactly one git worktree of the task, and its log holds ${repos.length}: a factory that delivers declares one repository, and this machine maps a checkout for it`,
    );
  }
  const dir = join(taskDir, only.dir);
  if (!existsSync(dir)) {
    return stop(
      "no-worktree",
      `the worktree of ${only.repository} at ${dir} is gone, so there is nothing to push; cancel the task, or let it run again in a workspace that has it`,
    );
  }
  return { dir, repository: only.repository, branch: only.branch };
}

/**
 * The remote a delivery pushes to, out of the names a checkout has: `origin` when it has one,
 * else its only remote. A checkout with several remotes and no `origin` has none, because the
 * runtime does not guess which one it was cloned from. `ofs doctor` asks the same question of a
 * registered factory's checkout, so both answer it with this one function.
 */
export function chooseRemoteName(names: readonly string[]): string | undefined {
  if (names.includes("origin")) return "origin";
  const [only] = names;
  return names.length === 1 ? only : undefined;
}

/** The names of the checkout's remotes, in the order git lists them. */
export function remoteNames(output: string): string[] {
  return output
    .split("\n")
    .map((s) => s.trim())
    .filter((s) => s !== "");
}

/** Asks git something in the checkout. */
type AskGit = (
  args: readonly string[],
) => Promise<Pick<ProgramResult, "code" | "stdout">>;

/**
 * A line of `git remote -v` that can be read in one way only: a name, an address and which of the
 * two it is. With a second tab, in the name or in the address, it does not say where the name ends.
 * With anything after the kind (git adds the filter of a partial clone, as it is written, in
 * brackets) it does not say where the address ends.
 */
const ADDRESS = /^([^\t]*)\t([^\t]*) \((fetch|push)\)$/;

/** The remotes of a checkout, as one look at them found them. */
export interface KnownRemotes {
  /**
   * Their names, as the lines begin. A line break in an address or in the filter of a
   * partial clone, or a tab in a name, can put one there that no remote has: `address` finds none
   * for it.
   */
  names: string[];
  /**
   * The address git fetches from, or pushes to, for one of them, as `git remote get-url` prints
   * it; undefined when git has none or it is not one line.
   */
  address: (
    name: string,
    which: "fetch" | "push",
  ) => Promise<string | undefined>;
}

/**
 * The remotes of a checkout, from one `git remote -v`. Of a checkout with one remote that has one
 * address of each kind, its two lines are the whole answer. An agent can write the configuration
 * they are printed from, so any other answer (more lines can be a second remote or address, or one
 * address with a line break in it) is not read: git is then asked for each address by itself.
 */
export async function knownRemotes(ask: AskGit): Promise<KnownRemotes> {
  const list = await ask(["remote", "-v"]);
  const lines = (list.code === 0 ? list.stdout : "")
    .split("\n")
    .map((line) => line.replace(/\r$/, ""))
    .filter((line) => line !== "");
  const names = [...new Set(lines.map((line) => line.split("\t")[0] ?? ""))];
  const [fetch, push] = lines.map((line) => ADDRESS.exec(line));
  if (
    lines.length === 2 &&
    names.length === 1 &&
    fetch?.[3] === "fetch" &&
    push?.[3] === "push"
  ) {
    const both = { fetch: fetch[2], push: push[2] };
    return { names, address: (_, which) => Promise.resolve(both[which]) };
  }
  return {
    names,
    address: async (name, which) => {
      const flag = which === "push" ? ["--push"] : [];
      const url = await ask(["remote", "get-url", ...flag, name]);
      const text = url.stdout.replace(/\r?\n$/, "");
      return url.code !== 0 || text === "" || text.includes("\n")
        ? undefined
        : text;
    },
  };
}

/** The remote of the task's checkout, or why the delivery cannot tell which one it is. */
function chooseRemote(known: KnownRemotes): Step<{ remote: string }> {
  const { names } = known;
  const chosen = chooseRemoteName(names);
  if (chosen !== undefined) return { remote: chosen };
  if (names.length === 0) {
    return stop(
      "no-remote",
      "the task's checkout has no git remote, so there is nothing to push to; add an origin remote to the checkout",
    );
  }
  return stop(
    "no-remote",
    `the task's checkout has several remotes (${names.join(", ")}) and none named origin, so the runtime cannot tell which one it was cloned from`,
  );
}

/**
 * The host of the remote, and the check that it is the repository the log names — its owner, its
 * name, and its forge when the repository declares one, so a record of `github:owner/name` never
 * pushes to another forge that happens to have the same path. A URL that is not a forge URL (a
 * local path, which the tests use) has no host and is not checked; the URL itself is never
 * returned, logged or printed.
 *
 * Both of the remote's addresses are checked: the one git fetches from and the one it pushes to
 * (`remote.<name>.pushurl`, `url.<base>.pushInsteadOf`). An agent can write the checkout's git
 * configuration, so a check of the fetch address alone would let a push go somewhere else.
 */
async function remoteHost(
  remote: string,
  known: KnownRemotes,
  repository: string,
): Promise<Step<{ host?: string; repo?: string }>> {
  const fetchedFrom = await known.address(remote, "fetch");
  const pushedTo = await known.address(remote, "push");
  if (fetchedFrom === undefined || pushedTo === undefined) {
    return stop(
      "no-remote",
      `git gives no URL in one line for the remote ${remote} of the task's checkout`,
    );
  }
  const fetched = parseRemoteUrl(fetchedFrom);
  const pushed = parseRemoteUrl(pushedTo);
  for (const parsed of [fetched, pushed]) {
    if (parsed !== undefined && !remoteIsRepository(repository, parsed)) {
      return stop(
        "no-remote",
        `the remote ${remote} of the task's checkout ${parsed === fetched ? "is" : "pushes to"} ${describeRemote(parsed)}, but the task's log says its repository is ${repository}; the runtime pushes only to the repository the task was prepared for`,
      );
    }
  }
  if ((fetched === undefined) !== (pushed === undefined)) {
    return stop(
      "no-remote",
      `the remote ${remote} of the task's checkout fetches from one kind of address and pushes to another, so the runtime cannot tell that the push goes to ${repository}`,
    );
  }
  if (pushed === undefined) return {};
  return { host: pushed.host, repo: describeRemote(pushed) };
}

/**
 * The target branch: the task's own (`taskTarget`), else the stage's `x-ofs.deliver.base`, else the default branch the remote
 * reported when the checkout was cloned (`refs/remotes/<remote>/HEAD`). Nothing is fetched.
 */
async function targetBranch(
  git: string,
  dir: string,
  remote: string,
  named: string | undefined,
  run: RunTool,
): Promise<Step<{ base: string }>> {
  if (named !== undefined) return { base: named };
  const name = `refs/remotes/${remote}/HEAD`;
  const known = readRef(dir, name);
  const ref =
    known === undefined
      ? (await run(git, ["-C", dir, "symbolic-ref", name], dir)).stdout.trim()
      : (known.target ?? "");
  const prefix = `refs/remotes/${remote}/`;
  if (ref.startsWith(prefix) && ref.length > prefix.length)
    return { base: ref.slice(prefix.length) };
  return stop(
    "no-base",
    `the remote ${remote} does not say which branch is its default (refs/remotes/${remote}/HEAD is not set in the checkout), so the runtime does not know what to open the pull request against; set x-ofs.deliver.base on the stage, or run: git remote set-head ${remote} --auto`,
  );
}

/** Everything a delivery needs to know before it pushes, or the problem that stops it. */
export async function deliveryTarget(input: {
  record: WorkspacePreparedPayload | undefined;
  taskDir: string;
  spec: DeliverSpec;
  /** The branch the task's log names (`taskTarget`): it wins over the stage's. */
  own?: string | undefined;
  git: string;
  run: RunTool;
}): Promise<Step<DeliveryTarget>> {
  const { record, taskDir, spec, git, run } = input;
  const tree = worktree(record, taskDir);
  if (stopped(tree)) return tree;
  const known = await knownRemotes((args) =>
    run(git, ["-C", tree.dir, ...args], tree.dir),
  );
  const chosen = chooseRemote(known);
  if (stopped(chosen)) return chosen;
  const { remote } = chosen;
  const host = await remoteHost(remote, known, tree.repository);
  if (stopped(host)) return host;
  const named = input.own ?? spec.base;
  const branch = await targetBranch(git, tree.dir, remote, named, run);
  if (stopped(branch)) return branch;
  const target: DeliveryTarget = { ...tree, remote, base: branch.base };
  if (host.host !== undefined) target.host = host.host;
  if (host.repo !== undefined) target.repo = host.repo;
  return target;
}
