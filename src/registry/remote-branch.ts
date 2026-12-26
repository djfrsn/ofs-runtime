/**
 * The branch a task starts from and lands on, when its log names one (`targetBranch` of
 * `task.created`, docs/delivery.md): whether a repository has it, asked before the task is made,
 * and its newest commit, fetched when the workspace is prepared. The remote is the one a delivery
 * pushes to; a checkout without a remote answers with its own branches.
 */
import { chooseRemoteName, remoteNames } from "../deliver/target.js";
import { telemetry } from "../telemetry/telemetry.js";
import { trackingFetch } from "./factory-source.js";
import type { LockAsk } from "./git-lock-types.js";
import { throughLocks } from "./git-locks.js";
import { git, UNTRANSLATED } from "./git.js";
import { WorkspaceError } from "./manifest.js";

/** Most names a refusal lists. */
const MAX_CLOSE = 5;

/** How often a fetch is made again that another one beside it overtook. */
const TRIES = 4;

/** The remote of the checkout, or undefined when it has none. */
export async function remoteOf(checkout: string): Promise<string | undefined> {
  const names = remoteNames((await git(checkout, ["remote"])).stdout);
  const remote = chooseRemoteName(names);
  if (remote === undefined && names.length > 0)
    throw new WorkspaceError(
      `the checkout at ${checkout} has several remotes (${names.join(", ")}) and none named origin, so the runtime cannot tell which one has the branch`,
    );
  return remote;
}

/** The branches under `prefix` in the checkout's own refs, by their names below it. */
async function known(checkout: string, prefix: string): Promise<string[]> {
  const listed = await git(checkout, [
    "for-each-ref",
    "--format=%(refname)",
    prefix,
  ]);
  return listed.stdout
    .split("\n")
    .filter((ref) => ref.startsWith(prefix))
    .map((ref) => ref.slice(prefix.length));
}

/** The branches there are, and where that was read. */
export interface Branches {
  names: string[];
  where: string;
  /** The remote did not answer: a branch that is not among the names may be there all the same. */
  unasked?: true;
}

export async function branchesOf(checkout: string): Promise<Branches> {
  const remote = await remoteOf(checkout);
  const heads = "refs/heads/";
  if (remote === undefined)
    return {
      names: await known(checkout, heads),
      where: "the checkout, which has no remote",
    };
  const asked = await git(checkout, ["ls-remote", "--heads", remote]);
  if (asked.code === 0)
    return {
      names: asked.stdout
        .split("\n")
        .map((line) => line.split("\t")[1] ?? "")
        .filter((ref) => ref.startsWith(heads))
        .map((ref) => ref.slice(heads.length)),
      where: `its remote ${remote}`,
    };
  // Without git's words: they can quote the remote's address, and a credential in it.
  const tracked = await known(checkout, `refs/remotes/${remote}/`);
  return {
    names: tracked.filter((name) => name !== "HEAD"),
    where: `what the checkout last fetched from ${remote}, which did not answer now`,
    unasked: true,
  };
}

/** How many letters have to be added, taken away or changed to make `a` into `b`. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (const [i, letter] of [...a].entries()) {
    const next = [i + 1];
    for (const [j, other] of [...b].entries())
      next.push(
        Math.min(
          (next[j] ?? 0) + 1,
          (row[j + 1] ?? 0) + 1,
          (row[j] ?? 0) + (letter === other ? 0 : 1),
        ),
      );
    row = next;
  }
  return row.at(-1) ?? 0;
}

/** The names that come close to `wanted`, the closest first: a slip, or one that holds the other. */
export function closeNames(wanted: string, names: readonly string[]): string[] {
  const want = wanted.toLowerCase();
  const slips = Math.max(2, Math.floor(want.length / 3));
  return names
    .map((name) => {
      const has = name.toLowerCase();
      const holds =
        Math.min(want.length, has.length) > 2 &&
        (has.includes(want) || want.includes(has));
      return { name, holds, far: distance(want, has) };
    })
    .filter(({ holds, far }) => holds || far <= slips)
    .toSorted((a, b) => a.far - b.far || a.name.localeCompare(b.name))
    .slice(0, MAX_CLOSE)
    .map(({ name }) => name);
}

/**
 * Why no task can start from or land on the first of `wanted` that the checkout of `label` does not
 * have; undefined when each is there. `unasked` when the remote did not answer, so that the branch
 * is only not known.
 */
export async function noSuchBranch(
  checkout: string,
  label: string,
  ...wanted: readonly string[]
): Promise<{ text: string; unasked: boolean } | undefined> {
  const { names, where, unasked = false } = await branchesOf(checkout);
  const branch = wanted.find((name) => !names.includes(name));
  if (branch === undefined) return undefined;
  const close = closeNames(branch, names);
  const hint =
    close.length === 0
      ? "no branch there has a name like it"
      : `close to it: ${close.join(", ")}`;
  const text = `${label} has no branch ${JSON.stringify(branch)} (looked in ${where}); ${hint}`;
  return { text, unasked };
}

/**
 * The newest commit of `branch`: the remote's, fetched now into the remote-tracking branch, else
 * the local branch's in a checkout without a remote. Never an older one in its place: a fetch that
 * fails is an error, and the task goes on from here when it is run again.
 */
export async function branchTip(
  checkout: string,
  branch: string,
  locks?: LockAsk,
): Promise<string> {
  const remote = await remoteOf(checkout);
  if (remote !== undefined) await fetchBranch(checkout, remote, branch, locks);
  const ref =
    remote === undefined
      ? `refs/heads/${branch}`
      : `refs/remotes/${remote}/${branch}`;
  const args = ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`];
  const tip = await git(checkout, args);
  if (tip.code === 0) return tip.stdout.trim();
  throw new WorkspaceError(
    `the checkout at ${checkout} has no branch ${branch}, so the task cannot start from it`,
  );
}

async function fetchBranch(
  checkout: string,
  remote: string,
  branch: string,
  locks: LockAsk | undefined,
): Promise<void> {
  const args = [
    "-c",
    "core.hooksPath=/dev/null",
    ...trackingFetch(remote, branch),
  ];
  const fetch = () => git(checkout, args, 60_000, UNTRANSLATED);
  const place = { dir: checkout, own: false };
  const done = await telemetry.span("git.fetch", {}, async () => {
    let last = await throughLocks(place, locks, fetch);
    // Two tasks that start together move the same ref: the second finds it moved, and asks again.
    for (let n = 1; n < TRIES && /cannot lock ref/.test(last.stderr); n += 1)
      last = await throughLocks(place, locks, fetch);
    return last;
  });
  if (done.code === 0) return;
  const why = /couldn't find remote ref/i.test(done.stderr)
    ? `${remote} has no such branch any more`
    : `the fetch from ${remote} ${done.code === 124 ? "timed out" : `failed (git exit ${done.code})`}`;
  throw new WorkspaceError(
    `the task starts from the branch ${branch}, and its newest commit could not be fetched into ${checkout}: ${why}`,
  );
}
