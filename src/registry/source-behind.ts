/**
 * Whether the files a registered factory is read from are old: the branch they are read from lacks
 * commits of its own remote branch that change the factory (docs/config.md, "When the checkout is
 * behind"). It compares with the remote branch as it was last fetched, so it asks no remote, and it
 * writes nothing.
 */
import { readFileSync, statSync } from "node:fs";
import type { RegisteredFactory } from "./config.js";
import { git } from "./git.js";
import {
  factoryFolders,
  factoryYamlAt,
  locateFactory,
  NO_REPLACE,
} from "./source-snapshot.js";

/** How far a factory's files are behind. */
export interface SourceBehind {
  /** The remote branch as git shortens its name (`origin/main`). */
  upstream: string;
  /** How many of its commits that change the factory are missing. */
  commits: number;
  /** How many are missing in all. */
  missing: number;
  /** When the oldest of `commits` was made (ISO). */
  since: string;
  /** When the remote branch was fetched last (ISO); absent when git does not know. */
  fetchedAt?: string;
}

/** Only what the repository holds: a partial clone fetches nothing for these reads. */
const OFFLINE = {
  ...NO_REPLACE,
  GIT_NO_LAZY_FETCH: "1",
  GIT_OPTIONAL_LOCKS: "0",
};

/** The lines a git read printed; undefined when it failed. */
async function read(
  repo: string,
  args: readonly string[],
): Promise<string[] | undefined> {
  const run = await git(repo, args, 60_000, OFFLINE).catch(() => undefined);
  if (run?.code !== 0) return undefined;
  return run.stdout.split("\n").filter((line) => line !== "");
}

/** The branch the files are read from, as a full ref; undefined on a detached HEAD. */
async function branchOf(
  repo: string,
  entry: Pick<RegisteredFactory, "source">,
): Promise<string | undefined> {
  // A remote-tracking source (`origin/main`) is no branch of this name: a task fetches it first.
  if (entry.source !== undefined) return `refs/heads/${entry.source.branch}`;
  return (await read(repo, ["symbolic-ref", "--quiet", "HEAD"]))?.[0];
}

/** A branch's own branch on a remote. */
interface Upstream {
  /** Its remote-tracking ref here. */
  ref: string;
  short: string;
  /** Its ref on the remote. */
  there: string;
}

async function upstreamOf(
  repo: string,
  branch: string,
): Promise<Upstream | undefined> {
  const format = "%(upstream)%09%(upstream:short)%09%(upstream:remoteref)";
  const line = (
    await read(repo, ["for-each-ref", `--format=${format}`, branch])
  )?.[0];
  const [ref = "", short = "", there = ""] = line?.split("\t") ?? [];
  // A branch may follow another one of this repository, which nothing fetches.
  return ref.startsWith("refs/remotes/") ? { ref, short, there } : undefined;
}

/** When a fetch last brought this commit of the branch, by the file git writes at each fetch. */
function fetchTime(
  file: string,
  { there }: Upstream,
  commit: string,
): number | undefined {
  const branch = `branch '${there.replace(/^refs\/heads\//, "")}' of `;
  try {
    const held = readFileSync(file, "utf8").split("\n");
    return held.some((l) => l.startsWith(commit) && l.includes(branch))
      ? statSync(file).mtimeMs
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * When the remote branch was last fetched: the last fetch that found it as it is, or the last time
 * it moved here, whichever is later; a push moves it too. A fetch that finds nothing new leaves no
 * trace when it writes no `FETCH_HEAD` or is made in another worktree, which has a `FETCH_HEAD` of
 * its own, so the true time may be later.
 */
async function fetchedAt(
  repo: string,
  upstream: Upstream,
): Promise<string | undefined> {
  const [commit = "", file = ""] =
    (await read(repo, [
      "rev-parse",
      upstream.ref,
      "--path-format=absolute",
      "--git-path",
      "FETCH_HEAD",
    ])) ?? [];
  const moved = (
    await read(repo, [
      "log",
      "--walk-reflogs",
      "--max-count=1",
      "--format=%gd",
      "--date=unix",
      upstream.ref,
    ])
  )?.[0];
  const seconds = /@\{(\d+)\}$/.exec(moved ?? "")?.[1];
  const times = [
    fetchTime(file, upstream, commit),
    seconds === undefined ? undefined : Number(seconds) * 1000,
  ].filter((time) => time !== undefined);
  return times.length === 0
    ? undefined
    : new Date(Math.max(...times)).toISOString();
}

/**
 * How far the factory's files are behind; undefined when they are not, when only commits are missing
 * that change nothing of the factory, and when there is nothing to compare: no git repository, no
 * branch checked out, a branch without a remote one, or a read that git refused.
 */
export async function sourceBehind(
  entry: Pick<RegisteredFactory, "path" | "source">,
): Promise<SourceBehind | undefined> {
  const at = await locateFactory(entry.path);
  if (at === undefined) return undefined;
  const { repo, prefix } = at;
  const branch = await branchOf(repo, entry);
  const upstream =
    branch === undefined ? undefined : await upstreamOf(repo, branch);
  if (branch === undefined || upstream === undefined) return undefined;
  const range = `${branch}..${upstream.ref}`;
  const missing = Number(
    (await read(repo, ["rev-list", "--count", range]))?.[0] ?? 0,
  );
  if (missing === 0) return undefined;
  const text = await factoryYamlAt({ repo, prefix, offline: true }, branch)
    // A file the clone does not hold: the factory's own folder is known all the same.
    .catch(() => undefined);
  const paths = factoryFolders(text ?? "", prefix).map(
    (folder) => `:(top,literal)${folder}`,
  );
  const made = await read(repo, [
    "log",
    "--no-show-signature",
    "--format=%ct",
    range,
    "--",
    ...paths,
  ]);
  if (made === undefined || made.length === 0) return undefined;
  const behind: SourceBehind = {
    upstream: upstream.short,
    commits: made.length,
    missing,
    since: new Date(Math.min(...made.map(Number)) * 1000).toISOString(),
  };
  const fetched = await fetchedAt(repo, upstream);
  if (fetched !== undefined) behind.fetchedAt = fetched;
  return behind;
}

/** `2026-12-21 03:04 UTC`. */
const minute = (iso: string) => `${iso.slice(0, 16).replace("T", " ")} UTC`;

/** The same in one sentence without its full stop, for a line of a command and for the page. */
export function behindText(behind: SourceBehind): string {
  const { upstream, commits, missing, since, fetchedAt: fetched } = behind;
  const all = missing === commits ? "" : `, ${missing} with those that do not`;
  const known =
    fetched === undefined
      ? "as last fetched, at a time git does not know"
      : `as last fetched ${minute(fetched)}`;
  return `the factory's files are old: behind ${upstream} since ${minute(since)} by ${commits} commit${commits === 1 ? " that changes" : "s that change"} the factory${all} (${upstream} ${known}); new tasks run on the older files`;
}
