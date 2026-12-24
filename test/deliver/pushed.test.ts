/**
 * Whose the commits on a task's branch on the remote are (docs/delivery.md, "What the runtime
 * notices"), on real git repositories (`sync-setup.ts`) with the log written by hand: a person's
 * push is told once, however a worker took it in, and nothing of the task's own ever is. A whole
 * task with a person's acts is run in `test/runtime/intervention-noticed.test.ts`.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pushLooked } from "../../src/deliver/pushed.js";
import { syncTarget } from "../../src/deliver/sync.js";
import { toolRunner } from "../../src/deliver/target.js";
import type { NewEvent, OfsEvent } from "../../src/exec/events.js";
import { git } from "../helpers/delivery.js";
import { useTemp } from "../runtime/helpers.js";
import { envelope, setup, TASK, type SyncSetup } from "./sync-setup.js";

const temp = useTemp();
const BRANCH = `ofs/${TASK}`;

/** Commits one new file in `dir`; the commit. */
function commit(dir: string, name: string): string {
  writeFileSync(join(dir, name), `${name}\n`);
  git(dir, "add", name);
  git(dir, "commit", "-q", "-m", `add ${name}`);
  return git(dir, "rev-parse", "HEAD");
}

/** Commits of a person's own clone, pushed to the task's branch; the newest. */
function pushByHand(s: SyncSetup, ...names: string[]): string {
  const work = join(temp("person"), "work");
  git(s.remote, "clone", "-q", "-b", BRANCH, s.remote, work);
  const newest = names.map((name) => commit(work, name)).at(-1) ?? "";
  git(work, "push", "-q", "origin", BRANCH);
  return newest;
}

const pushed = (at: string): OfsEvent => ({
  ...envelope(TASK, 5),
  type: "deliver.pushed",
  payload: {
    visit: 1,
    attempt: 1,
    repository: "example/demo-app",
    remote: "origin",
    branch: BRANCH,
    commit: at,
  },
});

/** A stage that ended with the branch at `headCommit`, wherever that commit came from. */
const ended = (headCommit: string): OfsEvent => ({
  ...envelope(TASK, 6),
  type: "stage.ended",
  payload: { visit: 2, headCommit },
});

const started: OfsEvent = {
  ...envelope(TASK, 7),
  type: "deliver.started",
  payload: {
    visit: 2,
    attempt: 1,
    repository: "example/demo-app",
    remote: "origin",
    branch: BRANCH,
    base: "main",
  },
};

/** A task whose branch the runtime has pushed once, as its log says. */
function delivered(): SyncSetup {
  const s = setup(temp, { "feature.txt": "new\n" });
  git(s.dir, "push", "-q", "origin", BRANCH);
  s.ask.events = [...s.ask.events, pushed(s.head)];
  return s;
}

/** What is told of the pushes among `events`. */
const told = (events: readonly NewEvent[]) =>
  events.flatMap((e) =>
    e.type === "task.intervened" && e.payload.kind === "push"
      ? [e.payload.noticed]
      : [],
  );

/** What a sync notices with the branch where the worktree has it. */
async function look(s: SyncSetup, ...more: OfsEvent[]) {
  const head = git(s.dir, "rev-parse", "HEAD");
  const events = [...s.ask.events, ...more];
  const { noticed } = await syncTarget({ ...s.ask, head, events });
  return told(noticed);
}

/** What the push of a delivery notices, and whether the remote took it. */
async function push(s: SyncSetup, ...more: OfsEvent[]) {
  const noticed: NewEvent[] = [];
  const tools = { git: "git", run: toolRunner(process.env), noticed };
  const result = await pushLooked(
    tools,
    {
      dir: s.dir,
      repository: "example/demo-app",
      remote: "origin",
      branch: BRANCH,
      base: "main",
    },
    { commit: git(s.dir, "rev-parse", "HEAD"), source: `refs/heads/${BRANCH}` },
    [...s.ask.events, ...more],
  );
  return { told: told(noticed), taken: !("problem" in result) };
}

describe("a person's push", () => {
  it("is told however the worker took it in, also when the stage did nothing else", async () => {
    const s = delivered();
    const newest = pushByHand(s, "one.txt", "two.txt");
    const theirs = {
      in: "remote",
      commit: newest,
      commits: 2,
      title: "add two.txt",
      author: "ofs-test",
    };
    // Not taken in yet.
    expect(await look(s)).toEqual([theirs]);
    git(s.dir, "fetch", "-q", "origin", BRANCH);
    for (const way of [
      ["merge", "-q", "--ff-only", newest],
      ["pull", "-q", "--ff-only"],
      ["merge", "-q", "--no-ff", "--no-edit", newest],
    ]) {
      git(s.dir, "reset", "-q", "--hard", s.head);
      git(s.dir, "branch", "-q", `--set-upstream-to=origin/${BRANCH}`);
      git(s.dir, ...way);
      expect(await look(s, ended(newest)), way.join(" ")).toEqual([theirs]);
    }
    // A later stage's own commit on top changes nothing of it.
    git(s.dir, "reset", "-q", "--hard", newest);
    const on = commit(s.dir, "more.txt");
    expect(await look(s, ended(newest), ended(on))).toEqual([theirs]);
  });

  it("is told at a push without a sync, when that moves nothing and when it is refused", async () => {
    const s = delivered();
    const newest = pushByHand(s, "one.txt");
    expect(await push(s)).toMatchObject({
      told: [{ commit: newest, commits: 1 }],
      taken: false,
    });
    git(s.dir, "pull", "-q", "--ff-only", "origin", BRANCH);
    expect(await push(s, ended(newest))).toMatchObject({
      told: [{ commit: newest, commits: 1 }],
      taken: true,
    });
    commit(s.dir, "more.txt");
    expect(await push(s, ended(newest))).toMatchObject({
      told: [{ commit: newest, commits: 1 }],
      taken: true,
    });
  });
});

describe("a commit of the task's own on the remote", () => {
  it("is not told when a worker pushed it, built on it or amended it", async () => {
    const s = delivered();
    commit(s.dir, "worker.txt");
    git(s.dir, "push", "-q", "origin", BRANCH);
    expect(await look(s)).toEqual([]);
    expect(await push(s)).toEqual({ told: [], taken: true });
    // A person's commit on top of it is told alone.
    const theirs = pushByHand(s, "one.txt");
    expect(await look(s)).toMatchObject([{ commit: theirs, commits: 1 }]);
    git(s.dir, "push", "-q", "-f", "origin", BRANCH);
    git(s.dir, "commit", "-q", "--amend", "-m", "again");
    expect(await look(s)).toEqual([]);
    expect(await push(s)).toEqual({ told: [], taken: false });
  });

  it("is not told when a delivery that was cut may have pushed it, wherever it was made", async () => {
    const s = delivered();
    // As a stage's script does that makes its commit in a worktree of its own.
    const scratch = join(temp("scratch"), "tree");
    git(s.dir, "worktree", "add", "-q", "--detach", scratch, s.head);
    const made = commit(scratch, "made-there.txt");
    git(s.dir, "merge", "-q", "--ff-only", made);
    git(s.dir, "push", "-q", "origin", BRANCH);
    expect(await look(s, ended(made), started)).toEqual([]);
    expect(await push(s, ended(made), started)).toEqual({
      told: [],
      taken: true,
    });
  });
});
