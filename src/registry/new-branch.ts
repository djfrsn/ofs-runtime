/**
 * Making a branch on the remote for a task (docs/delivery.md, "A branch chosen by a model"): a name
 * that was not there, at a commit the checkout has. The push is made so that the remote refuses it
 * when the branch exists: nothing here moves, overwrites or deletes one.
 */
import { readRef } from "./git-files.js";
import { git, UNTRANSLATED } from "./git.js";
import { remoteOf } from "./remote-branch.js";

/** The longest name a new branch gets. */
export const NEW_BRANCH_MAX = 100;

/** The branch a task without a named one starts from (`start-point.ts`), by name; undefined when none has it. */
export async function defaultBranch(
  checkout: string,
): Promise<string | undefined> {
  const remote = "refs/remotes/origin/";
  for (const [ref, prefix] of [
    [`${remote}HEAD`, remote],
    ["HEAD", "refs/heads/"],
  ] as const) {
    const known = readRef(checkout, ref);
    const target =
      known === undefined
        ? (await git(checkout, ["symbolic-ref", "--quiet", ref])).stdout.trim()
        : known.target;
    if (target?.startsWith(prefix) === true) return target.slice(prefix.length);
  }
  return undefined;
}

/** The default branch of all these checkouts; undefined when they do not have one and the same. */
export async function oneDefaultBranch(
  checkouts: readonly string[],
): Promise<string | undefined> {
  const names = new Set(await Promise.all(checkouts.map(defaultBranch)));
  return names.size === 1 ? [...names][0] : undefined;
}

/** Why `name` cannot be the name of a new branch; undefined when it can. */
export async function branchNameProblem(
  checkout: string,
  name: string,
): Promise<string | undefined> {
  if (name.length > NEW_BRANCH_MAX)
    return `the name is longer than ${NEW_BRANCH_MAX} characters`;
  // Accepted in a ref and not as a branch: an option, what HEAD is, and the word that asks for a choice.
  const taken = name.startsWith("-") || name === "HEAD" || name === "auto";
  const ref = ["check-ref-format", `refs/heads/${name}`];
  return taken || (await git(checkout, ref)).code !== 0
    ? "git does not accept the name"
    : undefined;
}

/**
 * The name among `names` that keeps `name` from being made: the same one, also in other letters
 * (some file systems hold both as one), or one that is a folder of the other.
 */
export function inTheWayOf(
  name: string,
  names: readonly string[],
): string | undefined {
  const want = name.toLowerCase();
  return names.find((there) => {
    const has = there.toLowerCase();
    return (
      has === want || has.startsWith(`${want}/`) || want.startsWith(`${has}/`)
    );
  });
}

/** The commit the branch is at on the remote now; undefined when it is not there or nobody answers. */
async function commitThere(
  checkout: string,
  remote: string,
  branch: string,
): Promise<string | undefined> {
  const ref = `refs/heads/${branch}`;
  const asked = await git(checkout, ["ls-remote", "--heads", remote, ref]);
  return asked.stdout
    .split("\n")
    .map((line) => line.split("\t"))
    .find(([, name]) => name === ref)?.[0];
}

/**
 * Puts `branch` on the remote at `commit`; why it could not, in words that hold nothing of git's,
 * which can quote the remote's address. A branch that is there at that very commit is the one an
 * earlier push made whose answer was lost: that is no failure.
 */
export async function makeBranch(
  checkout: string,
  branch: string,
  commit: string,
): Promise<string | undefined> {
  const remote = await remoteOf(checkout);
  if (remote === undefined) return "the checkout has no remote to make it on";
  const ref = `refs/heads/${branch}`;
  const pushed = await git(
    checkout,
    [
      "-c",
      "core.hooksPath=/dev/null",
      "push",
      "--quiet",
      "--no-verify",
      "--no-follow-tags",
      // The remote's branch must be the one named here, which is none.
      `--force-with-lease=${ref}:`,
      remote,
      `${commit}:${ref}`,
    ],
    60_000,
    UNTRANSLATED,
  );
  if (pushed.code === 0) return undefined;
  const there = await commitThere(checkout, remote, branch);
  if (there === commit) return undefined;
  if (there !== undefined) return `${remote} has a branch of that name already`;
  return `the push to ${remote} ${pushed.code === 124 ? "timed out" : `failed (git exit ${pushed.code})`}`;
}
