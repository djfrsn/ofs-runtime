/**
 * What the runtime notices by itself of what somebody did to a task from outside (docs/delivery.md,
 * "What the runtime notices"): a push to the task's branch, on the remote and in the worktree, and
 * a merge of its pull request. Each is one `task.intervened` that names the runtime as the one
 * that noticed, and nothing of the task's own is ever one. The scripted agent, a fake `gh`, a local
 * bare repository as the remote: no network and no model.
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { OfsEvent } from "../../src/exec/events.js";
import { taskNumbers } from "../../src/numbers/index.js";
import { readConfig, writeConfig } from "../../src/registry/config.js";
import { adds, pull, READIES } from "../factory/queue-forge.js";
import { git } from "../helpers/delivery.js";
import type { GhReply } from "../helpers/fake-gh.js";
import * as syncing from "./deliver-sync-setup.js";
import { cli, parseJson, useTemp } from "./helpers.js";
import { MINUTE, setup, type Setup } from "./landing-setup.js";

const temp = useTemp();
const MERGED = "d".repeat(40);
const FEATURE = (visit: number) => ({
  [`feature${visit}.txt`]: `f ${visit}\n`,
});

/** Commits one new file in `dir`, as a person does by hand; the commit. */
function commit(dir: string, name: string): string {
  writeFileSync(join(dir, name), `${name}\n`);
  git(dir, "add", name);
  git(dir, "commit", "-q", "-m", `by hand: ${name}`);
  return git(dir, "rev-parse", "HEAD");
}

/** Somebody else's push of new commits to the task's branch on the remote; the newest. */
function pushTo(remote: string, branch: string, names: string[]): string {
  const work = join(temp("person"), "work");
  git(remote, "clone", "-q", "-b", branch, remote, work);
  const newest = names.map((name) => commit(work, name)).at(-1) ?? "";
  git(work, "push", "-q", "origin", branch);
  return newest;
}

const noticed = (events: readonly OfsEvent[]) =>
  events.flatMap((e) =>
    e.type === "task.intervened" && e.payload.by === "runtime"
      ? [e.payload]
      : [],
  );

const RUNTIME = {
  by: "runtime",
  channel: "runtime",
  actor: { kind: "runtime", name: "runtime", via: "runtime" },
};

/** The hands of a task, and whether it reads as done autonomously. */
function counted(events: readonly OfsEvent[], id: string) {
  const t = taskNumbers(id, events);
  return { hands: t.hands, clean: t.status === "completed" && t.hands === 0 };
}

/** `ofs note` as a person gives it. */
async function told(s: Setup, id: string, kind: string): Promise<void> {
  const note = await cli(["note", id, "did it by hand", "--kind", kind], {
    home: s.home,
    cwd: s.home,
  });
  expect(note.code, note.out + note.err).toBe(0);
}

/** A task that waits at its gate `ship` with its pull request open, and its worktree. */
async function atGate(
  landing: Parameters<typeof setup>[2] = { none: true },
  second?: (cwd: string) => void,
) {
  let worktree = "";
  const s = await setup(
    temp,
    {
      files: FEATURE,
      implement: {
        1: (cwd) => {
          worktree = cwd;
        },
        2: (cwd) => second?.(cwd),
      },
    },
    landing,
  );
  const id = await s.start();
  expect(noticed(s.events(id))).toEqual([]);
  return { s, id, branch: `ofs/${id}`, worktree };
}

describe("a push to the task's branch while the task waits at a gate", () => {
  it("is recorded once with its commits when the next delivery syncs, and the task is not done autonomously", async () => {
    // The implementer takes the person's commits in, as the answer at the gate asked for.
    const { s, id, branch } = await atGate({ none: true }, (cwd) => {
      git(cwd, "fetch", "-q", "origin", `ofs/${idOf(cwd)}`);
      git(cwd, "merge", "-q", "--no-edit", "FETCH_HEAD");
    });
    const newest = pushTo(s.remote, branch, ["one.txt", "two.txt"]);
    await s.answer("rework");
    expect((await s.run(id)).status).toBe("waiting_gate");
    const push = {
      kind: "push",
      ...RUNTIME,
      noticed: {
        in: "remote",
        commit: newest,
        commits: 2,
        title: "by hand: two.txt",
        author: "ofs-test",
      },
    };
    expect(noticed(s.events(id))).toMatchObject([push]);
    // The next look adds none, and the name in the commit is told as the commit's.
    await s.answer("ship");
    expect((await s.run(id)).status).toBe("completed");
    const events = s.events(id);
    expect(noticed(events)).toMatchObject([push]);
    expect(noticed(events)[0]?.text).toBe(
      `2 commits, the newest ${newest.slice(0, 12)} "by hand: two.txt" (the commit names ofs-test as author), on the remote; not made by a stage or the runtime`,
    );
    expect(counted(events, id)).toEqual({ hands: 1, clean: false });
    const line = `noticed by the runtime: commits pushed to its branch: `;
    expect(await s.show(id)).toContain(line);
    const log = await cli(["log", id], { home: s.home, cwd: s.home });
    expect(log.out).toContain(`from outside the factory, ${line}`);
  });

  it("is recorded once when nobody took it in and every push of the runtime is refused", async () => {
    const { s, id, branch } = await atGate();
    const newest = pushTo(s.remote, branch, ["one.txt", "two.txt"]);
    await s.answer("rework");
    expect((await s.run(id)).failureReason).toContain("the remote moved");
    expect((await s.retry(id)).failureReason).toContain("the remote moved");
    expect(noticed(s.events(id))).toMatchObject([
      { kind: "push", noticed: { commit: newest, commits: 2 } },
    ]);
    // Another push is another act, and only its own commit is counted.
    const third = pushTo(s.remote, branch, ["three.txt"]);
    await s.retry(id);
    expect(noticed(s.events(id))).toMatchObject([
      { noticed: { commit: newest } },
      { noticed: { commit: third, commits: 1 } },
    ]);
  });

  it("is recorded when the commits are made in the task's worktree, before anything runs there", async () => {
    const { s, id, worktree } = await atGate();
    commit(worktree, "one.txt");
    const newest = commit(worktree, "two.txt");
    await s.answer("rework");
    expect((await s.run(id)).status).toBe("waiting_gate");
    const events = s.events(id);
    expect(noticed(events)).toMatchObject([
      {
        kind: "push",
        ...RUNTIME,
        noticed: { in: "worktree", commit: newest, commits: 2 },
      },
    ]);
    const at = events.findIndex((e) => e.type === "task.intervened");
    const next = events.findIndex(
      (e) =>
        e.type === "stage.started" &&
        e.stage === "implement" &&
        e.payload.visit === 2,
    );
    expect(at).toBeLessThan(next);
    await s.answer("ship");
    expect((await s.run(id)).status).toBe("completed");
    expect(noticed(s.events(id))).toHaveLength(1);
  });

  it("counts once when somebody told it as well, before or after", async () => {
    const { s, id, worktree } = await atGate();
    await told(s, id, "push");
    commit(worktree, "one.txt");
    await s.answer("ship");
    expect((await s.run(id)).status).toBe("completed");
    expect(noticed(s.events(id))).toHaveLength(1);
    expect(counted(s.events(id), id)).toEqual({ hands: 1, clean: false });
    // A second one told is an act the runtime did not see.
    await told(s, id, "push");
    expect(counted(s.events(id), id).hands).toBe(2);
  });
});

/** The task's id in the path of its worktree. */
const idOf = (cwd: string) => /t-[a-z0-9]{4,16}/.exec(cwd)?.[0] ?? "";

describe("commits that are the task's own", () => {
  it("records nothing for a commit of the worker, the runtime's commit and its merge of the target", async () => {
    const { s, id } = await atGate({ none: true }, (cwd) => {
      commit(cwd, "by-the-worker.txt");
    });
    s.moveMain({ "other.txt": "theirs\n" });
    await s.answer("rework");
    expect((await s.run(id)).status).toBe("waiting_gate");
    await s.answer("ship");
    expect((await s.run(id)).status).toBe("completed");
    const events = s.events(id);
    const outcomes = events.flatMap((e) =>
      e.type === "deliver.synced" ? [e.payload.outcome] : [],
    );
    expect(outcomes).toContain("merged");
    expect(events.some((e) => e.type === "workspace.committed")).toBe(true);
    expect(noticed(events)).toEqual([]);
    expect(counted(events, id)).toEqual({ hands: 0, clean: true });
  });
});

describe("a worker that pushes by itself", () => {
  it("records nothing for its own commit, built on or amended since", async () => {
    for (const amended of [false, true]) {
      const { s, id } = await atGate({ none: true }, (cwd) => {
        commit(cwd, "pushed.txt");
        git(cwd, "push", "-q", "origin", `HEAD:ofs/${idOf(cwd)}`);
        if (amended) git(cwd, "commit", "-q", "--amend", "-m", "again");
      });
      await s.answer("rework");
      const end = await s.run(id);
      // The runtime does not force a push, so an amended commit is refused as before.
      if (amended) expect(end.failureReason).toContain("the remote moved");
      else expect(end.status).toBe("waiting_gate");
      expect(noticed(s.events(id))).toEqual([]);
    }
  });

  it("still records a person's push the worker moved its branch forward to", async () => {
    const { s, id, branch } = await atGate({ none: true }, (cwd) => {
      git(cwd, "pull", "-q", "--ff-only", "origin", `ofs/${idOf(cwd)}`);
    });
    const newest = pushTo(s.remote, branch, ["one.txt", "two.txt"]);
    await s.answer("rework");
    expect((await s.run(id)).status).toBe("waiting_gate");
    expect(noticed(s.events(id))).toMatchObject([
      { kind: "push", noticed: { in: "remote", commit: newest, commits: 2 } },
    ]);
  });
});

describe("a pull request that has merged", () => {
  it("is recorded with its commit when the landing finds it merged, and counts once with a note", async () => {
    const { s, id } = await atGate({});
    await s.answer("ship");
    s.forge([
      pull({ checks: "PENDING", once: true }),
      pull({ state: "MERGED", commit: MERGED }),
    ]);
    expect((await s.run(id)).status).toBe("waiting_retry");
    s.clock.now += MINUTE;
    expect((await s.run(id)).status).toBe("completed");
    expect(noticed(s.events(id))).toMatchObject([
      { kind: "merge", ...RUNTIME, noticed: { in: "landing", commit: MERGED } },
    ]);
    await told(s, id, "merge");
    expect(counted(s.events(id), id)).toEqual({ hands: 1, clean: false });
  });

  it("is not recorded when the runtime put it in the queue", async () => {
    const { s, id } = await atGate({});
    await s.answer("ship");
    s.forge([
      pull({ once: true }),
      READIES,
      adds(),
      pull({ state: "MERGED", commit: MERGED }),
    ]);
    expect((await s.run(id)).status).toBe("waiting_retry");
    s.clock.now += MINUTE;
    expect((await s.run(id)).status).toBe("completed");
    expect(noticed(s.events(id))).toEqual([]);
    expect(counted(s.events(id), id).clean).toBe(true);
  });

  it("is recorded when a delivery finds the task's own merged, with the forge's name as the forge's", async () => {
    const { s, id } = await atGate();
    const listed = (number: number): GhReply => ({
      match: ["pr", "list"],
      stdout: JSON.stringify([
        {
          number,
          url: `https://github.com/example/demo-app/pull/${number}`,
          isDraft: false,
          state: "MERGED",
          mergeCommit: { oid: MERGED },
          mergedBy: { login: "octocat" },
        },
      ]),
    });
    const creates: GhReply = {
      match: ["pr", "create"],
      stdout: "https://github.com/example/demo-app/pull/8\n",
    };
    s.gh.script([listed(7), creates]);
    await s.answer("rework");
    expect((await s.run(id)).status).toBe("waiting_gate");
    const [merge, ...more] = noticed(s.events(id));
    expect(more).toEqual([]);
    expect(merge).toMatchObject({
      kind: "merge",
      ...RUNTIME,
      noticed: { in: "delivery", commit: MERGED, mergedBy: "octocat" },
    });
    expect(merge?.text).toContain("the forge names octocat");
  });
});

/** What git writes of a process it started (`GIT_TRACE2_EVENT`). */
const Traced = z.looseObject({
  event: z.string(),
  sid: z.string(),
  argv: z.array(z.string()).optional(),
});

describe("what noticing costs", () => {
  it("adds no call of gh and no process of git to deliveries nobody intervened in", async () => {
    const s = await syncing.setup(temp, {
      files: syncing.FEATURE,
      again: (visit) => visit === 1,
    });
    const trace = join(temp("trace"), "git");
    mkdirSync(trace);
    s.gh.env["GIT_TRACE2_EVENT"] = trace;
    const env = { OFS_HOME: s.home };
    const config = readConfig(env);
    config.commands.env.pass.push("GIT_TRACE2_EVENT");
    writeConfig(config, env);
    const id = await syncing.runTask(s);
    expect(syncing.pushed(syncing.logOf(s, id))).toHaveLength(2);
    expect(s.gh.calls().map((c) => c.args.slice(0, 2).join(" "))).toEqual([
      "pr list",
      "pr create",
      "pr list",
      "pr edit",
    ]);
    const started = readdirSync(trace).flatMap((file) =>
      readFileSync(join(trace, file), "utf8")
        .split("\n")
        .filter((line) => line !== "")
        .map((line) => parseJson(Traced, line))
        // A process git itself started has the id of its parent before its own.
        .filter((e) => e.event === "start" && !e.sid.includes("/")),
    );
    const of = (word: string) =>
      started.filter((e) => e.argv?.includes(word)).length;
    // Measured on the version before the runtime noticed anything.
    expect({
      all: started.length,
      fetch: of("fetch"),
      push: of("push"),
      revList: of("rev-list"),
    }).toEqual({ all: 44, fetch: 4, push: 2, revList: 0 });
  });
});
