/**
 * Real repositories for the tests of `factory/land/direct.mjs`: a bare "origin", a checkout of it
 * and a git worktree for each task, as the runtime gives a task one. The script is run as the
 * program a command stage runs, in the task's worktree.
 */
import { execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "vitest";
import { z } from "zod";
import { landingPaths } from "../../factory/land/direct.mjs";
import {
  commitAgain,
  putOn,
  refOf,
  worktreeAgain,
} from "../helpers/repo-again.js";
import { copyCheckout, copyRemote } from "../helpers/repo-template.js";

const DIRECT_SCRIPT = fileURLToPath(
  new URL("../../factory/land/direct.mjs", import.meta.url),
);

/** What the script may write to its outputs file, and nothing else. */
const Outputs = z.strictObject({
  result: z.enum(["merged", "behind", "failed", "broken"]).optional(),
  reason: z.string().optional(),
  start: z.string().optional(),
  commit: z.string().optional(),
  checked: z.string().optional(),
  ran: z.string().optional(),
  moved: z.string().optional(),
  note: z.string().optional(),
  waiting: z.string().optional(),
});
type LandOutputs = z.infer<typeof Outputs>;

/** A check the factory names: one `node` call, so `cmd.exe` and `sh` run the same line. */
export const CHECK = 'node -e "require(process.env.CHECK_FILE)"';

const SEED = { "README.md": "demo\n" };

export function git(cwd: string, ...args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: "pipe",
  }).trim();
}

export interface Landing {
  dir: string;
  origin: string;
  work: string;
  /** A task's worktree on a branch of its own, cut from `main`, with one commit of `files`. */
  task: (name: string, files: Record<string, string>) => string;
  /** Puts the commit of a worktree on the origin's `main`, as somebody else's push leaves it. */
  putOnBase: (tree: string) => string;
  /** A check script in a file of the test's folder; its path goes into `CHECK_FILE`. */
  checkFile: (name: string, body: string) => string;
  /** Runs the script in `cwd` to its end; `started` is told its process id. */
  run: (
    cwd: string,
    env?: NodeJS.ProcessEnv,
    started?: (pid: number) => void,
  ) => Promise<Ran>;
  /** The commits of `main` on the origin, newest first, as `<subject>`. */
  subjects: () => string[];
  tip: () => string;
  /** Whether a landing left its slot, its temporary worktree or a worktree git still lists. */
  leftovers: () => string[];
  slot: string;
  /** Where a test puts a worktree that a killed landing left. */
  tree: string;
  /** The temporary worktrees of this repository that are there now. */
  trees: () => string[];
  /** Names a process the test started, so `cleanUp` ends it. */
  mine: (pid: number) => void;
  /** Ends every process the test named, then removes the temporary worktrees and the folder. */
  cleanUp: () => void;
}

interface Ran {
  code: number | null;
  err: string;
  out: string;
  outputs: LandOutputs | undefined;
}

let runs = 0;
let ownTemp: string | undefined;

/**
 * Gives this process, which runs one test file, and the scripts it starts a temporary folder of
 * their own. A landing looks through the whole folder for what an earlier one left, three times and
 * more in a run, and a machine's own can hold a hundred thousand entries.
 */
function useOwnTemp(): void {
  if (ownTemp !== undefined) return;
  const made = mkdtempSync(join(tmpdir(), "ofs-landings-"));
  ownTemp = made;
  for (const name of ["TMPDIR", "TMP", "TEMP"]) process.env[name] = made;
  process.once("exit", () => {
    rmSync(made, { recursive: true, force: true });
  });
}

export function makeLanding(dir: string): Landing {
  useOwnTemp();
  const origin = copyRemote(join(dir, "origin.git"), SEED);
  const work = copyCheckout(join(dir, "work"), SEED, origin);
  // What `git config user.name` and `user.email` write, without starting git twice for each test.
  appendFileSync(
    join(work, ".git", "config"),
    "[user]\n\tname = ofs-test\n\temail = ofs-test@example.invalid\n",
  );
  const paths = landingPaths(work);
  const owned: number[] = [];
  const trees = () =>
    readdirSync(dirname(paths.trees))
      .filter((name) => name.startsWith(basename(paths.trees)))
      .map((name) => join(dirname(paths.trees), name));

  /** The linked worktrees as `git worktree list` finds them: by the file git keeps of each. */
  const listed = () => {
    const kept = join(work, ".git", "worktrees");
    return existsSync(kept)
      ? readdirSync(kept).map((name) =>
          readFileSync(join(kept, name, "gitdir"), "utf8").trim(),
        )
      : [];
  };

  const task = (name: string, files: Record<string, string>) => {
    const tree = join(dir, name);
    worktreeAgain(work, tree, name);
    commitAgain(tree, files, `Add ${Object.keys(files).join(", ")}`);
    return tree;
  };

  const run = (
    cwd: string,
    env: NodeJS.ProcessEnv = {},
    started?: (pid: number) => void,
  ) =>
    new Promise<Ran>((done) => {
      runs += 1;
      const file = join(dir, `outputs-${runs}.json`);
      writeFileSync(file, "");
      const child = spawn(process.execPath, [DIRECT_SCRIPT], {
        cwd,
        env: {
          ...process.env,
          OFS_OUTPUTS_FILE: file,
          OFS_TASK_ID: `task-of-${runs}`,
          // Not the limit of a stage that runs this suite.
          OFS_STAGE_TIMEOUT_SECONDS: "",
          ...env,
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
      if (child.pid !== undefined) started?.(child.pid);
      let out = "";
      let err = "";
      child.stdout.on("data", (chunk) => {
        out += String(chunk);
      });
      child.stderr.on("data", (chunk) => {
        err += String(chunk);
      });
      child.on("close", (code) => {
        const text = readFileSync(file, "utf8");
        done({
          code,
          err,
          out,
          outputs: text === "" ? undefined : Outputs.parse(JSON.parse(text)),
        });
      });
    });

  return {
    dir,
    origin,
    work,
    task,
    run,
    putOnBase: (tree) => putOn(origin, tree),
    checkFile: (name, body) => {
      const file = join(dir, name);
      writeFileSync(file, body);
      return file;
    },
    subjects: () => git(origin, "log", "--format=%s", "main").split("\n"),
    tip: () => refOf(origin, "refs/heads/main"),
    leftovers: () => [
      ...(existsSync(paths.slot) ? ["slot"] : []),
      ...trees().map(() => "tree"),
      ...listed().filter((path) => /ofs-land-/.test(path)),
    ],
    slot: paths.slot,
    tree: `${paths.trees}left`,
    trees,
    cleanUp: () => {
      for (const pid of owned) {
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          // It ended by itself.
        }
      }
      for (const tree of [...trees(), dir]) {
        try {
          rmSync(tree, {
            recursive: true,
            force: true,
            maxRetries: 10,
            retryDelay: 200,
          });
        } catch {
          // A folder a process is still letting go of is the temporary folder's to lose.
        }
      }
    },
    mine: (pid) => {
      owned.push(pid);
    },
  };
}

/**
 * A test with repositories of its own, so that tests can run beside each other: each mostly waits
 * for the script, and the script for `git` and the check.
 */
export const it = test.extend<{ at: Landing }>({
  at: async ({ onTestFinished }, use) => {
    const at = makeLanding(mkdtempSync(join(tmpdir(), "ofs-direct-")));
    onTestFinished(at.cleanUp);
    await use(at);
  },
});

/** A hook of the bare repository that refuses every update of a branch, in the remote's words. */
export function refuseUpdates(origin: string, words: string): void {
  const hook = join(origin, "hooks", "update");
  mkdirSync(dirname(hook), { recursive: true });
  // Git runs a hook with its own `sh` on Windows too.
  writeFileSync(hook, `#!/bin/sh\necho "${words}" >&2\nexit 1\n`);
  chmodSync(hook, 0o755);
}

/**
 * Waits until `there` says yes, however long a busy machine takes. The bound is near the longest
 * limit a test has (vitest.config.ts): it only ends the look of a test that is over.
 */
export async function until(there: () => boolean, what: string): Promise<void> {
  const last = Date.now() + 170_000;
  while (!there()) {
    if (Date.now() > last) throw new Error(`waited in vain: ${what}`);
    await new Promise((next) => setTimeout(next, 25));
  }
}

/** Waits until `file` is there. */
export const appears = (file: string): Promise<void> =>
  until(() => existsSync(file), `${file} is there`);

/** Whether a process with this id is running. */
export function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
