// @module-tag data
/**
 * A delivered task opened again (`ofs reopen`, docs/execution.md, "Rounds"). After a merge its next
 * round starts from the newest commit of the branch it landed on, on a new branch, and makes a new
 * pull request; before one it goes on with the branch and the pull request it has. A fake `gh` and
 * a local bare repository stand in for GitHub; nothing reaches the network.
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { reply, type FakeRule } from "../../src/exec/fake-agent.js";
import { landedOf } from "../../src/exec/landed.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import { Store } from "../../src/exec/store.js";
import { getTask } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import { BESIDE } from "../helpers/beside.js";
import {
  git,
  makeDeliveryRepos,
  otherClone,
  setupGh,
  writeDeliverFactory,
} from "../helpers/delivery.js";
import {
  createsPr,
  editsPr,
  NO_OPEN_PR,
  openPr,
  type GhReply,
} from "../helpers/fake-gh.js";
import { putOn } from "../helpers/repo-again.js";
import { cli, fakeDrivers, present, taskIdFrom, useTemp } from "./helpers.js";

const temp = useTemp("file");
const FACTORY = "reopen-factory";
const pr = (number: number) =>
  `https://github.com/example/demo-app/pull/${number}`;
const SEED = { "README.md": "# demo app\n" };
const REASON = "Main is red since the merge.";
const FROM_IMPLEMENT = ["--reason", REASON, "--from", "implement"];

/** What the forge says of the first pull request. */
const views = (state: "OPEN" | "MERGED", commit?: string): GhReply => ({
  match: ["pr", "view"],
  stdout: JSON.stringify({
    state,
    mergeCommit: commit === undefined ? null : { oid: commit },
    mergedBy: commit === undefined ? null : { login: "sam" },
  }),
});

/** One delivering task, the worktree files each `implement` visit saw, and the remote it is for. */
async function setup(replies: GhReply[], verify: FakeRule["reply"]) {
  const home = temp("home");
  const factory = writeDeliverFactory(join(temp("factory"), FACTORY), {
    name: FACTORY,
  });
  const { remote, checkout } = makeDeliveryRepos(
    temp("remote"),
    temp("checkout"),
    SEED,
  );
  const registered = await cli(
    ["register", factory, "--checkout", `example/demo-app=${checkout}`],
    { home },
  );
  expect(registered.code, registered.out + registered.err).toBe(0);
  const seen: string[][] = [];
  const drivers = fakeDrivers([
    {
      kind: "stage",
      stage: "implement",
      reply: (turn) => {
        const visit = turn.meta.visit ?? 1;
        seen.push(
          ["one.txt", "two.txt", "theirs.txt"].filter((file) =>
            existsSync(join(turn.cwd, file)),
          ),
        );
        return reply.done(
          { summary: `made change ${visit}` },
          { files: { [visit === 1 ? "one.txt" : "two.txt"]: "text\n" } },
        );
      },
    },
    {
      kind: "stage",
      stage: "deliver",
      reply: reply.done({
        title: "Add the file",
        summary: "Adds a file.",
        approach: "One file.",
        keyFunctions: [],
      }),
    },
    { kind: "stage", stage: "verify", reply: verify },
  ]);
  const gh = setupGh(temp("gh"), home, replies);
  const opts = {
    home,
    cwd: checkout,
    driverFactory: drivers.factory,
    env: gh.env,
  };
  const run = await cli(["run", "Add a file."], opts);
  const taskId = taskIdFrom(run.out);
  const read = <T>(what: (store: Store) => T): T => {
    const store = Store.open(
      { name: FACTORY, root: factory },
      { env: { OFS_HOME: home } },
    );
    try {
      return what(store);
    } finally {
      store.close();
    }
  };
  return {
    home,
    factory,
    checkout,
    remote,
    gh,
    run,
    taskId,
    seen,
    opts,
    read,
    ofs: (...args: string[]) => cli(args, opts),
    /** Another change merges, and with `task` the branch of the task before it. */
    merge: (task: boolean) => {
      const work = otherClone(temp("other"), remote, SEED, {
        "theirs.txt": "theirs\n",
      });
      if (task) {
        git(work, "fetch", "-q", "origin", `ofs/${taskId}`);
        git(work, "merge", "-q", "--no-edit", "FETCH_HEAD");
      }
      return putOn(remote, work);
    },
    prompts: () =>
      drivers
        .calls()
        .filter(({ meta }) => meta.stage === "implement")
        .map(({ prompt }) => prompt),
    worktree: () =>
      read((store) => join(store.paths.workspaces, taskId, "demo-app")),
  };
}

type Setup = Awaited<ReturnType<typeof setup>>;

const done = reply.done({ status: "done" });
/** `gh pr <what>` for each call, and the branch a list or a create names. */
const calls = (s: Setup) =>
  s.gh.calls().map(({ args }) => {
    const head = args.indexOf("--head");
    return [args[1], ...(head < 0 ? [] : [args[head + 1]])].join(" ");
  });

const detailOf = (s: Setup) => {
  const runtime = openRuntime({ env: { ...s.opts.env, OFS_HOME: s.home } });
  try {
    return getTask(runtime, s.taskId);
  } finally {
    void runtime.close();
  }
};

/** A task that delivered pull request 11 and ended; the forge then says `state` of it. */
const delivered = (after: GhReply[]) =>
  setup(
    [
      { ...NO_OPEN_PR, once: true },
      { ...createsPr(pr(11)), once: true },
      ...after,
    ],
    done,
  );

describe("a merged task is opened again", BESIDE, () => {
  it("works from the newest commit of the target, on a new branch, and opens a new pull request", async () => {
    const s = await delivered([
      views("MERGED", "a".repeat(40)),
      NO_OPEN_PR,
      createsPr(pr(12)),
    ]);
    expect(s.run.code, s.run.err).toBe(0);
    const newest = s.merge(true);
    const old = git(s.remote, "rev-parse", `ofs/${s.taskId}`);
    // Something left in the worktree is kept on the old branch.
    writeFileSync(join(s.worktree(), "left.txt"), "left\n");

    const again = await s.ofs("reopen", s.taskId, ...FROM_IMPLEMENT);
    expect(again.code, again.out + again.err).toBe(0);
    const branch = `ofs/${s.taskId}-r2`;
    expect(again.out).toContain("round 2 begins at implement");
    expect(again.out).toContain(branch);

    // The worker found the landed change and what landed beside it, and nothing left over.
    expect(s.seen).toEqual([[], ["one.txt", "theirs.txt"]]);
    expect(existsSync(join(s.worktree(), "left.txt"))).toBe(false);
    expect(git(s.checkout, "show", `ofs/${s.taskId}:left.txt`)).toBe("left");
    expect(git(s.worktree(), "branch", "--show-current")).toBe(branch);
    // The new branch is pushed with its own change on the newest commit; the old one stays.
    expect(git(s.remote, "diff", "--name-only", newest, branch)).toBe(
      "two.txt",
    );
    expect(git(s.remote, "merge-base", newest, branch)).toBe(newest);
    expect(git(s.remote, "rev-parse", `ofs/${s.taskId}`)).toBe(old);
    expect(calls(s)).toEqual([
      `list ofs/${s.taskId}`,
      `create ofs/${s.taskId}`,
      "view",
      `list ${branch}`,
      `create ${branch}`,
    ]);
    // Its worker has the reason and what the round before did.
    const told = present(s.prompts()[1], "the second prompt");
    for (const words of [REASON, "made change 1", pr(11), "from the newest"])
      expect(told).toContain(words);

    const { task, rounds, result } = s.read((store) => ({
      task: store.getTask(s.taskId),
      rounds: detailOf(s).rounds,
      result: rebuildTaskState(store.events(s.taskId)),
    }));
    expect(task?.status).toBe("completed");
    expect(result).toEqual(s.read((store) => store.taskState(s.taskId)));
    expect(rounds).toMatchObject([
      { round: 1, end: "completed", pullRequest: { number: 11 } },
      {
        round: 2,
        end: "completed",
        branch,
        pullRequest: { number: 12 },
        reason: REASON,
      },
    ]);
    // The new round has not landed; the first one did, and its commit still finds the task.
    s.read((store) =>
      expect(landedOf(store, { id: s.taskId })).toBeUndefined(),
    );
    for (const named of ["a".repeat(12), "11"]) {
      const qa = await s.ofs("qa", named);
      expect(qa.out + qa.err, named).toContain(s.taskId);
    }
    // What the first round merged can have caused a problem, though the second landed nothing.
    const caused = await s.ofs("run", "Mend it.", "--caused-by", "11");
    expect(caused.code, caused.out + caused.err).toBe(0);
    const checks = await s.ofs("qa", s.taskId);
    expect(checks.out).toContain("- Mend it");
    expect(checks.out).not.toContain("records no landing");
    const shown = await s.ofs("show", s.taskId);
    expect(shown.out).toMatch(/rounds \(.+ in all/);
    expect(shown.out).toContain(`reason: ${REASON}`);
    expect(shown.out).toContain(pr(12));
    const log = await s.ofs("log", s.taskId);
    expect(log.out).toContain("round 2 began");
  });

  it("goes on in the round when the process stopped after it made the branch, and is not opened twice", async () => {
    const s = await delivered([
      views("MERGED", "b".repeat(40)),
      NO_OPEN_PR,
      createsPr(pr(12)),
    ]);
    const base = s.merge(true);
    const opened = await s.ofs(
      "reopen",
      s.taskId,
      ...FROM_IMPLEMENT,
      "--no-run",
    );
    expect(opened.code, opened.err).toBe(0);
    // A second command finds the task open, and begins no third round.
    const twice = await s.ofs("reopen", s.taskId, ...FROM_IMPLEMENT);
    expect(twice.code).not.toBe(0);
    expect(twice.err).toContain("only a completed or a failed task");
    // Stopped after the worktree was put on the branch and before the log says so.
    const branch = `ofs/${s.taskId}-r2`;
    git(s.checkout, "fetch", "-q", "origin", "main");
    git(s.worktree(), "switch", "-q", "--no-track", "-c", branch, base);

    const resumed = await s.ofs("resume", s.taskId);
    expect(resumed.code, resumed.out + resumed.err).toBe(0);
    expect(git(s.remote, "diff", "--name-only", base, branch)).toBe("two.txt");
    const events = s.read((store) => store.events(s.taskId));
    expect(events.filter((e) => e.type === "task.reopened")).toHaveLength(1);
  });

  it("does not take a branch of that name that somebody else made", async () => {
    const s = await delivered([views("MERGED", "d".repeat(40))]);
    s.merge(true);
    const branch = `ofs/${s.taskId}-r2`;
    git(s.checkout, "switch", "-q", "-c", branch);
    git(s.checkout, "commit", "-q", "--allow-empty", "-m", "somebody's own");
    const theirs = git(s.checkout, "rev-parse", "HEAD");
    git(s.checkout, "switch", "-q", "main");
    const again = await s.ofs("reopen", s.taskId, ...FROM_IMPLEMENT);
    expect(again.code).not.toBe(0);
    expect(again.out + again.err).toContain(`has a branch ${branch} already`);
    expect(git(s.checkout, "rev-parse", branch)).toBe(theirs);
    expect(s.seen).toHaveLength(1);
  });

  it("makes the worktree anew where it was cleaned", async () => {
    const s = await delivered([
      views("MERGED", "c".repeat(40)),
      NO_OPEN_PR,
      createsPr(pr(12)),
    ]);
    const base = s.merge(true);
    const cleaned = await s.ofs("clean", s.taskId);
    expect(cleaned.code, cleaned.err).toBe(0);
    expect(existsSync(s.worktree())).toBe(false);
    const again = await s.ofs("reopen", s.taskId, ...FROM_IMPLEMENT);
    expect(again.code, again.out + again.err).toBe(0);
    expect(s.seen[1]).toEqual(["one.txt", "theirs.txt"]);
    expect(git(s.remote, "merge-base", base, `ofs/${s.taskId}-r2`)).toBe(base);
  });
});

describe("a task that was not merged is opened again", BESIDE, () => {
  it("after it failed, goes on with its branch and its pull request", async () => {
    let wrong = true;
    const s = await setup(
      [
        { ...NO_OPEN_PR, once: true },
        createsPr(pr(11)),
        views("OPEN"),
        openPr(11, pr(11)),
        editsPr(pr(11)),
      ],
      () => reply.done({ status: wrong ? "neither" : "done" }),
    );
    expect(s.run.out).toContain("failed");
    wrong = false;
    s.merge(false);
    const again = await s.ofs("reopen", s.taskId, ...FROM_IMPLEMENT);
    expect(again.code, again.out + again.err).toBe(0);
    expect(again.out).not.toContain("new branch");
    expect(s.seen).toEqual([[], ["one.txt"]]);
    const branch = `ofs/${s.taskId}`;
    expect(git(s.remote, "diff", "--name-only", `main...${branch}`)).toBe(
      "one.txt\ntwo.txt",
    );
    expect(calls(s)).toEqual([
      `list ${branch}`,
      `create ${branch}`,
      "view",
      `list ${branch}`,
      "edit",
    ]);
    expect(detailOf(s).rounds).toMatchObject([
      { round: 1, end: "failed", pullRequest: { number: 11 } },
      { round: 2, end: "completed", pullRequest: { number: 11 } },
    ]);
  });

  it("is refused while the forge cannot say whether it is merged, until a person records the merge", async () => {
    const s = await delivered([
      { match: ["pr", "view"], stderr: "no network\n", exitCode: 1 },
    ]);
    const before = s.read((store) => store.events(s.taskId).length);
    const reopen = () =>
      s.ofs("reopen", s.taskId, ...FROM_IMPLEMENT, "--no-run");
    const refused = await reopen();
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("was not opened: the forge did not say");
    expect(refused.err).toContain("no network");
    expect(refused.err).toContain(`ofs note ${s.taskId}`);
    expect(s.read((store) => store.events(s.taskId).length)).toBe(before);
    // What the refusal names puts it right.
    const noted = ["note", s.taskId, "merged it", "--kind", "merge"];
    expect((await s.ofs(...noted)).code).toBe(0);
    const again = await reopen();
    expect(again.code, again.err).toBe(0);
    expect(again.out).toContain(`on the new branch ofs/${s.taskId}-r2`);
  });
});

describe("a stage the factory's files no longer have", BESIDE, () => {
  it("is refused, and nothing is written", async () => {
    const s = await delivered([views("OPEN")]);
    const yaml = join(s.factory, "factory.yaml");
    const text = readFileSync(yaml, "utf8");
    // `implement` has another name now; the copy the task runs under still has the old one.
    writeFileSync(
      yaml,
      text
        .replace("    implement:\n", "    build:\n")
        .replace("to: implement\n", "to: build\n"),
    );
    const before = s.read((store) => store.events(s.taskId).length);
    const refused = await s.ofs("reopen", s.taskId, ...FROM_IMPLEMENT);
    expect(refused.code).not.toBe(0);
    expect(refused.err).toContain("no longer has the stage implement");
    expect(s.read((store) => store.events(s.taskId).length)).toBe(before);
    expect(s.read((store) => store.getTask(s.taskId)?.status)).toBe(
      "completed",
    );
  });
});
