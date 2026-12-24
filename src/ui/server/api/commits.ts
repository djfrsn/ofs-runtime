/**
 * The commits the runtime made for a task, as its own log has them: `GET /api/task/<id>/commits`.
 * A commit is its id, the stage and the visit it was made in, and the files it changed. What the
 * log does not hold is not said: it has no subject of a commit and no count of lines. A commit has
 * an address on its forge once the log holds a later push of its repository to github.com.
 */
import type { OfsEvent } from "../../../exec/events.js";
import type {
  CommitView,
  TaskCommitsResponse,
  TaskCommitView,
} from "../api-types.js";
import { jsonNumber } from "../lenient.js";
import type { Route } from "../routes.js";
import { findTask } from "./task.js";

/** Every commit the runtime made for the task, oldest first, with the paths it changed. */
export function commitsOf(events: Iterable<OfsEvent>): CommitView[] {
  const out: CommitView[] = [];
  for (const e of events) {
    if (e.type !== "workspace.committed") continue;
    const p = e.payload;
    const commit: CommitView = {
      repository: p.repository,
      commit: p.commit,
      paths: [...p.paths],
      pathCount: p.pathCount,
    };
    if (e.stage !== undefined) commit.stage = e.stage;
    // An event of an older version may lack the visit, or hold something else there.
    const visit = jsonNumber.safeParse(p.visit);
    if (visit.success) commit.visit = visit.data;
    if (e.time !== undefined) commit.at = e.time;
    out.push(commit);
  }
  return out;
}

/** Where the runner may find a forge, in front of the name of a repository. */
const FORGE = /^github:/;
/** An owner as the forge writes one, and a name that is no step in a path. */
const OWNER_AND_NAME = /^[A-Za-z0-9][A-Za-z0-9-]*\/(?!\.{1,2}$)[\w.-]+$/;
const COMMIT = /^[0-9a-f]{7,64}$/;

/**
 * The address of a commit on github.com, the one forge whose addresses this knows; none for a
 * name or an id that is not written as that forge writes them.
 */
function addressOf(repository: string, commit: string): string | undefined {
  const name = repository.replace(FORGE, "");
  if (!OWNER_AND_NAME.test(name) || !COMMIT.test(commit)) return undefined;
  return `https://github.com/${name}/commit/${commit}`;
}

/**
 * The task's commits, each with its address where the log holds a push of its repository after it:
 * a push takes the branch with every commit made before it, and one made since is not there yet.
 */
function pushedCommits(events: readonly OfsEvent[]): TaskCommitView[] {
  const out: TaskCommitView[] = [];
  let waiting: TaskCommitView[] = [];
  for (const event of events) {
    if (event.type === "workspace.committed") {
      const [commit] = commitsOf([event]);
      if (commit === undefined) continue;
      out.push(commit);
      waiting.push(commit);
      continue;
    }
    if (event.type !== "deliver.pushed") continue;
    const { host, repository } = event.payload;
    if (host !== "github.com") continue;
    const still: TaskCommitView[] = [];
    for (const commit of waiting) {
      const url =
        commit.repository === repository
          ? addressOf(repository, commit.commit)
          : undefined;
      if (url === undefined) still.push(commit);
      else commit.url = url;
    }
    waiting = still;
  }
  return out;
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/commits$/,
    handle: ({ ctx, params }): TaskCommitsResponse => {
      const { store, task } = findTask(ctx, params["task"] ?? "");
      // The log is read by type: a long task costs no more than its commits and its pushes.
      const events = store.eventsOf(task.id, [
        "workspace.committed",
        "deliver.pushed",
      ]);
      return { commits: pushedCommits(events) };
    },
  },
];
