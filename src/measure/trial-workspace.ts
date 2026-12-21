import { execFile } from "node:child_process";
import { existsSync, mkdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { describeError } from "../harness/errors.js";
import type {
  PreparedWorkspace,
  WorkspaceProvider,
} from "../exec/workspace.js";
import type { StartingRef } from "./suite.js";

/**
 * A clean workspace for one benchmark trial, made from `startingRepoRefs`: a detached git worktree
 * at the pinned commit, created from the local checkout mapped for the repository. One ref: the
 * worktree is the workspace. Several: one worktree per repository in a folder named after it. No
 * refs: an empty directory.
 */

const run = promisify(execFile);

/** A setup problem of one trial (unmapped repository, missing commit, ...): the trial does not run. */
export class TrialSetupError extends Error {}

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run("git", args, {
    cwd,
    maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  return stdout;
}

async function gitOk(cwd: string, args: string[]): Promise<boolean> {
  try {
    await git(cwd, args);
    return true;
  } catch {
    return false;
  }
}

export interface TrialRepo {
  ref: StartingRef;
  /** The local checkout the worktree was made from. */
  checkout: string;
  /** The worktree. */
  dir: string;
}

export interface FinalRepoState {
  repo: string;
  startCommit: string;
  /** HEAD after the run, or null when it could not be read. */
  finalCommit: string | null;
  /** True when HEAD moved or the working tree differs from the starting commit. */
  changed: boolean;
}

export class TrialWorkspace implements WorkspaceProvider {
  readonly cwd: string;
  readonly repos: TrialRepo[];

  private constructor(cwd: string, repos: TrialRepo[]) {
    this.cwd = cwd;
    this.repos = repos;
  }

  /** Checks the checkout map and the commits, then creates the worktrees in `dir` (which must not exist). */
  static async create(
    dir: string,
    refs: readonly StartingRef[],
    checkouts: Readonly<Record<string, string>>,
  ): Promise<TrialWorkspace> {
    const plans: Array<{ ref: StartingRef; checkout: string }> = [];
    for (const ref of refs) {
      const checkout = checkouts[ref.key];
      if (checkout === undefined)
        throw new TrialSetupError(
          `repository ${ref.key} is not mapped to a local checkout`,
        );
      if (!existsSync(checkout) || !statSync(checkout).isDirectory()) {
        throw new TrialSetupError(
          `the checkout of ${ref.key} is not a directory`,
        );
      }
      if (!(await gitOk(checkout, ["rev-parse", "--git-dir"])))
        throw new TrialSetupError(
          `the checkout of ${ref.key} is not a git repository`,
        );
      if (
        !(await gitOk(checkout, ["cat-file", "-e", `${ref.commit}^{commit}`]))
      ) {
        throw new TrialSetupError(
          `commit ${ref.commit} of ${ref.key} is not in its local checkout (fetch it first)`,
        );
      }
      plans.push({ ref, checkout });
    }
    if (existsSync(dir))
      throw new TrialSetupError("the trial workspace already exists");
    const repos: TrialRepo[] = [];
    const workspace = new TrialWorkspace(dir, repos);
    try {
      if (plans.length === 0) {
        mkdirSync(dir, { recursive: true });
      } else if (plans.length === 1 && plans[0] !== undefined) {
        const plan = plans[0];
        await git(plan.checkout, [
          "worktree",
          "add",
          "--detach",
          "--quiet",
          dir,
          plan.ref.commit,
        ]);
        repos.push({ ...plan, dir });
      } else {
        mkdirSync(dir, { recursive: true });
        const names = new Set<string>();
        for (const plan of plans) {
          let name = plan.ref.name;
          if (names.has(name))
            name = `${plan.ref.owner.replace(/\//g, "-")}-${plan.ref.name}`;
          names.add(name);
          const target = join(dir, name);
          await git(plan.checkout, [
            "worktree",
            "add",
            "--detach",
            "--quiet",
            target,
            plan.ref.commit,
          ]);
          repos.push({ ...plan, dir: target });
        }
      }
    } catch (error) {
      await workspace.remove();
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

  /** The change against the starting commits, new files included (for the judge). */
  async diff(maxChars = 40_000): Promise<string> {
    const parts: string[] = [];
    for (const r of this.repos) {
      try {
        await git(r.dir, ["add", "--all", "--intent-to-add"]);
        const diff = await git(r.dir, [
          "-c",
          "core.quotepath=off",
          "diff",
          "--no-color",
          "--no-ext-diff",
          r.ref.commit,
        ]);
        parts.push(
          `# ${r.ref.key}\n${diff.trim() === "" ? "(no changes)" : diff}`,
        );
      } catch (error) {
        parts.push(
          `# ${r.ref.key}\n(diff unavailable: ${describeError(error).split("\n")[0] ?? ""})`,
        );
      }
    }
    const text = parts.join("\n");
    return text.length > maxChars
      ? `${text.slice(0, maxChars)}\n[... diff cut at ${maxChars} characters ...]`
      : text;
  }

  /** Removes the worktrees from their checkouts and deletes the directory. */
  async remove(): Promise<void> {
    for (const r of this.repos) {
      await gitOk(r.checkout, ["worktree", "remove", "--force", r.dir]);
    }
    rmSync(this.cwd, { recursive: true, force: true });
    for (const checkout of new Set(this.repos.map((r) => r.checkout)))
      await gitOk(checkout, ["worktree", "prune"]);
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
