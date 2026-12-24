/**
 * Judging a task that changed two repositories by a commit that names it (`landed-work.ts`,
 * D-task-tag-3): the commit counts only when no repository got work of the task after it. A task in
 * one repository is judged through the runner in `found-work.test.ts`. Also the near match of such
 * a task, whose lines are those of every repository (D-near-match-1).
 */
import { join } from "node:path";
import { expect, it } from "vitest";
import { toolRunner } from "../../src/deliver/target.js";
import {
  foundIn,
  nearIn,
  type TipPlace,
} from "../../src/runtime/landed-work.js";
import { commitLater } from "./found-work-kit.js";
import { gitIn, makeRepo, useTemp } from "./helpers.js";

const temp = useTemp();
const ID = "t-abc123";
const run = toolRunner(process.env);
const gitOf = (dir: string) =>
  Promise.resolve((args: readonly string[], input?: string) =>
    run("git", args, dir, input),
  );

/** A repository with one commit of the task on its branch, made `minutes` from now. */
function repository(name: string, minutes: number): string {
  const dir = makeRepo(
    join(temp(name), name),
    `git@github.com:acme-test/${name}.git`,
  );
  gitIn(dir, "checkout", "-q", "-b", `ofs/${ID}`);
  commitLater(minutes, dir, { "work.txt": "work\n" });
  gitIn(dir, "checkout", "-q", "main");
  return dir;
}

/** The repository as a look sees it, with `main` as the target. */
const placeOf = (dir: string, name: string): TipPlace => ({
  repo: {
    repository: `acme-test/${name}`,
    dir: name,
    branch: `ofs/${ID}`,
    baseCommit: gitIn(dir, "merge-base", "main", `ofs/${ID}`),
  },
  dir,
  target: { branch: "main", tip: gitIn(dir, "rev-parse", "main") },
});

it("a commit that names the task counts only after its last commit in every repository", async () => {
  const app = repository("app", -30);
  const lib = repository("lib", -10);
  const look = () =>
    foundIn(
      {
        task: { id: ID },
        namedAfter: Number.NEGATIVE_INFINITY,
        tag: undefined,
        synced: undefined,
        tested: new Map(),
      },
      [placeOf(app, "app"), placeOf(lib, "lib")],
      gitOf,
    );
  const message = `Edited\n\nofs-task: ${ID}`;
  commitLater(-20, app, { "work.txt": "edited\n" }, message);
  expect(await look()).toBeUndefined();
  const commit = commitLater(-5, app, { "work.txt": "again\n" }, message);
  expect(await look()).toMatchObject({ commit, repo: "acme-test/app" });
});

it("a near match counts the lines of every repository, and lists what the commit's has not", async () => {
  const app = repository("app", -30);
  const lib = repository("lib", -30);
  const lines = "abcdefghijkl".split("").map((line) => `${line}\n`);
  gitIn(app, "checkout", "-q", `ofs/${ID}`);
  commitLater(-20, app, { "more.txt": lines.join("") });
  gitIn(app, "checkout", "-q", "main");
  const at = commitLater(-10, app, { "more.txt": `${lines.join("")}m\n` });
  const work = {
    task: { id: ID },
    namedAfter: Number.NEGATIVE_INFINITY,
    tag: undefined,
    synced: undefined,
    tested: new Map(),
  };
  const places = [placeOf(app, "app"), placeOf(lib, "lib")];
  expect(await foundIn(work, places, gitOf)).toBeUndefined();
  const none = { refused: new Set<string>(), offered: [] };
  const change = { path: "work.txt", taskLines: 1, onlyTask: ["+work"] };
  expect(await nearIn(work, places, gitOf, none)).toMatchObject({
    repo: "acme-test/app",
    commit: at,
    // One line more in each of the two repositories.
    matching: 12,
    total: 14,
    files: [change, { ...change, repo: "acme-test/lib" }, { path: "more.txt" }],
    filesTotal: 3,
  });
  // Without one of the branches, how much the task changed is not known.
  gitIn(lib, "branch", "-q", "-D", `ofs/${ID}`);
  expect(await nearIn(work, places, gitOf, none)).toBeUndefined();
});
