/**
 * The setup of the tests of a direct landing's pull request (`direct-merged.test.ts`): the forge as
 * the fake `gh` plays it, a task's branch on the origin, and an origin that writes down every move
 * of a branch, in the order they came.
 */
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { type FakeGh, fakeGh, type GhReply } from "../helpers/fake-gh.js";
import { refOf } from "../helpers/repo-again.js";
import { CHECK, git, type Landing } from "./direct-repos.js";

export const pullUrl = (n: number): string =>
  `https://github.com/example/demo-app/pull/${n}`;

/** What the landing reads of a pull request before it lands. */
export function reads(branch: string, n = 7, state = "OPEN"): GhReply {
  return {
    match: ["pr", "view", pullUrl(n)],
    stdout: JSON.stringify({
      number: n,
      title: `Change ${branch}`,
      body: "",
      state,
      baseRefName: "main",
      headRefName: branch,
      isCrossRepository: false,
      mergeCommit: state === "MERGED" ? { oid: "d".repeat(40) } : null,
    }),
  };
}

/** What the forge says of it after the push. */
export const stands = (
  state: string,
  comments: string[] = [],
  n = 7,
): GhReply => ({
  match: ["pr", "view", pullUrl(n), "--json", "state,comments"],
  stdout: JSON.stringify({
    state,
    comments: comments.map((body) => ({ body })),
  }),
});

export const WRITES: GhReply[] = [
  { match: ["pr", "comment"] },
  { match: ["pr", "close"] },
];

/** The origin writes down each update of a branch, then runs `rule`, which may refuse it. */
export function watchUpdates(origin: string, rule = ""): () => string[][] {
  const hook = join(origin, "hooks", "update");
  const log = join(origin, "updates.log");
  mkdirSync(dirname(hook), { recursive: true });
  // Git runs a hook in the bare repository's folder, with its own `sh` on Windows too.
  writeFileSync(
    hook,
    `#!/bin/sh\necho "$1 $2 $3" >> updates.log\n${rule}\nexit 0\n`,
  );
  chmodSync(hook, 0o755);
  rmSync(log, { force: true });
  return () =>
    existsSync(log)
      ? readFileSync(log, "utf8")
          .trim()
          .split("\n")
          .map((line) => line.replaceAll("refs/heads/", "").split(" "))
      : [];
}

interface ShortPauses {
  /** The settings of a landing whose pauses between looks end at once. */
  env: NodeJS.ProcessEnv;
  /** How long it would have paused each time, in milliseconds. */
  pauses: () => number[];
}

/**
 * A module loaded before the landing's own: it writes each pause down in place of waiting. The fake
 * `gh` is loaded by the same variable, so its part stays.
 */
export function shortPauses(dir: string, gh: FakeGh): ShortPauses {
  const log = join(dir, "pauses.log");
  const module = join(dir, "short-pauses.mjs");
  writeFileSync(
    module,
    `import { appendFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import timers from "node:timers/promises";
timers.setTimeout = async (ms, value) => {
  appendFileSync(${JSON.stringify(log)}, ms + "\\n");
  return value;
};
syncBuiltinESMExports();
`,
  );
  const preload = `--import=${pathToFileURL(module).href}`;
  return {
    env: { NODE_OPTIONS: `${gh.env["NODE_OPTIONS"] ?? ""} ${preload}`.trim() },
    pauses: () => readFileSync(log, "utf8").trim().split("\n").map(Number),
  };
}

export const REFUSE_MAIN = 'if [ "$1" = refs/heads/main ]; then exit 1; fi';

export const branchOf = (at: Landing, name: string): string =>
  refOf(at.origin, `refs/heads/${name}`);

/** The moves of branches that landings have noted and not settled. */
export function noted(at: Landing): string[] {
  const folder = join(dirname(at.slot), "moved");
  return existsSync(folder) ? readdirSync(folder) : [];
}

interface Delivered {
  tree: string;
  head: string;
}

/** A task whose branch is on the origin, as its delivery leaves it. */
function delivered(at: Landing, name: string): Delivered {
  const tree = at.task(name, { [`${name}.txt`]: `${name}\n` });
  git(tree, "push", "-q", "origin", name);
  return { tree, head: refOf(tree) };
}

export interface Pull extends Delivered {
  gh: FakeGh;
  land: (
    env?: NodeJS.ProcessEnv,
    started?: (pid: number) => void,
  ) => ReturnType<Landing["run"]>;
  /** What `gh` was asked for, in order. */
  asked: () => (string | undefined)[];
}

/** `task-a` with its pull request, and a landing of it. */
export function pullOf(at: Landing, after: GhReply[]): Pull {
  const { tree, head } = delivered(at, "task-a");
  const gh = fakeGh(at.dir, [...after, reads("task-a"), ...WRITES]);
  return {
    tree,
    head,
    gh,
    land: (env = {}, started = undefined) =>
      at.run(
        tree,
        { ...gh.env, PULL_REQUEST: pullUrl(7), OFS_TASK_ID: "t-a", ...env },
        started,
      ),
    asked: () => gh.calls().map((call) => call.args[1]),
  };
}

interface Two {
  heads: string[];
  gh: FakeGh;
  /** The settings of the landing of the one with pull request `n`. */
  mine: (n: number) => NodeJS.ProcessEnv;
}

/** Two tasks, `t-a` and `t-b`, with their pull requests 1 and 2. */
export function two(at: Landing, after: GhReply[]): Two {
  const heads = ["t-a", "t-b"].map((name) => delivered(at, name).head);
  const gh = fakeGh(at.dir, [
    ...after,
    reads("t-a", 1),
    reads("t-b", 2),
    ...WRITES,
  ]);
  const mine = (n: number) => ({ ...gh.env, PULL_REQUEST: pullUrl(n) });
  return { heads, gh, mine };
}

interface PushedMeanwhile {
  /** The commit somebody else pushes. */
  theirs: string;
  /** The settings of the check that pushes it. */
  env: NodeJS.ProcessEnv;
}

/** A check that pushes a commit of somebody else's to `branch` on the origin. */
export function pushedMeanwhile(at: Landing, branch: string): PushedMeanwhile {
  const person = join(at.dir, "person");
  git(at.dir, "clone", "-q", "-b", branch, at.origin, person);
  git(person, "config", "user.name", "somebody");
  git(person, "config", "user.email", "somebody@example.invalid");
  git(person, "commit", "-q", "--allow-empty", "-m", "Theirs");
  const file = at.checkFile(
    "pushes.cjs",
    `require("node:child_process").execFileSync("git", ["push", "-q", "origin", ${JSON.stringify(branch)}], { cwd: ${JSON.stringify(person)} });`,
  );
  return {
    theirs: refOf(person),
    env: { LAND_CHECK: CHECK, CHECK_FILE: file },
  };
}
