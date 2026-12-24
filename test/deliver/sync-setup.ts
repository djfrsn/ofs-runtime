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
import { type SyncAsk, syncTarget } from "../../src/deliver/sync.js";
import { git, makeDeliveryRepos } from "../helpers/delivery.js";
import {
  commitAgain,
  keepObjects,
  putOn,
  refOf,
  worktreeAgain,
} from "../helpers/repo-again.js";
import { copyCheckout } from "../helpers/repo-template.js";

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

/** What the remote holds before anybody works. */
const SEED = { "README.md": "# demo\n", "shared.txt": `${SHARED}\n` };

/** Another person's pull request merging into a branch of the remote (`main` by default). */
export function moveMain(
  temp: (name: string) => string,
  remote: string,
  files: Record<string, string>,
  branch = "main",
): string {
  const work = join(temp("other"), "work");
  const message = "somebody else's change";
  copyCheckout(work, SEED, remote);
  // The first change of `main`: the copy of a clone is the clone git would make now.
  if (branch === "main" && refOf(work) === refOf(remote, "refs/heads/main")) {
    commitAgain(work, files, message);
    return putOn(remote, work);
  }
  git(work, "fetch", "-q", "origin", branch);
  git(work, "checkout", "-q", "-B", branch, "FETCH_HEAD");
  for (const [path, text] of Object.entries(files))
    writeFileSync(join(work, path), text);
  git(work, "add", ".");
  git(work, "commit", "-q", "-m", message);
  return putOn(remote, work, branch);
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
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    SEED,
  );
  const workspaces = temp("workspaces");
  const paths: FactoryPaths = {
    home: temp("home"),
    id: "sync-factory",
    dir: workspaces,
    stateDb: join(workspaces, "state.db"),
    workspaces,
  };
  const dir = join(workspaces, TASK, "demo-app");
  worktreeAgain(checkout, dir, BRANCH, "refs/remotes/origin/main");
  const base = refOf(dir);
  const head = commitAgain(dir, change, "the task's change");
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

/** The merges the sync made in this test process, by the two commits each is of. */
const merges = new Map<string, { id: string; put: (to: string) => void }>();

/**
 * A task whose target moved, with the merge the sync made of the two; the branch is still at its
 * parent. The commits are the same in every test, so the sync runs once in a file and its merge is
 * put into the next copy. A sync also leaves a `FETCH_HEAD`, which `advanceToMerge` does not read.
 */
export async function synced(temp: (name: string) => string) {
  const s = setup(temp, { "feature.txt": "new\n" });
  const target = moveMain(temp, s.remote, { "other.txt": "theirs\n" });
  const key = `${s.head} ${target}`;
  let merge = merges.get(key);
  if (merge === undefined) {
    const { payload } = await syncTarget(s.ask);
    merge = { id: payload.merged ?? "", put: keepObjects(s.checkout) };
    merges.set(key, merge);
  } else merge.put(s.checkout);
  return { s, to: { ...s.ask, from: s.head, to: merge.id } };
}
