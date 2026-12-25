import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { describeError } from "../harness/errors.js";
import type {
  PreparedWorkspace,
  WorkspaceProvider,
} from "../exec/workspace.js";
import type { StartingRef } from "./suite.js";
import { git, gitOk } from "./trial-git.js";

/**
 * One copy of what a benchmark trial starts from, made from `startingRepoRefs`: a folder with a
 * repository of its own for each of them, named after it, as a real task's workspace folder has.
 * A trial has two: the one its agent works in, and the one its change is graded in.
 *
 * Each repository holds the history up to the pinned commit and nothing else: no branch, tag, note
 * or remote, and no object store shared with the checkout it was made from. One ref: the work is
 * done in that repository. Several: in the folder that holds them. No refs: in the empty folder.
 */

/** A setup problem of one trial (unmapped repository, missing commit, ...): the trial does not run. */
export class TrialSetupError extends Error {}

interface TrialRepo {
  ref: StartingRef;
  /** The local checkout the copy was made from. */
  checkout: string;
  /** The copy. */
  dir: string;
}

/** One folder of a copy whose change is measured (`trial-change.ts`). */
export interface TrialPart {
  /** The folder's name: also the name of its patch. */
  name: string;
  /** `owner/name`, for a reader. */
  key: string;
  dir: string;
  /** What it started from; absent for a folder that started empty and is no repository. */
  start?: { checkout: string; commit: string };
}

export interface FinalRepoState {
  repo: string;
  startCommit: string;
  /** HEAD after the run, or null when it could not be read. */
  finalCommit: string | null;
  /** True when HEAD moved or the working tree differs from the starting commit. */
  changed: boolean;
}

/** The folder of each repository in a copy, or of the one empty folder: also the names of the patches. */
export function partNames(
  refs: readonly StartingRef[],
): Pick<TrialPart, "name" | "key">[] {
  if (refs.length === 0) return [{ name: "workspace", key: "workspace" }];
  const names = new Set<string>();
  return refs.map((ref) => {
    const name = names.has(ref.name)
      ? `${ref.owner.replace(/\//g, "-")}-${ref.name}`
      : ref.name;
    names.add(name);
    return { name, key: ref.key };
  });
}

/** The checkout of `ref` on this machine, checked to be a repository that holds the commit. */
async function checkoutOf(
  ref: StartingRef,
  checkouts: Readonly<Record<string, string>>,
): Promise<string> {
  const checkout = checkouts[ref.key];
  if (checkout === undefined)
    throw new TrialSetupError(
      `repository ${ref.key} is not mapped to a local checkout`,
    );
  if (!existsSync(checkout) || !statSync(checkout).isDirectory())
    throw new TrialSetupError(`the checkout of ${ref.key} is not a directory`);
  if (!(await gitOk(checkout, ["rev-parse", "--git-dir"])))
    throw new TrialSetupError(
      `the checkout of ${ref.key} is not a git repository`,
    );
  if (!(await gitOk(checkout, ["cat-file", "-e", `${ref.commit}^{commit}`])))
    throw new TrialSetupError(
      `commit ${ref.commit} of ${ref.key} is not in its local checkout (fetch it first)`,
    );
  return checkout;
}

/** A new repository in `dir` with what `commit` can reach, checked out there and on no branch. */
async function copyRepository(
  checkout: string,
  commit: string,
  dir: string,
): Promise<void> {
  // An empty template: a machine's own may bring hooks.
  await git(dirname(dir), [
    "init",
    "--quiet",
    "--template=",
    "--object-format=sha1",
    dir,
  ]);
  // A fetch copies the objects the commit reaches, where a local clone would link or share the
  // whole store. It leaves no `FETCH_HEAD`, which would name the checkout.
  await git(dir, [
    "fetch",
    "--quiet",
    "--no-tags",
    "--no-write-fetch-head",
    "--update-shallow",
    "--upload-pack=git -c uploadpack.allowAnySHA1InWant=true upload-pack",
    checkout,
    commit,
  ]);
  await git(dir, ["checkout", "--quiet", "--detach", commit]);
}

export class TrialWorkspace implements WorkspaceProvider {
  /** The folder of the copy: where the factory's setup steps run, as in a task's workspace folder. */
  readonly dir: string;
  /** Where the agent and the checks work. */
  readonly cwd: string;
  readonly repos: TrialRepo[];

  private constructor(dir: string, repos: TrialRepo[]) {
    this.dir = dir;
    this.repos = repos;
    const [only] = repos;
    this.cwd = repos.length === 1 && only !== undefined ? only.dir : dir;
  }

  /** Checks the checkout map and the commits, then makes the copy in `dir` (which must not exist). */
  static async create(
    dir: string,
    refs: readonly StartingRef[],
    checkouts: Readonly<Record<string, string>>,
  ): Promise<TrialWorkspace> {
    const names = partNames(refs);
    const repos: TrialRepo[] = [];
    for (const [i, ref] of refs.entries()) {
      const checkout = await checkoutOf(ref, checkouts);
      repos.push({ ref, checkout, dir: join(dir, names[i]?.name ?? ref.name) });
    }
    if (existsSync(dir))
      throw new TrialSetupError("the trial workspace already exists");
    const workspace = new TrialWorkspace(dir, repos);
    try {
      mkdirSync(dir, { recursive: true });
      for (const repo of repos)
        await copyRepository(repo.checkout, repo.ref.commit, repo.dir);
    } catch (error) {
      workspace.remove();
      throw new TrialSetupError(
        `could not create the trial workspace: ${describeError(error).split("\n")[0] ?? ""}`,
      );
    }
    return workspace;
  }

  /** The workspace provider of the trial's task: always the same directory. */
  async prepare(): Promise<PreparedWorkspace> {
    const single = this.repos.length === 1 ? this.repos[0] : undefined;
    return {
      cwd: this.cwd,
      git: single !== undefined,
      baseCommit: single?.ref.commit ?? null,
    };
  }

  async finalState(): Promise<FinalRepoState[]> {
    const out: FinalRepoState[] = [];
    for (const repo of this.repos) out.push(await finalRepoState(repo));
    return out;
  }

  /** The folders whose change the trial is measured by: each repository, or the one empty folder. */
  parts(): TrialPart[] {
    if (this.repos.length === 0)
      return [{ name: "workspace", key: "workspace", dir: this.cwd }];
    return this.repos.map(({ ref, checkout, dir }) => ({
      name: basename(dir),
      key: ref.key,
      dir,
      start: { checkout, commit: ref.commit },
    }));
  }

  /** Deletes the copy. */
  remove(): void {
    rmSync(this.dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

/** Read HEAD and changes at the same point. Line mode quotes newlines in paths,
 * so even a rename cannot add a misleading branch header. */
async function finalRepoState({
  dir,
  ref,
}: TrialRepo): Promise<FinalRepoState> {
  const state: FinalRepoState = {
    repo: ref.key,
    startCommit: ref.commit,
    finalCommit: null,
    changed: false,
  };
  try {
    const status = await git(dir, [
      "status",
      "--porcelain=v2",
      "--branch",
      "--no-ahead-behind",
    ]);
    const lines = status.split("\n");
    const head = lines
      .find((line) => line.startsWith("# branch.oid "))
      ?.slice("# branch.oid ".length);
    if (head && head !== "(initial)") {
      state.finalCommit = head;
      state.changed =
        head !== ref.commit ||
        lines.some((line) => line !== "" && !line.startsWith("# "));
      return state;
    }
  } catch {
    // Older Git or a failed status. Preserve the separate reads below.
  }
  try {
    state.finalCommit = (await git(dir, ["rev-parse", "HEAD"])).trim();
    const status = (await git(dir, ["status", "--porcelain"])).trim();
    state.changed = state.finalCommit !== ref.commit || status !== "";
  } catch {
    // A readable HEAD is still reported if only status failed.
  }
  return state;
}
