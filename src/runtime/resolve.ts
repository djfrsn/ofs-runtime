/**
 * `ofs resolve <task>`: a person marks a failed or cancelled task as finished **by hand**
 * (decision 335). It appends one `task.resolved` event and does nothing else: nothing is
 * merged, pushed, deleted or run, and the task's status, failure and position stay as the end
 * left them.
 *
 * It acts for the human, like `cancelTask` and `retryTask`: a person goes through `assertHuman`, and
 * a delegate given the command through `delegate-commands.ts`. `src/runtime/api.ts` does not import
 * it, so the MCP server cannot reach it.
 *
 * `--commit` is looked for where the **task's log** says the task worked: the worktree of each
 * repository of its `workspace.prepared`, and, when that folder is gone (`ofs clean`), the
 * checkout this machine maps for that repository — the same object database either way, so a
 * commit a person merged into the default branch resolves there. The full id is what is stored.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { PreparedRepo } from "../exec/events.js";
import { taskWorkspacePath } from "../exec/home.js";
import { InterventionError, type Who } from "../exec/interventions.js";
import {
  answerNearMatch as writeAnswer,
  assertResolvable,
  type NearMatchAnswer,
  resolveTask as writeResolution,
  type Resolution,
} from "../exec/resolve-task.js";
import type { Store } from "../exec/store.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import type { RepoRef } from "../model/types.js";
import { git } from "../registry/git.js";
import { checkoutFor, parseCheckoutKey } from "../registry/remote.js";
import { assertHuman, whoOf, type HumanActor } from "./human.js";
import { locateTask, taskSummary, type TaskSummary } from "./records.js";
import type { Runtime } from "./runtime.js";

/** A full or abbreviated commit id, and nothing else: never a branch name or a revision. */
const COMMIT_ID = /^[0-9a-fA-F]{4,40}$/;

/** What is said of the work when a task is resolved. */
export interface ResolvedWork {
  /** Why it counts as done. Required and not empty. */
  note: string;
  /** A full or abbreviated commit id of the work. */
  commit?: string;
}

/** One place a commit is looked for: a repository of the task's log, and a folder of it. */
interface Place {
  /** The repository as the task's log names it. */
  repository: string;
  dir: string;
}

/** The repositories of the task's log, each with the folder to ask git in. */
function placesOf(
  runtime: Runtime,
  store: Store,
  taskId: string,
): readonly Place[] {
  const taskDir = taskWorkspacePath(store.paths, taskId);
  const logged =
    workspaceRecord(store.eventsOf(taskId, ["workspace.prepared"]))?.repos ??
    [];
  const checkouts = runtime.config().checkouts ?? {};
  return logged.flatMap((repo) => {
    const dir = [join(taskDir, repo.dir), mappedCheckout(checkouts, repo)].find(
      (candidate) => candidate !== undefined && existsSync(candidate),
    );
    return dir === undefined ? [] : [{ repository: repo.repository, dir }];
  });
}

/** The checkout this machine maps for a repository the log names, when it maps one. */
export function mappedCheckout(
  checkouts: Record<string, string>,
  repo: PreparedRepo,
): string | undefined {
  const key = parseCheckoutKey(repo.repository);
  if (key === undefined) return undefined;
  const ref: RepoRef = { owner: key.owner, name: key.name };
  if (key.forge !== undefined) ref.codeForge = key.forge;
  return checkoutFor(checkouts, ref);
}

/** The commit found, with the repository it was found in. */
interface FoundCommit {
  commit: string;
  repo: string;
}

/**
 * The full id of `commit` in the first repository of the task that holds it, or undefined when
 * none does. Reads only: `git rev-parse` writes nothing.
 */
async function findCommit(
  places: readonly Place[],
  commit: string,
): Promise<FoundCommit | undefined> {
  for (const place of places) {
    const found = await git(place.dir, [
      "rev-parse",
      "--verify",
      "--quiet",
      `${commit}^{commit}`,
    ]);
    const full = found.stdout.trim();
    if (found.code === 0 && COMMIT_ID.test(full))
      return { commit: full, repo: place.repository };
  }
  return undefined;
}

/**
 * The commit a command named, resolved to its full id, or a usage error that says why not.
 * `instead` says what to run for a task that has no repository to look in.
 */
export async function commitOf(
  runtime: Runtime,
  store: Store,
  taskId: string,
  commit: string,
  instead: string,
): Promise<FoundCommit> {
  if (!COMMIT_ID.test(commit))
    throw new InterventionError(
      `--commit ${JSON.stringify(commit)} is not a commit id (a full or abbreviated one, 4 to 40 hexadecimal characters)`,
    );
  const places = placesOf(runtime, store, taskId);
  if (places.length === 0)
    throw new InterventionError(
      `task ${taskId} has no repository to look for a commit in: its log records none, or their folders are gone. ${instead}`,
    );
  const found = await findCommit(places, commit);
  if (found === undefined)
    throw new InterventionError(
      `commit ${commit} is in none of the repositories of task ${taskId}: ${places.map((p) => `${p.repository} (${p.dir})`).join(", ")}`,
    );
  return found;
}

/**
 * Records that a person finished a failed or cancelled task by hand. Returns the task as it now
 * reads: the status is unchanged and `resolved` carries what was recorded.
 */
export async function resolveTask(
  runtime: Runtime,
  named: string,
  options: HumanActor & ResolvedWork,
): Promise<TaskSummary> {
  assertHuman(runtime, "resolve a task");
  const found = locateTask(runtime, named);
  return resolveLocated(runtime, found, options, whoOf(runtime, options));
}

/** The same for a task that was looked up, once it is settled who resolves it. */
export async function resolveLocated(
  runtime: Runtime,
  { entry, store, task }: ReturnType<typeof locateTask>,
  options: ResolvedWork,
  who: Who,
): Promise<TaskSummary> {
  const taskId = task.id;
  // The status and the note before any git: a person is told what the task is, not that a
  // commit of a task they may not resolve could not be found.
  assertResolvable(taskId, task.status, options.note);
  const resolution: Resolution = { note: options.note };
  if (options.commit !== undefined) {
    const found = await commitOf(
      runtime,
      store,
      taskId,
      options.commit,
      "Resolve it with --note alone",
    );
    resolution.commit = found.commit;
    resolution.repo = found.repo;
  }
  writeResolution(store, taskId, resolution, who);
  return taskSummary(entry, store.getTask(taskId) ?? task, store);
}

/**
 * Answers the near match that waits on a failed or cancelled task (docs/cli.md, "A near match"):
 * yes resolves the task with that commit, no keeps it from being offered again.
 */
export function answerNearMatch(
  runtime: Runtime,
  named: string,
  options: HumanActor & NearMatchAnswer,
): TaskSummary {
  assertHuman(runtime, "resolve a task");
  const found = locateTask(runtime, named);
  return answerLocated(found, options, whoOf(runtime, options));
}

/** The same for a task that was looked up, once it is settled who answers. */
export function answerLocated(
  { entry, store, task }: ReturnType<typeof locateTask>,
  answer: NearMatchAnswer,
  who: Who,
): TaskSummary {
  writeAnswer(store, task.id, answer, who);
  return taskSummary(entry, store.getTask(task.id) ?? task, store);
}
