/**
 * The claim of a work source (docs/execution.md, "Work sources and the claim"): two runtimes, each
 * with its own home, its own copy of the factory and its own person, poll one fake tracker, and
 * every item starts exactly one task between them. The tracker is a folder both reach; its claim
 * is the creation of a file, which the file system gives to one of two. The two runtimes run in
 * this process at the same time, and the fake's commands wait for each other's steps by files, so
 * each order of the race is the one the test names and no test depends on timing.
 */
import { execFile } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { pushTaskBranch } from "../../src/deliver/push.js";
import { BESIDE } from "../helpers/beside.js";
import { cli, gitIn, makeRepo, useTemp } from "./helpers.js";
import { two as twoIn } from "./work-source-fake.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");
const two = (options: Parameters<typeof twoIn>[1] = {}) => twoIn(temp, options);

describe("a work source without a claim", BESIDE, () => {
  it("claims nothing: both runtimes start the item, on branches of their own, as before", async () => {
    const t = await two({ claim: false });
    t.items("i-1");
    await Promise.all([t.alex.poll(), t.sam.poll()]);
    for (const r of [t.alex, t.sam]) {
      const [task] = r.tasks();
      expect(r.tasks()).toHaveLength(1);
      const created = r.read((s) =>
        s.eventsOf(task?.id ?? "", ["task.created"]),
      );
      expect(created[0]?.payload.branch).toBe(`ofs/I-1-${task?.id}`);
      expect(created[0]?.payload.trigger).toEqual({
        automation: "inbox",
        key: "i-1",
      });
      expect(r.lastPoll()).not.toHaveProperty("skipped");
      // The list command is not told who asks, and no claim command ran.
      expect(readFileSync(join(r.dir, "list-claimant.txt"), "utf8")).toBe(
        "none",
      );
      expect(r.claimCalls()).toEqual([]);
    }
  });
});

describe("two runtimes race for the items of one source", BESIDE, () => {
  it("starts one task per item when both list before either claims", async () => {
    const t = await two();
    t.items("i-1", "i-2");
    // Neither claims before both have listed; who claims first is then left open.
    t.plan({
      "claim:alex": ["list-alex", "list-sam"],
      "claim:sam": ["list-alex", "list-sam"],
    });
    await Promise.all([t.alex.poll(), t.sam.poll()]);
    for (const key of ["i-1", "i-2"]) {
      const holder = t.holder(key);
      const [winner, loser] =
        holder === t.alex.claimant() ? [t.alex, t.sam] : [t.sam, t.alex];
      expect(holder).toBe(winner.claimant());
      expect(winner.lastPoll()?.started.map((s) => s.key)).toContain(key);
      expect(loser.lastPoll()?.started.map((s) => s.key)).not.toContain(key);
      // The loser's record says why it started nothing: who holds the claim, and since when.
      expect(loser.lastPoll()?.skipped).toContainEqual({
        key,
        by: winner.claimant(),
        since: "2026-03-04T10:05:00Z",
      });
    }
    // Exactly one task per item, between the two.
    expect(t.alex.tasks().length + t.sam.tasks().length).toBe(2);
  });

  it("skips the item when the other runtime claims between this one's list and its claim", async () => {
    const t = await two();
    t.items("i-1");
    // Sam lists first; alex lists and claims; only then does sam ask for its claim.
    t.plan({ "list:alex": ["list-sam"], "claim:sam": ["claim-alex"] });
    const [, sam] = await Promise.all([t.alex.poll(), t.sam.poll()]);
    expect(t.alex.tasks()).toHaveLength(1);
    expect(t.sam.tasks()).toEqual([]);
    expect(t.sam.lastPoll()).toMatchObject({
      items: 1,
      new: 1,
      started: [],
      refused: [],
      skipped: [{ key: "i-1", by: t.alex.claimant() }],
    });
    expect(sam).toContain(
      `poll claim-factory/inbox: 1 item, 1 new; started none; skipped i-1 (claimed by ${t.alex.claimant()} since 2026-03-04T10:05:00Z)`,
    );

    // The winner's task records the claim, and is on the branch every runtime would use.
    const [task] = t.alex.tasks();
    const created = t.alex.read((s) =>
      s.eventsOf(task?.id ?? "", ["task.created"]),
    );
    expect(created[0]?.payload.branch).toBe("ofs/I-1");
    expect(created[0]?.payload.trigger).toEqual({
      automation: "inbox",
      key: "i-1",
      claimant: t.alex.claimant(),
    });
    expect(t.alex.claimCalls()).toEqual(["i-1 I-1 ofs/I-1"]);
    const shown = await cli(["show", task?.id ?? ""], { home: t.alex.home });
    expect(shown.out).toContain(
      `  started by: automation inbox, item "i-1", claimed as ${t.alex.claimant()}`,
    );

    // The item stays listed and stays the winner's: the loser skips it at every poll, and
    // `ofs triggers` shows who holds it.
    t.plan({});
    await t.sam.poll();
    await t.alex.poll();
    expect(t.sam.tasks()).toEqual([]);
    expect(t.alex.tasks()).toHaveLength(1);
    const polls = await cli(["triggers", "inbox"], { home: t.sam.home });
    expect(polls.out).toContain(
      "1 item, 1 new, 0 started, 0 held, 0 refused, 1 skipped",
    );
    expect(polls.out).toContain(
      `    skipped i-1 (claimed by ${t.alex.claimant()} since 2026-03-04T10:05:00Z)`,
    );
    const listed = await cli(["triggers"], { home: t.sam.home });
    expect(listed.out).toContain(
      "(run: node list.mjs; claim: node claim.mjs; maxItems 20)",
    );
  });
});

describe("a claim whose runtime died", BESIDE, () => {
  it("is still that runtime's when it comes back: it starts the task once, and the other skips", async () => {
    const t = await two();
    t.items("i-1");
    // Alex's runtime claimed the item and died before the task was created.
    t.seedClaim("i-1", t.alex.claimant());
    await t.sam.poll();
    expect(t.sam.tasks()).toEqual([]);
    expect(t.sam.lastPoll()?.skipped).toEqual([
      { key: "i-1", by: t.alex.claimant(), since: "2026-03-04T09:00:00Z" },
    ]);
    await t.alex.poll();
    await t.alex.poll();
    expect(t.alex.tasks()).toHaveLength(1);
    expect(t.sam.tasks()).toEqual([]);
  });

  it("is taken by nobody while it stands, and by exactly one runtime once a person removed it", async () => {
    const t = await two();
    t.items("i-1");
    // A runtime that never comes back holds the item.
    t.seedClaim("i-1", "robin/r-gone42");
    await Promise.all([t.alex.poll(), t.sam.poll()]);
    for (const r of [t.alex, t.sam]) {
      expect(r.tasks()).toEqual([]);
      expect(r.lastPoll()?.skipped).toEqual([
        { key: "i-1", by: "robin/r-gone42", since: "2026-03-04T09:00:00Z" },
      ]);
    }
    // A person removes the claim in the tracker: the item goes through the same race again.
    rmSync(join(t.tracker, "claims", "i-1"));
    t.plan({
      "claim:alex": ["list-alex", "list-sam"],
      "claim:sam": ["list-alex", "list-sam"],
    });
    await Promise.all([t.alex.poll(), t.sam.poll()]);
    expect(t.alex.tasks().length + t.sam.tasks().length).toBe(1);
    expect([t.alex.claimant(), t.sam.claimant()]).toContain(t.holder("i-1"));
  });
});

describe("a claim that cannot be made", BESIDE, () => {
  it("starts nothing, says why, and asks again at the next poll", async () => {
    const t = await two();
    t.items("i-1");
    writeFileSync(join(t.tracker, "claim-exit.txt"), "3");
    const failed = await t.alex.poll();
    expect(failed).toContain(
      "refused i-1: the claim command exited with code 3",
    );
    expect(t.alex.tasks()).toEqual([]);
    expect(t.holder("i-1")).toBeUndefined();
    rmSync(join(t.tracker, "claim-exit.txt"));
    await t.alex.poll();
    expect(t.alex.tasks()).toHaveLength(1);
  });

  it("refuses an item without a ticket before anything is written into the source", async () => {
    const t = await two();
    writeFileSync(
      join(t.tracker, "items.jsonl"),
      JSON.stringify({ key: "i-1", request: "Do i-1." }),
    );
    const out = await t.alex.poll();
    expect(out).toContain(
      "refused i-1: the item has no `ticket`, and an item that is claimed needs one",
    );
    expect(t.alex.claimCalls()).toEqual([]);
    expect(t.alex.tasks()).toEqual([]);
  });
});

/** Runs git as the delivery's push does, and gives its exit and output. */
const run = (file: string, args: readonly string[], cwd: string) =>
  new Promise<{ code: number; stdout: string; stderr: string }>((resolve) => {
    execFile(file, [...args], { cwd }, (error, stdout, stderr) => {
      resolve({ code: error === null ? 0 : 1, stdout, stderr });
    });
  });

describe("the second guard: one branch per item", BESIDE, () => {
  /** A clone of the remote with one commit of its own on the item's branch. */
  function cloneWithWork(remote: string, who: string): string {
    const dir = join(temp(`clone-${who}`), "app");
    gitIn(temp(`cwd-${who}`), "clone", "--quiet", remote, dir);
    gitIn(dir, "checkout", "--quiet", "-b", "ofs/I-1");
    writeFileSync(join(dir, `${who}.txt`), who);
    gitIn(dir, "add", ".");
    gitIn(dir, "commit", "--quiet", "-m", `work of ${who}`);
    return dir;
  }

  it("refuses the second runtime's push of the item's branch, without force", async () => {
    const seed = makeRepo(join(temp("seed"), "app"), "unused");
    const remote = join(temp("remote"), "app.git");
    gitIn(temp("cwd"), "clone", "--quiet", "--bare", seed, remote);
    const push = (dir: string) =>
      pushTaskBranch(
        "git",
        {
          dir,
          remote: "origin",
          branch: "ofs/I-1",
          base: "main",
          repository: "example/app",
        },
        run,
        {
          commit: gitIn(dir, "rev-parse", "HEAD"),
          source: "refs/heads/ofs/I-1",
        },
      );
    const alex = cloneWithWork(remote, "alex");
    const sam = cloneWithWork(remote, "sam");
    expect(await push(alex)).not.toHaveProperty("problem");
    expect(await push(sam)).toMatchObject({
      problem: { cause: "remote-moved" },
    });
    // The remote holds the first runtime's work and nothing of the second's.
    expect(gitIn(remote, "rev-parse", "refs/heads/ofs/I-1")).toBe(
      gitIn(alex, "rev-parse", "HEAD"),
    );
  });
});
