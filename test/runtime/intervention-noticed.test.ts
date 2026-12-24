/**
 * What the runtime notices by itself of what somebody did to a task from outside (docs/delivery.md,
 * "What the runtime notices"), in one task from its start to its end: a push to the branch on the
 * remote, a merge of the pull request and commits in the worktree. The scripted agent, a fake `gh`,
 * a local bare repository as the remote: no network and no model.
 *
 * One task carries all of it because each run of one is slow. Whose a commit is has its cases in
 * `test/deliver/pushed.test.ts`; that a task's own work is never one, that a landing's merge is
 * told apart and what noticing costs are asserted in the runs of `landing.test.ts` and
 * `deliver-sync-again.test.ts`.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { taskNumbers } from "../../src/numbers/index.js";
import { git } from "../helpers/delivery.js";
import { cli, useTemp } from "./helpers.js";
import { setup } from "./landing-setup.js";

const temp = useTemp();
const MERGED = "d".repeat(40);
const PULLS = "https://github.com/example/demo-app/pull";

/** Commits one new file in `dir`, as a person does by hand; the commit. */
function commit(dir: string, name: string): string {
  writeFileSync(join(dir, name), `${name}\n`);
  git(dir, "add", name);
  git(dir, "commit", "-q", "-m", `by hand: ${name}`);
  return git(dir, "rev-parse", "HEAD");
}

it("records a person's push, merge and commits in the worktree once each, and the task is not done autonomously", async () => {
  let worktree = "";
  const s = await setup(
    temp,
    {
      files: (visit): Record<string, string> =>
        visit === 1 ? { "feature.txt": "f\n" } : {},
      implement: {
        1: (cwd) => {
          worktree = cwd;
        },
        // All this visit does is take in what the person pushed.
        2: (cwd) => {
          const branch = git(cwd, "branch", "--show-current");
          git(cwd, "pull", "-q", "--ff-only", "origin", branch);
        },
      },
    },
    { none: true },
  );
  const id = await s.start();
  const noticed = () =>
    s
      .events(id)
      .flatMap((e) =>
        e.type === "task.intervened" && e.payload.by === "runtime"
          ? [e.payload]
          : [],
      );
  expect(noticed()).toEqual([]);

  // At the gate `ship`: two commits pushed to the branch, and the pull request merged.
  const work = join(temp("person"), "work");
  git(s.remote, "clone", "-q", "-b", `ofs/${id}`, s.remote, work);
  commit(work, "one.txt");
  const newest = commit(work, "two.txt");
  git(work, "push", "-q", "origin", `ofs/${id}`);
  const listed = {
    number: 7,
    url: `${PULLS}/7`,
    isDraft: false,
    state: "MERGED",
    mergeCommit: { oid: MERGED },
    mergedBy: { login: "octocat" },
  };
  s.gh.script([
    { match: ["pr", "list"], stdout: JSON.stringify([listed]) },
    { match: ["pr", "create"], stdout: `${PULLS}/8\n` },
  ]);
  await s.answer("rework");
  expect((await s.run(id)).status).toBe("waiting_gate");
  const runtime = {
    by: "runtime",
    channel: "runtime",
    actor: { kind: "runtime", name: "runtime", via: "runtime" },
  };
  const push = {
    kind: "push",
    text: `2 commits, the newest ${newest.slice(0, 12)} "by hand: two.txt" (the commit names ofs-test as author), on the remote; not made by a stage or the runtime`,
    ...runtime,
    noticed: {
      in: "remote",
      commit: newest,
      commits: 2,
      title: "by hand: two.txt",
      author: "ofs-test",
    },
  };
  const merge = {
    kind: "merge",
    text: `found merged as ${MERGED.slice(0, 12)} (the forge names octocat); the runtime neither merged nor queued it`,
    ...runtime,
    noticed: { in: "delivery", commit: MERGED, mergedBy: "octocat" },
  };
  expect(noticed()).toEqual([push, merge]);

  // At the gate again: commits in the worktree, seen before anything of the task runs there.
  commit(worktree, "three.txt");
  const last = commit(worktree, "four.txt");
  await s.answer("ship");
  expect((await s.run(id)).status).toBe("completed");
  const edit = {
    kind: "push",
    ...runtime,
    noticed: { in: "worktree", commit: last, commits: 2 },
  };
  expect(noticed()).toMatchObject([push, merge, edit]);
  const hands = () => {
    const t = taskNumbers(id, s.events(id));
    return [t.status, t.hands];
  };
  expect(hands()).toEqual(["completed", 3]);

  // Told as well: the same acts, so no hand more.
  const at = { home: s.home, cwd: s.home };
  for (const kind of ["push", "merge"]) {
    const note = await cli(["note", id, "by hand", "--kind", kind], at);
    expect(note.code, note.out + note.err).toBe(0);
  }
  expect(hands()).toEqual(["completed", 3]);
  const line = "noticed by the runtime: commits pushed to its branch: ";
  expect(await s.show(id)).toContain(line);
  const log = await cli(["log", id], at);
  expect(log.out).toContain(`from outside the factory, ${line}`);
});
