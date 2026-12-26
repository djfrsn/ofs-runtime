/**
 * The commits a change is between, as the task's log names them: those of the whole task, and
 * those of one visit of a stage. What git says of them is read in `file-change.ts`.
 *
 * A round that follows a landing works on a new branch (`src/exec/rounds.ts`). The task's change is
 * of the branch it is on now; that of a visit is of the branch the task was on in its round.
 */
import { syncedTarget } from "../../../deliver/state.js";
import type { EventOf, OfsEvent, PreparedRepo } from "../../../exec/events.js";
import { factoryPaths, taskWorkspacePath } from "../../../exec/home.js";
import { workEvents, workLog } from "../../../exec/rounds.js";
import { workspaceRecord } from "../../../exec/workspace-record.js";
import { fieldsOf, textOf } from "../../../numbers/payload.js";
import type { UiContext } from "../context.js";
import { readEventBody } from "../event-body.js";
import { lastReading } from "../pull-reads.js";
import { setIf } from "./lenient-fields.js";
import { findTask } from "./task.js";
import { findVisit } from "./visit-range.js";

const EVENT_TYPES = [
  "workspace.prepared",
  "workspace.committed",
  "deliver.synced",
  "deliver.pushed",
  "deliver.pull_request",
] as const;
type Logged = EventOf<(typeof EVENT_TYPES)[number]>;

const isLogged = (event: OfsEvent): event is Logged =>
  EVENT_TYPES.some((type) => type === event.type);

/** The newest commit of the repository the page's counts are of; none when the task made none. */
function headOf(
  ctx: UiContext,
  events: readonly Logged[],
  repository: string,
): string | undefined {
  let newest: string | undefined;
  let pull: string | undefined;
  const pushed: string[] = [];
  for (const event of events) {
    if (event.type === "deliver.pull_request") pull = event.payload.url;
    if (event.type !== "deliver.pushed" && event.type !== "workspace.committed")
      continue;
    if (event.payload.repository !== repository) continue;
    newest = event.payload.commit;
    if (event.type === "deliver.pushed") pushed.push(newest);
  }
  // Once the forge was read the page shows its counts: they are of what was pushed.
  const reading = pull === undefined ? undefined : lastReading(ctx, pull);
  if (reading?.changes === undefined) return newest;
  return pushed.includes(reading.head)
    ? reading.head
    : (pushed.at(-1) ?? newest);
}

type Visit = ReturnType<typeof findVisit>;

/** The log of the work on the branch the task was on in the round the visit is of. */
function eventsAt({ store, task, span }: Visit): Logged[] {
  const all = store.eventsOf(task.id, [...EVENT_TYPES, "task.reopened"]);
  const next = all.find((e) => e.type === "task.reopened" && e.seq > span.seq);
  const round = next === undefined ? all : all.filter((e) => e.seq < next.seq);
  return workLog(round).filter(isLogged);
}

/**
 * What is read of a task to find its commits, or those of its visit `n`: the log of that work, its
 * repositories, and where they may be.
 */
export function changesOf(ctx: UiContext, taskId: string, n: string | null) {
  const { entry, store, task } = findTask(ctx, taskId);
  const visit = n === null ? undefined : findVisit(ctx, taskId, n);
  const events =
    visit === undefined
      ? workEvents(store, task.id, EVENT_TYPES)
      : eventsAt(visit);
  const paths = factoryPaths(
    { name: entry.name, root: entry.path },
    ctx.home.env,
  );
  return {
    events,
    repos: workspaceRecord(events)?.repos ?? [],
    synced: syncedTarget(events),
    workspace: taskWorkspacePath(paths, task.id),
    visit,
  };
}
export type Changes = ReturnType<typeof changesOf>;

/** What the log says of the commits a change is between; without `from` it is the parent of `first`. */
export interface Ends {
  from?: string;
  first?: string;
  head: string;
}

/** The ends of the task's change of a repository; none when it made no commit there. */
function taskEnds(
  ctx: UiContext,
  { events }: Changes,
  repo: PreparedRepo,
): Ends | undefined {
  const head = headOf(ctx, events, repo.repository);
  return head === undefined ? undefined : { from: repo.baseCommit, head };
}

/**
 * The ends of what one visit changed, by repository. The log says where the work was when a visit
 * began and ended only for a workspace that is one repository; of several it has the commits the
 * runtime made in the visit.
 */
function visitEnds(
  { repos }: Changes,
  { store, task, span, end }: Visit,
): (repo: PreparedRepo) => Ends | undefined {
  const made = new Map<string, string[]>();
  const rows = store.rawTaskEvents(task.id, {
    afterSeq: span.seq - 1,
    types: ["workspace.committed"],
  });
  for (const row of rows) {
    if (end !== undefined && row.seq >= end) break;
    const payload = fieldsOf(readEventBody(row.body)?.payload);
    const repository = textOf(payload["repository"]);
    const commit = textOf(payload["commit"]);
    if (repository === undefined || commit === undefined) continue;
    made.set(repository, [...(made.get(repository) ?? []), commit]);
  }
  return (repo) => {
    const commits = made.get(repo.repository) ?? [];
    const alone = repos.length === 1;
    const from = alone ? span.baseCommit : undefined;
    const head = (alone ? span.headCommit : undefined) ?? commits.at(-1);
    if (head === undefined || head === from) return undefined;
    const ends: Ends = { head };
    setIf(ends, "from", from);
    setIf(ends, "first", commits[0]);
    return ends;
  };
}

/** The ends of the change that was asked for, by repository: a visit's, or the whole task's. */
export const endsOf = (ctx: UiContext, changes: Changes) =>
  changes.visit === undefined
    ? (repo: PreparedRepo) => taskEnds(ctx, changes, repo)
    : visitEnds(changes, changes.visit);
