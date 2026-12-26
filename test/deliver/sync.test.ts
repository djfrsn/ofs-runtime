/**
 * The target sync of a delivering stage (`x-ofs.deliver.sync`, docs/delivery.md) on real git
 * repositories (`sync-setup.ts`). The sync makes its merge without the worktree; the branch moves
 * to it only by `advanceToMerge`, and only from the merge's parent on a clean worktree.
 */
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { describe, expect, it } from "vitest";
import { syncTarget } from "../../src/deliver/sync.js";
import { advanceToMerge } from "../../src/deliver/sync-advance.js";
import { git } from "../helpers/delivery.js";
import { headRef, putOn, refOf } from "../helpers/repo-again.js";
import { copyRepo } from "../helpers/repo-template.js";
import { useTemp } from "../runtime/helpers.js";
import {
  moveMain,
  SHARED,
  setup,
  synced,
  type SyncSetup,
  TASK,
} from "./sync-setup.js";

const temp = useTemp("file");

const clean = (dir: string) => git(dir, "status", "--porcelain");

/** One setup for the tests of a sync that leaves everything as it was: each checks that it did. */
let untouched: SyncSetup | undefined;
const still = () => (untouched ??= setup(temp, { "feature.txt": "new\n" }));

describe("a sync before the delivery checks", () => {
  it("merges nothing when the target has not moved", async () => {
    const s = still();
    const { payload } = await syncTarget(s.ask);
    expect(payload).toMatchObject({
      outcome: "current",
      base: "main",
      remote: "origin",
      head: s.head,
      target: s.base,
    });
    expect(payload.merged).toBeUndefined();
    expect(payload.fetchMs).toBeGreaterThanOrEqual(0);
    expect(refOf(s.dir)).toBe(s.head);
  });

  it("makes a merge commit on top of the reviewed commit without touching the branch, which then moves to it", async () => {
    const s = setup(temp, { "feature.txt": "new\n" });
    const target = moveMain(temp, s.remote, { "other.txt": "theirs\n" });
    const tracking = refOf(s.checkout, "refs/remotes/origin/main");
    const { payload } = await syncTarget(s.ask);
    expect(payload).toMatchObject({
      outcome: "merged",
      head: s.head,
      target,
      overlap: [],
    });
    const merged = payload.merged ?? "";
    // Nothing of the worktree moved: the branch is as the review saw it until the event is logged.
    expect(refOf(s.dir)).toBe(s.head);
    // The checkout's own refs are the person's: the sync moves none of them.
    expect(refOf(s.checkout, "refs/remotes/origin/main")).toBe(tracking);
    // Never a rebase: the reviewed commit keeps its id and is the merge's first parent.
    expect(git(s.dir, "log", "-1", "--format=%P%n%s", merged)).toBe(
      `${s.head} ${target}\nofs: merge main (${target.slice(0, 12)}) (task ${TASK})`,
    );
    await advanceToMerge({ ...s.ask, from: s.head, to: merged });
    expect(refOf(s.dir)).toBe(merged);
    expect(headRef(s.dir)).toBe(`refs/heads/ofs/${TASK}`);
    expect(clean(s.dir)).toBe("");
    // Again: already there, nothing is done.
    await advanceToMerge({ ...s.ask, from: s.head, to: merged });
    expect(refOf(s.dir)).toBe(merged);
  });

  it("records the files both sides changed when git merged them without a conflict", async () => {
    const lines = SHARED.split("\n");
    const ours = [`ours ${lines[0]}`, ...lines.slice(1)].join("\n");
    const theirs = [...lines.slice(0, 9), `theirs ${lines[9]}`].join("\n");
    const s = setup(temp, { "shared.txt": `${ours}\n` });
    moveMain(temp, s.remote, {
      "shared.txt": `${theirs}\n`,
      "other.txt": "x\n",
    });
    const { payload } = await syncTarget(s.ask);
    expect(payload.outcome).toBe("merged");
    expect(payload.overlap).toEqual(["shared.txt"]);
  });

  it("reports a conflict with every file, and leaves the branch and the worktree as they were", async () => {
    const names = Array.from({ length: 60 }, (_, i) => `f${i}.txt`);
    const s = setup(temp, {
      ...Object.fromEntries(names.map((n) => [n, "ours\n"])),
      "feature.txt": "new\n",
    });
    const target = moveMain(
      temp,
      s.remote,
      Object.fromEntries(names.map((n) => [n, "theirs\n"])),
    );
    const result = await syncTarget(s.ask);
    expect(result.payload).toMatchObject({
      outcome: "conflict",
      target,
      conflictCount: 60,
    });
    // The event holds 50 names; the repair is given all of them.
    expect(result.payload.conflicts).toHaveLength(50);
    expect(result.conflicts.toSorted()).toEqual(names.toSorted());
    expect(result.payload.merged).toBeUndefined();
    expect(refOf(s.dir)).toBe(s.head);
    expect(clean(s.dir)).toBe("");
    // The target is fetched: the implementer can merge it by its id without the network.
    expect(git(s.dir, "cat-file", "-t", target)).toBe("commit");
  });

  it("refuses, and does not fall back to delivering, when the target shares no history with the branch", async () => {
    const s = setup(temp, { "feature.txt": "new\n" });
    // The target branch was replaced by an unrelated history.
    putOn(s.remote, copyRepo(temp("unrelated"), { "x.txt": "x\n" }));
    const { payload } = await syncTarget(s.ask);
    expect(payload.outcome).toBe("refused");
    expect(payload.reason).toContain("share no history");
    expect(refOf(s.dir)).toBe(s.head);
  });

  it("says the fetch failed, and keeps no word of git's, which can quote the remote's address", async () => {
    const s = setup(temp, { "feature.txt": "new\n" });
    // Fetching from an address nobody answers fails; pushing would still go to the real remote.
    const config = join(s.checkout, ".git", "config");
    const [before = "", after = ""] = readFileSync(config, "utf8").split(
      /^\turl = .*$/m,
    );
    const nobody =
      "http://someone:hunter2@127.0.0.1:1/demo.git?access_token=SECRET-TOKEN";
    const urls = `\turl = ${nobody}\n\tpushurl = ${quoted(s.remote)}`;
    writeFileSync(config, `${before}${urls}${after}`);
    const { payload } = await syncTarget(s.ask);
    expect(payload.outcome).toBe("failed");
    expect(payload.reason).toContain(
      "the fetch of main from the remote origin failed (git exited with",
    );
    expect(JSON.stringify(payload)).not.toMatch(/SECRET|hunter2|127\.0\.0\.1/);
    expect(payload.target).toBeUndefined();
    expect(refOf(s.dir)).toBe(s.head);
  });

  it("merges nothing for a cancelled run", async () => {
    const s = setup(temp, { "feature.txt": "new\n" });
    moveMain(temp, s.remote, { "other.txt": "theirs\n" });
    const signal = AbortSignal.abort();
    const { payload } = await syncTarget({ ...s.ask, signal });
    expect(payload).toMatchObject({ outcome: "failed" });
    expect(payload.merged).toBeUndefined();
    expect(refOf(s.dir)).toBe(s.head);
  });

  it("fails without touching anything when the task has no single worktree", async () => {
    const s = still();
    const { payload } = await syncTarget({ ...s.ask, events: [] });
    expect(payload.outcome).toBe("failed");
    expect(payload.reason).toContain("exactly one git worktree");
  });
});

describe("moving the branch to a merge the log names", () => {
  it("never touches a change a person or an agent left in the worktree", async () => {
    const { s, to } = await synced(temp);
    writeFileSync(join(s.dir, "feature.txt"), "edited by hand\n");
    await advanceToMerge(to);
    expect(refOf(s.dir)).toBe(s.head);
    expect(clean(s.dir)).toBe("M feature.txt");
  });

  it("never moves a branch that gained a commit, nor one that is not the task's branch", async () => {
    const { s, to } = await synced(temp);
    writeFileSync(join(s.dir, "late.txt"), "late\n");
    git(s.dir, "add", ".");
    git(s.dir, "commit", "-q", "-m", "a late commit");
    const late = refOf(s.dir);
    await advanceToMerge(to);
    expect(refOf(s.dir)).toBe(late);
    git(s.dir, "checkout", "-q", "--detach", s.head);
    await advanceToMerge(to);
    expect(refOf(s.dir)).toBe(s.head);
  });

  it("never overwrites an ignored file whose path the target starts to track, and names it", async () => {
    const { s, to } = await synced(temp);
    // A local file git ignores, at the path the target's other.txt arrives at.
    writeFileSync(join(s.dir, ".gitignore"), "other.txt\n.gitignore\n");
    writeFileSync(join(s.dir, "other.txt"), "the person's own copy\n");
    expect(clean(s.dir)).toBe("");
    // git itself refuses (`--no-overwrite-ignore`); the scan only names the file.
    expect(await advanceToMerge(to)).toEqual({ blocked: ["other.txt"] });
    expect(git(s.dir, "status", "--porcelain")).toBe("");
    expect(refOf(s.dir)).toBe(s.head);
    expect(readFileSync(join(s.dir, "other.txt"), "utf8")).toBe(
      "the person's own copy\n",
    );
  });

  it("moves nothing for a cancelled run", async () => {
    const { s, to } = await synced(temp);
    await advanceToMerge({ ...to, signal: AbortSignal.abort() });
    expect(refOf(s.dir)).toBe(s.head);
  });

  it("rejects, rather than blame files, when git fails for another reason", async () => {
    const { s, to } = await synced(temp);
    // Another git process holds the worktree's index.
    const own = join(s.checkout, ".git", "worktrees", basename(s.dir));
    writeFileSync(join(own, "index.lock"), "");
    const moved = await advanceToMerge(to);
    expect(moved.blocked).toBeUndefined();
    expect(moved.failed).toContain("could not put the merge in the worktree");
    expect(refOf(s.dir)).toBe(s.head);
    expect(headRef(s.dir)).toBe(`refs/heads/ofs/${TASK}`);
  });

  it("moves the branch back when the run is cancelled while the files move", async () => {
    const { s, to } = await synced(temp);
    // Not cancelled when the move starts, cancelled once git has put the merge in the worktree.
    let asked = 0;
    const { signal } = new AbortController();
    Object.defineProperty(signal, "aborted", {
      get: () => {
        asked += 1;
        return asked > 1;
      },
    });
    expect(await advanceToMerge({ ...to, signal })).toEqual({});
    expect(refOf(s.dir)).toBe(s.head);
    expect(refOf(s.dir, `refs/heads/ofs/${TASK}`)).toBe(s.head);
    expect(headRef(s.dir)).toBe(`refs/heads/ofs/${TASK}`);
    expect(existsSync(join(s.dir, "other.txt"))).toBe(false);
  });

  it("takes up a move that stopped after the files moved, and one that stopped after the branch moved", async () => {
    const branch = `refs/heads/ofs/${TASK}`;
    // Stopped after the checkout: HEAD detached at the merge, the branch at its parent.
    const first = await synced(temp);
    git(first.s.dir, "checkout", "-q", "--detach", first.to.to);
    expect(await advanceToMerge(first.to)).toEqual({});
    expect(refOf(first.s.dir, branch)).toBe(first.to.to);
    expect(headRef(first.s.dir)).toBe(branch);
    // Stopped after the branch moved: only HEAD is attached again.
    const second = await synced(temp);
    git(second.s.dir, "checkout", "-q", "--detach", second.to.to);
    git(second.s.dir, "update-ref", branch, second.to.to);
    expect(await advanceToMerge(second.to)).toEqual({});
    expect(headRef(second.s.dir)).toBe(branch);
    expect(refOf(second.s.dir)).toBe(second.to.to);
    // HEAD detached anywhere else is left alone.
    git(second.s.dir, "checkout", "-q", "--detach", second.s.head);
    expect(await advanceToMerge(second.to)).toEqual({});
    expect(refOf(second.s.dir)).toBe(second.s.head);
  });

  it("moves nothing beside a filter of the checkout's own configuration, and runs none", async () => {
    const { s, to } = await synced(temp);
    const marker = join(temp("marker"), "ran");
    driver(s, "filter=evil", {
      smudge: `touch '${marker}'; cat`,
      required: "true",
    });
    const moved = await advanceToMerge(to);
    expect(moved.failed).toMatch(
      /declares the filter "evil", .*, so the sync merges nothing$/,
    );
    expect(refOf(s.dir)).toBe(s.head);
    expect(existsSync(marker)).toBe(false);
    // The sync itself stops the delivery: a cause an agent can make never lets it go on.
    const { payload } = await syncTarget(s.ask);
    expect(payload).toMatchObject({
      outcome: "blocked",
      reason: moved.failed,
    });
    expect(existsSync(marker)).toBe(false);
  });

  it("runs a filter of the user's own configuration, as every checkout of theirs does", async () => {
    const { s, to } = await synced(temp);
    // git runs a filter through its own shell, on every system: the path is given with `/`.
    const marker = join(temp("marker"), "ran").replaceAll("\\", "/");
    const global = join(temp("global"), "gitconfig");
    writeFileSync(
      global,
      `[filter "theirs"]\n\tsmudge = touch '${marker}'; cat\n\tclean = cat\n`,
    );
    driver(s, "filter=theirs");
    const commands = {
      parent: { ...process.env, GIT_CONFIG_GLOBAL: global },
      pass: ["GIT_CONFIG_GLOBAL"],
    };
    expect(await advanceToMerge({ ...to, commands })).toEqual({});
    expect(refOf(s.dir)).toBe(to.to);
    expect(existsSync(marker)).toBe(true);
  });
});

/** A value as git writes it in a configuration file. */
function quoted(value: string): string {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/** Configuration an agent could write: a driver (`kind=name`) for every path of the checkout. */
function driver(
  { checkout }: SyncSetup,
  attribute: string,
  settings: Record<string, string> = {},
) {
  const common = join(checkout, ".git");
  mkdirSync(join(common, "info"), { recursive: true });
  writeFileSync(join(common, "info", "attributes"), `* ${attribute}\n`);
  const lines = Object.entries(settings).map(
    ([key, value]) => `\t${key} = ${quoted(value)}\n`,
  );
  if (lines.length === 0) return;
  const [kind = "", name = ""] = attribute.split("=");
  appendFileSync(
    join(common, "config"),
    `[${kind} "${name}"]\n${lines.join("")}`,
  );
}

describe("what the sync never does", () => {
  it("starts no merge driver of the checkout's configuration: the file is a conflict instead", async () => {
    const lines = SHARED.split("\n");
    const ours = [`ours ${lines[0]}`, ...lines.slice(1)].join("\n");
    const theirs = [...lines.slice(0, 9), `theirs ${lines[9]}`].join("\n");
    const s = setup(temp, { "shared.txt": `${ours}\n` });
    moveMain(temp, s.remote, { "shared.txt": `${theirs}\n` });
    const marker = join(temp("marker"), "ran");
    driver(s, "merge=evil", { driver: `touch '${marker}'; exit 0` });
    const { payload } = await syncTarget(s.ask);
    expect(existsSync(marker)).toBe(false);
    expect(payload).toMatchObject({
      outcome: "conflict",
      conflicts: ["shared.txt"],
    });
  });

  it("fetches no base that is not a branch name, and writes no ref for one", async () => {
    const s = still();
    const { payload } = await syncTarget({
      ...s.ask,
      base: "main:refs/heads/planted",
    });
    expect(payload).toMatchObject({ outcome: "failed" });
    expect(payload.reason).toContain("is not a branch name git accepts");
    expect(() =>
      git(s.dir, "rev-parse", "--verify", "-q", "refs/heads/planted"),
    ).toThrow();
  });
});
