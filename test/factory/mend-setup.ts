/**
 * The setup of the tests of `factory/land/mend.mjs`: a bare origin whose `main` a test breaks, a
 * task's worktree cut before that, a fake check and a fake `gh`. The script is run as the program
 * the stage `mend` runs, in the task's worktree.
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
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
import type { FakeGh } from "../helpers/fake-gh.js";
import { commitAgain, refOf, worktreeAgain } from "../helpers/repo-again.js";
import { pushAgain } from "../helpers/other-clone.js";
import { shellGh } from "../helpers/fake-gh-shell.js";
import { git, type Landing, makeLanding } from "./direct-repos.js";
import { CHECK_NAME, commitAt, redAgain } from "./mend-forge.js";

/** The folder of the scripts under test. */
export const LAND = fileURLToPath(
  new URL("../../factory/land/", import.meta.url),
);
export const SCRIPT = join(LAND, "mend.mjs");
export const TASK = "t-mend01";
/** The strategies the factory ships, by what each answers. */
export const STRATEGIES = {
  ask: "strategy.mjs",
  revert: "strategy.revert-first.mjs",
  fix: "strategy.fix-first.mjs",
};
/** The environment that has the strategy answer `revert`. */
export const REVERT = { MEND_STRATEGY: STRATEGIES.revert };

const Commit = z.looseObject({ sha: z.string(), title: z.string() });
const Facts = z.looseObject({
  target: z.string(),
  tip: z.string(),
  red: z.string(),
  check: z.string(),
  jobs: z.array(z.string()),
  rerun: z.string(),
  suspects: z.array(Commit),
  found: z.string(),
  suspect: Commit.extend({
    author: z.string(),
    files: z.array(z.string()),
    task: z.string().optional(),
  }).nullable(),
  revert: z.looseObject({
    applies: z.boolean(),
    passes: z.boolean().nullable(),
    why: z.string().optional(),
  }),
  landedAfter: z.array(Commit),
});
const Part = z.object({ started: z.string(), ended: z.string() });
const Times = z.looseObject({
  failed: z.string().optional(),
  rerun: z
    .object({ asked: z.string().optional(), ended: z.string().optional() })
    .optional(),
  check: Part.optional(),
  bisection: Part.optional(),
  decided: z.string(),
  seconds: z.record(z.string(), z.number()),
});
const Outputs = z.looseObject({
  result: z.string().optional(),
  reason: z.string().default(""),
  waiting: z.string().optional(),
  landings: z.string().optional(),
  commit: z.string().optional(),
  start: z.string().optional(),
  jobs: z.array(z.string()).optional(),
  provenBy: z.string().optional(),
  checked: z.string().optional(),
  ran: z.string().optional(),
  moved: z.string().optional(),
  times: Times.optional(),
  facts: Facts.optional(),
});

type Ran = z.infer<typeof Outputs> & {
  code: number | null;
  err: string;
  out: string;
};

export interface Mending {
  dir: string;
  at: Landing;
  gh: FakeGh;
  /** The task's worktree. */
  tree: string;
  /** The commit `main` started with. */
  green: string;
  /** The fake check: it fails while `broken.txt` is there. */
  command: string;
  /** The file the fake check writes a line to for each run. */
  checks: string;
  /** A commit on the origin's `main`; a file whose text is null is removed. */
  land: (message: string, files: Record<string, string | null>) => string;
  /** The commit that breaks the check, on the origin's `main`. */
  breaks: () => string;
  /**
   * `breaks`, with a forge that ran the check again and says that the commit before is green: the
   * revert has that commit's tree, so it is proven.
   */
  broken: () => string;
  /** `broken`, with another change on top: no commit has the tree of the revert. */
  buried: () => { red: string; tip: string };
  /** What the runtime gives the stage's command. */
  given: (red: string, file: string) => NodeJS.ProcessEnv;
  run: (red: string, env?: NodeJS.ProcessEnv, mode?: string[]) => Promise<Ran>;
  checksRun: () => number;
  /** The task's branch. */
  head: () => string;
  /** The scratch worktrees of the script that are left, on disk or in git's list. */
  leftovers: () => string[];
  cleanUp: () => void;
}

function makeMending(): Mending {
  const dir = mkdtempSync(join(tmpdir(), "ofs-test-mending-"));
  const at = makeLanding(dir);
  const gh = shellGh(dir, []);
  const tree = join(dir, "task");
  worktreeAgain(at.work, tree, "task");
  const green = at.tip();
  const { trees } = landingPaths(at.work);
  const checks = join(dir, "checks.log");
  const body = `const fs = require("node:fs");
fs.appendFileSync(${JSON.stringify(checks)}, "ran\\n");
if (fs.existsSync("broken.txt")) { console.log("greeting.test: broken"); process.exit(1); }`;
  const command = `node "${at.checkFile("check.cjs", body)}"`;

  const land: Mending["land"] = (message, files) => {
    const written: Record<string, string> = {};
    const removed: string[] = [];
    for (const [name, text] of Object.entries(files)) {
      if (text === null) removed.push(name);
      else written[name] = text;
    }
    if (removed.length === 0) commitAgain(at.work, written, message);
    else {
      git(at.work, "rm", "-q", ...removed);
      for (const [name, text] of Object.entries(written))
        writeFileSync(join(at.work, name), text);
      git(at.work, "add", ".");
      git(at.work, "commit", "-q", "-m", message);
    }
    return pushAgain(at.origin, at.work);
  };
  const breaks = () =>
    land("Greet louder\n\nTask: t-abc123", { "broken.txt": "x\n" });
  const given: Mending["given"] = (red, file) => ({
    ...process.env,
    ...gh.env,
    OFS_TASK_ID: TASK,
    OFS_OUTPUTS_FILE: file,
    // Not the limit of a stage that runs this suite.
    OFS_STAGE_TIMEOUT_SECONDS: "",
    // Nor its way of landing.
    LAND_BY: "",
    MEND_KEY: `${red}:${CHECK_NAME}`,
    LAND_CHECK: command,
  });

  return {
    dir,
    at,
    gh,
    tree,
    green,
    command,
    checks,
    land,
    breaks,
    given,
    broken: () => {
      const red = breaks();
      gh.script([...redAgain(red), commitAt(green, [{}])]);
      return red;
    },
    buried: () => {
      const red = breaks();
      const tip = land("Add a file", { "other.txt": "o\n" });
      gh.script([
        ...redAgain(red),
        commitAt(tip, [{ how: "FAILURE" }]),
        commitAt(green, [{}]),
      ]);
      return { red, tip };
    },
    run: async (red, env = {}, mode = []) => {
      const file = join(dir, "outputs.json");
      writeFileSync(file, "");
      const child = spawn(process.execPath, [SCRIPT, ...mode], {
        cwd: tree,
        env: { ...given(red, file), ...env },
        stdio: ["ignore", "pipe", "pipe"],
      });
      let out = "";
      let err = "";
      child.stdout.setEncoding("utf8").on("data", (text: string) => {
        out += text;
      });
      child.stderr.setEncoding("utf8").on("data", (text: string) => {
        err += text;
      });
      const [code] = z
        .tuple([z.number().nullable()])
        .rest(z.unknown())
        .parse(await once(child, "close"));
      const text = readFileSync(file, "utf8");
      const outputs = Outputs.parse(text === "" ? {} : JSON.parse(text));
      return { code, err, out, ...outputs };
    },
    checksRun: () =>
      existsSync(checks)
        ? readFileSync(checks, "utf8").trim().split("\n").length
        : 0,
    head: () => refOf(tree),
    leftovers: () => [
      ...git(at.work, "worktree", "list")
        .split("\n")
        .filter((line) => line.includes("ofs-mend-")),
      // By this repository's own name: the other test files run beside this one.
      ...readdirSync(dirname(trees)).filter((name) =>
        name.startsWith(basename(trees).replace("ofs-land-", "ofs-mend-")),
      ),
    ],
    cleanUp: () => {
      at.cleanUp();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

/**
 * A test with a mending of its own, so that tests can run beside each other: each mostly waits for
 * the script, and the script for `git` and `gh`.
 */
export const it = test.extend<{ m: Mending }>({
  m: async ({ onTestFinished }, use) => {
    const m = makeMending();
    onTestFinished(m.cleanUp);
    await use(m);
  },
});
