/**
 * The commits the runtime made for a task, as its own log has them: `GET /api/task/<id>/commits`.
 * A commit is its id, the stage and the visit it was made in, the files it changed, its size and
 * a title. The runtime's own messages are all alike, so the title is made of the summary the stage
 * ended that visit with, by the rule that names a task. What the log does not hold is not said: a
 * commit from before its size was recorded has none. A commit has an address on its forge once
 * the log holds a later push of its repository to github.com.
 */
import { derivedName } from "../../../exec/derived-name.js";
import type { EventOf, OfsEvent } from "../../../exec/events.js";
import { fieldsOf, finiteOf, textOf } from "../../../numbers/payload.js";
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

/** The event types `taskCommits` reads. */
const EVENT_TYPES = [
  "stage.started",
  "output.accepted",
  "workspace.committed",
  "deliver.pushed",
] as const;

/** A commit with its size and its title; `summary` is what its visit was accepted with. */
function titled(
  event: EventOf<"workspace.committed">,
  commit: CommitView,
  summary: string | undefined,
): TaskCommitView {
  const { added, removed, subject } = fieldsOf(event.payload);
  const size = { added: finiteOf(added), removed: finiteOf(removed) };
  const view: TaskCommitView = {
    ...commit,
    size:
      size.added === undefined || size.removed === undefined
        ? null
        : { added: size.added, removed: size.removed },
  };
  const title = derivedName(summary ?? "") ?? textOf(subject);
  if (title !== undefined) view.title = title;
  return view;
}

/**
 * The task's commits, each with its address where the log holds a push of its repository after it:
 * a push takes the branch with every commit made before it, and one made since is not there yet.
 */
function taskCommits(events: readonly OfsEvent[]): TaskCommitView[] {
  const out: TaskCommitView[] = [];
  let waiting: TaskCommitView[] = [];
  // What the visit under way was accepted with. A commit made in the middle of a visit, when an
  // agent asked for a gate, comes before that and has no summary.
  let summary: string | undefined;
  for (const event of events) {
    if (event.type === "stage.started") summary = undefined;
    if (event.type === "output.accepted")
      summary = textOf(fieldsOf(event.payload.outputs)["summary"]);
    if (event.type === "workspace.committed") {
      const [commit] = commitsOf([event]);
      if (commit === undefined) continue;
      const view = titled(event, commit, summary);
      out.push(view);
      waiting.push(view);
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
      // The log is read by type: a long task costs no more than these events.
      return { commits: taskCommits(store.eventsOf(task.id, EVENT_TYPES)) };
    },
  },
];
