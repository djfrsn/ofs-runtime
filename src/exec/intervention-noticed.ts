/**
 * The interventions the runtime notices by itself (docs/delivery.md, "What the runtime notices"):
 * the `task.intervened` it writes for a push and a merge that were not its own. Such an event
 * names the runtime as the one that noticed, and never who acted: git and the forge give a name,
 * and it is kept as theirs.
 */
import { readRef } from "../registry/git-files.js";
import { RUNTIME_ACTOR } from "./actor.js";
import {
  newEvent,
  type EventContext,
  type NewEvent,
  type NoticedAct,
  type OfsEvent,
} from "./events.js";
import type { Store } from "./store.js";
import type { PreparedWorkspace } from "./workspace.js";

/** The commits of a push: how many, and what git says of the newest. */
export interface PushedCommits {
  commit: string;
  commits: number;
  title: string;
  /** The author field of the newest commit: what the commit says, not who pushed it. */
  author: string;
}

/** A merged pull request, as the forge or a landing's outputs name it. */
export interface MergedAs {
  commit?: string;
  /** The login the forge gives as the one that merged. */
  mergedBy?: string;
}

const TEXT_MAX = 200;

/** Text of a commit or a forge as one line of at most `TEXT_MAX` characters. */
function oneLine(text: string): string {
  const line = text.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
  return line.length > TEXT_MAX ? `${line.slice(0, TEXT_MAX - 1)}…` : line;
}

function noticedEvent(
  kind: "push" | "merge",
  text: string,
  noticed: NoticedAct,
): NewEvent {
  return newEvent("task.intervened", {
    kind,
    text,
    noticed,
    by: "runtime",
    channel: "runtime",
    actor: RUNTIME_ACTOR,
  });
}

/** The events placed where a step's other events are: its run, stage and worker. */
export function inContext(
  events: readonly NewEvent[],
  context: Partial<EventContext>,
): NewEvent[] {
  return events.map((event) => Object.assign({}, event, { context }));
}

/** Commits found on the task's branch that no stage of it and not the runtime made. */
export function pushNoticed(
  where: "worktree" | "remote",
  found: PushedCommits,
): NewEvent {
  const { commit, commits } = found;
  const title = oneLine(found.title);
  const author = oneLine(found.author);
  const noticed: NoticedAct = { in: where, commit, commits, title };
  if (author !== "") noticed.author = author;
  const n = commits === 1 ? "1 commit" : `${commits} commits, the newest`;
  const named = author === "" ? "" : ` (the commit names ${author} as author)`;
  const place = where === "remote" ? "on the remote" : "in its worktree";
  return noticedEvent(
    "push",
    `${n} ${commit.slice(0, 12)} ${JSON.stringify(title)}${named}, ${place}; not made by a stage or the runtime`,
    noticed,
  );
}

/**
 * A pull request found merged that the runtime neither merged nor queued, or, with `when`, one of
 * which the log did not say so until then.
 */
export function mergeNoticed(
  where: "delivery" | "landing",
  merged: MergedAs,
  when = "; the runtime neither merged nor queued it",
): NewEvent {
  const noticed: NoticedAct = { in: where };
  if (merged.commit !== undefined) noticed.commit = merged.commit;
  const by = oneLine(merged.mergedBy ?? "");
  if (by !== "") noticed.mergedBy = by;
  const as =
    merged.commit === undefined ? "" : ` as ${merged.commit.slice(0, 12)}`;
  const named = by === "" ? "" : ` (the forge names ${by})`;
  return noticedEvent("merge", `found merged${as}${named}${when}`, noticed);
}

/** The commits of the pushes the runtime noticed already. */
export function noticedCommits(events: readonly OfsEvent[]): Set<string> {
  const found = new Set<string>();
  for (const e of events)
    if (e.type === "task.intervened" && e.payload.kind === "push") {
      const commit = e.payload.noticed?.commit;
      if (commit !== undefined) found.add(commit);
    }
  return found;
}

/** The commit an event says the task's branch is at. */
function headSaid(e: OfsEvent): string | undefined {
  if (e.type === "stage.started" || e.type === "stage.ended")
    return e.payload.headCommit ?? undefined;
  if (e.type === "workspace.committed" || e.type === "deliver.pushed")
    return e.payload.commit;
  return e.type === "deliver.synced" ? e.payload.merged : undefined;
}

/**
 * The commits the log names as the task's own: what the runtime committed, merged and pushed. The
 * head a stage starts or ends at is not one by itself, since a worker may have moved the branch to
 * a person's commits. It counts only where a delivery began on it and has no push in the log: that
 * one may have pushed it, so finding it on the remote says nothing of anybody else.
 */
export function ownCommits(events: readonly OfsEvent[]): Set<string> {
  const found = new Set<string>();
  let head: string | undefined;
  let pushing: string | undefined;
  const mayBePushed = () => {
    if (pushing !== undefined) found.add(pushing);
  };
  for (const e of events) {
    const said = headSaid(e);
    head = said ?? head;
    if (said !== undefined && !e.type.startsWith("stage.")) found.add(said);
    if (e.type === "deliver.started") {
      mayBePushed();
      pushing = head;
    } else if (e.type === "deliver.pushed") pushing = undefined;
  }
  mayBePushed();
  return found;
}

/** What makes a noticed act one act: its kind and commit; undefined for any other event. */
function keyOf(e: NewEvent): string | undefined {
  if (e.type !== "task.intervened" || e.payload.kind === "take")
    return undefined;
  const { kind, noticed } = e.payload;
  return noticed && `${kind} ${noticed.commit ?? ""}`;
}

/**
 * The events of a step without a noticed act the log, or the step itself, holds already: the same
 * kind and commit. So a head is recorded once, also when two looks of one step meet it and when a
 * step is done again after a stop.
 */
export function withoutRepeats(
  store: Store,
  taskId: string,
  events: NewEvent[],
): NewEvent[] {
  if (events.every((e) => keyOf(e) === undefined)) return events;
  const seen = new Set(store.eventsOf(taskId, ["task.intervened"]).map(keyOf));
  return events.filter((e) => {
    const key = keyOf(e);
    if (key === undefined) return true;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/**
 * The tip of the task's branch in its one git worktree, read from git's files; undefined for a
 * workspace without one, and where only git itself could tell. No process is started.
 */
export function branchTip(workspace: PreparedWorkspace): string | undefined {
  const { git, cwd, branch } = workspace;
  if (!git || branch === undefined) return undefined;
  return readRef(cwd, `refs/heads/${branch}`)?.id;
}

/**
 * Where the last run left the task's branch, when it ended in order. After a run that crashed or
 * ended with an error nobody knows what its worker committed last, so nothing is compared. A run
 * from before the task went on to a new branch left another one.
 */
export function tipLeft(store: Store, taskId: string): string | undefined {
  const last = store
    .eventsOf(taskId, ["runner.started", "runner.stopped", "task.reopened"])
    .findLast(
      (e) => e.type !== "task.reopened" || e.payload.branch !== undefined,
    );
  return last?.type === "runner.stopped" ? last.payload.branchTip : undefined;
}
