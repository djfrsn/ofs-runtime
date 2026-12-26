/**
 * The base commits of a task's workspace, kept in the task's log (decision 235).
 *
 * A git worktree provider keeps its worktrees and their bases in a file in the task folder, one
 * level above the agent's worktree, where the agent can write. What counts as "the change" of a
 * task (the red/green proof's base, the review diff, the risk tier) must not depend on that file.
 * So the runtime logs the workspace once, in a `workspace.prepared` event, when it first prepares
 * it and before the agent's first turn, and every later reader takes the base from that event.
 * On every later run the provider is handed the logged worktrees, and what it reports must agree
 * with them.
 */
import {
  newEvent,
  type OfsEvent,
  type PreparedRepo,
  type WorkspacePreparedPayload,
} from "./events.js";
import { taskWorkspacePath } from "./home.js";
import { rootRunId } from "./ids.js";
import { openScratch, taskScratchPath } from "./scratch.js";
import { lastReopened, workEvents } from "./rounds.js";
import type { Store } from "./store.js";
import { isSmallTurn } from "./title-log.js";
import type {
  PreparedWorkspace,
  WorkspaceProvider,
  WorkspaceRequest,
} from "./workspace.js";

/** The task's workspace and its logged bases disagree, or cannot be told apart from a file. */
class WorkspaceRecordError extends Error {}

/**
 * The first `workspace.prepared` of a task's log, or undefined when it has none. A reader passes the
 * log of the work on the task's branch (`workEvents`): a round on a new branch has one of its own.
 */
export function workspaceRecord(
  events: readonly OfsEvent[],
): WorkspacePreparedPayload | undefined {
  for (const e of events) if (e.type === "workspace.prepared") return e.payload;
  return undefined;
}

const short = (sha: string | null): string =>
  sha === null ? "none" : sha.slice(0, 12);

/**
 * Prepares the task's workspace (`preparedAsLogged`) and its scratch folder, on every run: the
 * folder is left as it is when it is there.
 */
export async function prepareWorkspace(
  store: Store,
  provider: WorkspaceProvider,
  request: WorkspaceRequest,
): Promise<PreparedWorkspace> {
  const prepared = await preparedAsLogged(store, provider, request);
  const worktrees = (prepared.repos ?? []).length > 0;
  const path = taskScratchPath(request.paths, request.taskId, worktrees);
  return { ...prepared, scratch: openScratch(path) };
}

/**
 * Prepares the task's workspace through `provider` and returns it with the base from the log.
 * The first time (no `workspace.prepared`, no `stage.started` and no agent turn in the log), what
 * the provider reports is logged. After that the provider gets the logged worktrees and must
 * agree with them; a disagreement is an error that names the task folder.
 */
async function preparedAsLogged(
  store: Store,
  provider: WorkspaceProvider,
  request: WorkspaceRequest,
): Promise<PreparedWorkspace> {
  const { taskId } = request;
  const taskDir = taskWorkspacePath(request.paths, taskId);
  const events = workEvents(store, taskId);
  const logged = workspaceRecord(events);
  if (logged !== undefined) {
    const prepared = await provider.prepare({
      ...request,
      recorded: logged.repos,
    });
    agree(taskDir, logged, prepared);
    return { ...prepared, baseCommit: logged.baseCommit };
  }
  // A round on a new branch: the worktree the round before left is put on it.
  const again = lastReopened(store, taskId)?.payload.branch !== undefined;
  const prepared = await provider.prepare(
    again ? { ...request, newRound: true } : request,
  );
  const started = events.find((e) => e.type === "stage.started");
  const agentRan = events.some(
    (e) =>
      e.type === "turn.started" ||
      // A turn of the small model works in no workspace, and may come before one.
      (e.type === "turn.completed" && !isSmallTurn(e.payload.kind)),
  );
  let record: WorkspacePreparedPayload;
  if (again) record = asPrepared(prepared);
  else if (started?.type === "stage.started")
    record = fromStageStarted(taskDir, started.payload.baseCommit, prepared);
  else if (agentRan) record = withoutBase(taskDir, prepared);
  else record = asPrepared(prepared);
  store.append(taskId, [newEvent("workspace.prepared", record)], {
    runId: rootRunId(taskId),
  });
  return { ...prepared, baseCommit: record.baseCommit };
}

/** The record of a workspace no agent has worked in yet, with where the task's steps start. */
function asPrepared(prepared: PreparedWorkspace): WorkspacePreparedPayload {
  const { baseCommit, git, repos = [] } = prepared;
  const record: WorkspacePreparedPayload = {
    baseCommit,
    repos,
    from: "prepare",
  };
  // `git`: the provider made one worktree the folder of the task's agents and checks.
  const [only] = repos;
  if (git && only !== undefined) record.stepsIn = only.dir;
  return record;
}

/** Throws when what the provider prepared now differs from the log. */
function agree(
  taskDir: string,
  logged: WorkspacePreparedPayload,
  prepared: PreparedWorkspace,
): void {
  if (prepared.repos === undefined) {
    if (prepared.baseCommit !== logged.baseCommit)
      throw new WorkspaceRecordError(
        `the workspace of the task in ${taskDir} reports base commit ${short(prepared.baseCommit)}, but the task's log holds ${short(logged.baseCommit)}`,
      );
    return;
  }
  for (const repo of prepared.repos) {
    const entry = logged.repos.find((r) => r.repository === repo.repository);
    if (entry === undefined)
      throw new WorkspaceRecordError(
        `repository ${repo.repository} of the task in ${taskDir} is not in the task's log: the factory's repositories changed after the task started. Cancel the task and run its request again`,
      );
    differs(taskDir, entry, repo);
  }
}

/** Throws when a worktree's folder or base differs from the logged one. */
function differs(taskDir: string, logged: PreparedRepo, now: PreparedRepo) {
  if (now.baseCommit !== logged.baseCommit)
    throw new WorkspaceRecordError(
      `the workspace of the task in ${taskDir} gives base commit ${short(now.baseCommit)} for ${logged.repository}, but the task's log holds ${short(logged.baseCommit)}`,
    );
  if (now.dir !== logged.dir)
    throw new WorkspaceRecordError(
      `the workspace of the task in ${taskDir} puts ${logged.repository} in folder ${now.dir}, but the task's log holds ${logged.dir}`,
    );
}

/**
 * A task of an older version in which an agent turn ran (the foreman's first edge) before any
 * stage started: the log holds no base, so only a plain folder is accepted (decision 237).
 */
function withoutBase(
  taskDir: string,
  prepared: PreparedWorkspace,
): WorkspacePreparedPayload {
  if ((prepared.repos ?? []).length > 0 || prepared.baseCommit !== null)
    throw new WorkspaceRecordError(
      `the task in ${taskDir} was started by an older version of ofs, and an agent turn ran before its log held a base commit; only the workspace manifest holds it, and an agent can write it. Cancel the task and run its request again`,
    );
  return { baseCommit: null, repos: [], from: "stage.started" };
}

/**
 * A task started by a version that did not log `workspace.prepared` (decision 237): an agent
 * may have run, so the provider's file is not trusted. The base is the one its first
 * `stage.started` logged, which was read before the first agent turn. Such a task with several
 * repositories logged no base there, and is refused.
 */
function fromStageStarted(
  taskDir: string,
  base: string | null,
  prepared: PreparedWorkspace,
): WorkspacePreparedPayload {
  const repos = prepared.repos ?? [];
  if (repos.length > 1)
    throw new WorkspaceRecordError(
      `the task in ${taskDir} was started by an older version of ofs, which did not log the base commits of its ${repos.length} repositories; only the workspace manifest holds them, and an agent can write it. Cancel the task and run its request again`,
    );
  const [only] = repos;
  const reported = only === undefined ? prepared.baseCommit : only.baseCommit;
  if (reported !== base)
    throw new WorkspaceRecordError(
      `the workspace of the task in ${taskDir} gives base commit ${short(reported)}, but the first stage.started of the task's log holds ${short(base)}`,
    );
  return { baseCommit: base, repos, from: "stage.started" };
}
