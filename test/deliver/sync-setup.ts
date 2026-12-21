/**
 * The repositories of the target-sync tests (`x-ofs.deliver.sync`, docs/delivery.md): a local
 * bare repository stands in for the remote, another clone of it for the people whose pull
 * requests merge while the task runs, and a worktree on the task's branch for the task. No
 * network, no real `gh`.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  EVENT_SCHEMA_VERSION,
  type OfsEvent,
  type PayloadMap,
} from "../../src/exec/events.js";
import type { FactoryPaths } from "../../src/exec/home.js";
import type { DeliverSpec } from "../../src/deliver/settings.js";
import type { TaskOnto } from "../../src/deliver/stack-types.js";
import type { SyncAsk } from "../../src/deliver/sync.js";
import { cloneCheckout, git, makeRemote } from "../helpers/delivery.js";

export const TASK = "t-sync1";
const BRANCH = `ofs/${TASK}`;

/** Ten lines, so the two sides can change lines far apart and git merges both. */
export const SHARED = Array.from(
  { length: 10 },
  (_, i) => `line ${i + 1}`,
).join("\n");

export const SPEC: DeliverSpec = {
  rework: "implement",
  sync: true,
  base: "main",
  draft: false,
  review: false,
  ready: false,
};

/** The envelope of an event of a log; only the payload matters to the readers under test. */
interface Envelope {
  schemaVersion: typeof EVENT_SCHEMA_VERSION;
  id: string;
  seq: number;
  time: string;
  factoryId: string;
  runId: string;
  taskId: string;
}

export function envelope(taskId: string, seq: number): Envelope {
  return {
    schemaVersion: EVENT_SCHEMA_VERSION,
    id: `e-00000000${seq}`,
    seq,
    time: "2026-12-20T00:00:00.000Z",
    factoryId: "sync-factory",
    runId: `${taskId}/root`,
    taskId,
  };
}

/** A `task.created`, with the task it was started on top of when it has one. */
export function created(taskId: string, onto?: TaskOnto): OfsEvent {
  const payload: PayloadMap["task.created"] = {
    request: "do the thing",
    position: {
      stack: [
        {
          scope: "root",
          worker: "foreman",
          runId: `${taskId}/root`,
          results: {},
          gateAnswers: {},
        },
      ],
      phase: { kind: "edges", attempt: 1 },
    },
  };
  if (onto !== undefined) payload.onto = onto;
  return { ...envelope(taskId, 1), type: "task.created", payload };
}

/** The `deliver.pull_request` of a task that was delivered, against `base`. */
export function delivered(
  taskId: string,
  number: number,
  base = "main",
): OfsEvent {
  return {
    ...envelope(taskId, 3),
    type: "deliver.pull_request",
    payload: {
      visit: 1,
      attempt: 1,
      action: "opened",
      url: `https://github.com/example/demo-app/pull/${number}`,
      number,
      base,
      head: `ofs/${taskId}`,
      commit: "0".repeat(40),
      draft: false,
    },
  };
}

/** The `deliver.stack_linked` of a task whose pull request is in a stack. */
export function stackLinked(taskId: string, onto: string): OfsEvent {
  return {
    ...envelope(taskId, 4),
    type: "deliver.stack_linked",
    payload: {
      visit: 1,
      attempt: 1,
      onto,
      urls: ["https://github.com/example/demo-app/pull/1"],
      result: "created",
    },
  };
}

/** The `workspace.prepared` of a task with one worktree. */
function prepared(base: string, branch: string): OfsEvent {
  return {
    ...envelope(TASK, 2),
    type: "workspace.prepared",
    payload: {
      baseCommit: base,
      repos: [
        {
          repository: "example/demo-app",
          dir: "demo-app",
          branch,
          baseCommit: base,
        },
      ],
      from: "prepare",
    },
  };
}

/** Another person's pull request merging into a branch of the remote (`main` by default). */
export function moveMain(
  temp: (name: string) => string,
  remote: string,
  files: Record<string, string>,
  branch = "main",
): string {
  const work = join(temp("other"), "work");
  git(temp("clone"), "clone", "-q", "-b", branch, remote, work);
  for (const [path, text] of Object.entries(files))
    writeFileSync(join(work, path), text);
  git(work, "add", ".");
  git(work, "commit", "-q", "-m", "somebody else's change");
  git(work, "push", "-q", "origin", branch);
  return git(work, "rev-parse", "HEAD");
}

export interface SyncSetup {
  remote: string;
  checkout: string;
  dir: string;
  base: string;
  head: string;
  ask: SyncAsk;
}

/** A task's worktree on its own branch, cut from `main`, with the task's change committed. */
export function setup(
  temp: (name: string) => string,
  change: Record<string, string>,
): SyncSetup {
  const remote = makeRemote(temp("remote"), {
    "README.md": "# demo\n",
    "shared.txt": `${SHARED}\n`,
  });
  const checkout = cloneCheckout(temp("checkout"), remote);
  const workspaces = temp("workspaces");
  const paths: FactoryPaths = {
    home: temp("home"),
    id: "sync-factory",
    dir: workspaces,
    stateDb: join(workspaces, "state.db"),
    workspaces,
  };
  const dir = join(workspaces, TASK, "demo-app");
  git(checkout, "worktree", "add", "-q", "-b", BRANCH, dir, "origin/main");
  const base = git(dir, "rev-parse", "HEAD");
  for (const [path, text] of Object.entries(change))
    writeFileSync(join(dir, path), text);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "the task's change");
  const head = git(dir, "rev-parse", "HEAD");
  const ask: SyncAsk = {
    paths,
    taskId: TASK,
    visit: 1,
    attempt: 1,
    spec: SPEC,
    events: [created(TASK), prepared(base, BRANCH)],
    logOf: () => [],
    head,
  };
  return { remote, checkout, dir, base, head, ask };
}
