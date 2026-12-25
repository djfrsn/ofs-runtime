/**
 * `OFS_TASK_BASE`: the commit the repository a command runs in was prepared at.
 *
 * A check, a gate's `x-ofs.openIf` and a command stage are given it so that a condition over
 * "what this task changed" is computed against the base the runtime recorded, and never against a
 * ref of the agent's worktree, which the agent can move (docs/execution.md). The value comes from
 * the task's log: `prepareWorkspace` takes the base of a prepared workspace from its
 * `workspace.prepared` event and refuses a workspace that reports another one
 * (`workspace-record.ts`, decision 235).
 *
 * The runtime sets it after the cleaned environment is built, so neither the machine's own
 * environment nor a `commands.env.pass` entry nor an `x-ofs.run.env` of the stage can set it,
 * whatever case either spells the name in; it is absent when the task's log holds no base for the
 * repository the command runs in (a plain-folder workspace, or a folder outside every worktree of
 * the task).
 */
import { isAbsolute, join, relative } from "node:path";
import type { PreparedWorkspace } from "./workspace.js";

/** The name the runtime sets for a command of a factory. */
export const TASK_BASE_ENV = "OFS_TASK_BASE";

const SHA = /^[0-9a-f]{40,64}$/;

/**
 * One fixed `git` command in `cwd`: whether it exited 0, and its output's last line. It runs
 * without the caller's `GIT_DIR`-style variables (`src/registry/git.ts`), so a shell that sets
 * `GIT_DIR` or `GIT_WORK_TREE` cannot point it at another repository. The helper is loaded when a
 * command runs: a read command loads this module (through the review's diff) and runs no command
 * (the startup check, test/cli/startup.test.ts).
 */
async function gitLine(
  cwd: string,
  args: string[],
  env?: Readonly<Record<string, string>>,
): Promise<{ ok: boolean; line: string }> {
  const { git } = await import("../registry/git.js");
  const result = await git(cwd, args, 15_000, env);
  const line = result.stdout.trim().split("\n").at(-1) ?? "";
  return { ok: result.code === 0, line: line.trim() };
}

/**
 * The commit the task's **own** change is measured from, once the runtime synced the branch with
 * a target (`x-ofs.deliver.sync`, docs/delivery.md, decision 409): the merge base of that
 * target and the task's head, as the forge measures a pull request — so the target's commits that
 * a merge brought in are not the task's change. Once the head holds the target, that is the
 * target itself; before (a conflict not merged yet) it is the newest commit the two share — the
 * earlier target the branch holds after a later conflict, also when the recorded base is a parent
 * task's tip that was squash-merged into the target and so is no ancestor of it.
 *
 * It never moves back: a merge base the recorded base already holds (the first conflict of a
 * task, a parent's history before the task merged the target, a target older than the base) is
 * the recorded base. No merge base at all, and a task that never synced, give the recorded base.
 * Both inputs come from the task's log; the head is the worktree's unless a commit is named.
 * `env` is set for git on top of its usual environment.
 */
export async function ownChangeBase(
  cwd: string,
  recorded: string,
  synced: string | undefined,
  head = "HEAD",
  env?: Readonly<Record<string, string>>,
): Promise<string> {
  if (synced === undefined || synced === recorded) return recorded;
  const parted = await gitLine(cwd, ["merge-base", synced, head], env);
  if (!parted.ok || !SHA.test(parted.line) || parted.line === recorded)
    return recorded;
  const older = await gitLine(
    cwd,
    ["merge-base", "--is-ancestor", parted.line, recorded],
    env,
  );
  return older.ok ? recorded : parted.line;
}

/**
 * `OFS_TASK_BASE` of a command running in `dir`: the recorded base, moved to the merge base with
 * the synced target (`ownChangeBase`) in a workspace that is one git worktree, the only kind that
 * delivers and so the only kind that syncs.
 */
export async function commandTaskBase(
  workspace: PreparedWorkspace,
  dir: string,
  synced: string | undefined,
): Promise<string | undefined> {
  const recorded = taskBaseCommit(workspace, dir);
  if (recorded === undefined || !workspace.git) return recorded;
  return ownChangeBase(workspace.cwd, recorded, synced);
}

/** Whether `dir` is `parent` itself or a folder inside it. Both are absolute paths. */
function within(parent: string, dir: string): boolean {
  const step = relative(parent, dir);
  return step === "" || (!step.startsWith("..") && !isAbsolute(step));
}

/**
 * The base commit of the repository the command running in `dir` works in, or undefined when the
 * task's log holds none for it. `dir` is the command's own working directory: the task's
 * workspace, or the folder a command stage's `cwd` names under it.
 */
export function taskBaseCommit(
  workspace: PreparedWorkspace,
  dir: string,
): string | undefined {
  // One git worktree: the workspace is that worktree, and its base is the one the log holds.
  if (workspace.git)
    return within(workspace.cwd, dir)
      ? (workspace.baseCommit ?? undefined)
      : undefined;
  // Several worktrees, each a folder of the workspace: the one this command runs in.
  for (const repo of workspace.repos ?? [])
    if (within(join(workspace.cwd, repo.dir), dir)) return repo.baseCommit;
  return undefined;
}

/**
 * Puts the base on a command's environment **after** the cleaned environment was built, or takes
 * the name away when the task's log holds none. The value is the runtime's alone: a machine that
 * passes `OFS_TASK_BASE` through `commands.env.pass`, and a stage that names it in
 * `x-ofs.run.env`, reach no command under it.
 *
 * Every spelling of the name goes, whatever its case, before the one the runtime sets: Windows
 * resolves a variable without regard to case, so an `ofs_task_base` left beside `OFS_TASK_BASE`
 * would be a second answer to `%OFS_TASK_BASE%` there — and which of the two a command would read
 * is not something this runtime decides. On a case-sensitive machine nothing of the sort can
 * happen, and taking the name away in both cases keeps one rule for every platform.
 */
export function withTaskBase(
  env: NodeJS.ProcessEnv,
  base: string | undefined,
): NodeJS.ProcessEnv {
  for (const name of Object.keys(env))
    if (name.toUpperCase() === TASK_BASE_ENV) delete env[name];
  if (base !== undefined) env[TASK_BASE_ENV] = base;
  return env;
}
