/**
 * The setup of the tests of `factory/land/direct.mjs` with `LAND_BATCH`: tasks that wait for the
 * landing slot, and a check that notes each of its runs.
 */
import { createHash } from "node:crypto";
import {
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect } from "vitest";
import { z } from "zod";
import { SLOT_HELD } from "../../factory/land/direct.mjs";
import { refOf } from "../helpers/repo-again.js";
import { CHECK, it as test, type Landing } from "./direct-repos.js";

export const DIRECT = new URL("../../factory/land/direct.mjs", import.meta.url);
export const MEND = fileURLToPath(
  new URL("../../factory/land/mend.mjs", import.meta.url),
);

/** One run of a check: which, on which commit and files, and what the landing told it. */
const Seen = z.object({
  kind: z.string(),
  /** Which run of the recheck; empty for the check itself. */
  on: z.string(),
  commit: z.string(),
  files: z.array(z.string()),
  heads: z.string(),
  moved: z.object({ base: z.array(z.string()), change: z.array(z.string()) }),
});

const Waits = z.looseObject({
  task: z.string(),
  since: z.number(),
  seen: z.number(),
});

export const SHORT = {
  LAND_MOVED_CHECK: 'node -e "require(process.env.SHORT_FILE)"',
};
/** The recheck of what failed is the same check once more. */
export const RECHECK = { LAND_RECHECK: CHECK };

/** The three tasks of most tests, and the two of those that a third would add nothing to. */
export const ABC = ["t-a", "t-b", "t-c"];
export const AB = ABC.slice(0, 2);

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

/** What the landing of a task without a pull request notes when it waits, beside the times. */
const waits = (task: string, tree: string, check: string) => ({
  task,
  head: refOf(tree),
  // The folder as a program started in it sees it.
  cwd: process.platform === "win32" ? tree : realpathSync.native(tree),
  mend: false,
  url: "",
  remote: "origin",
  command: sha256(check),
  env: {},
});

/** What the tests do with the repositories of one of them. */
function batchOf(at: Landing) {
  const { dir } = at;

  /**
   * The settings of a landing whose check fails where a file `bad` is, or as `fails` says. `during` is
   * what happens while the first check runs. Both are bodies of a script; `runs` are the checks so
   * far, and `whole` those of them that were no run of the recheck.
   */
  function checking(
    during = "",
    fails = 'if (files.includes("bad")) { console.log("bad is there"); process.exit(1); }',
  ) {
    const notes = join(dir, "runs");
    writeFileSync(notes, "");
    const script = (kind: string) =>
      at.checkFile(
        `${kind}.cjs`,
        `const fs = require("node:fs");
        const { execFileSync, spawnSync } = require("node:child_process");
        const git = (cwd, ...args) => execFileSync("git", args, { cwd, encoding: "utf8", stdio: "pipe" }).trim();
        const first = fs.readFileSync(${JSON.stringify(notes)}, "utf8") === "";
        // The worktree of a check has the commit checked out: its files, and its id in a file.
        const files = fs.readdirSync(".", { recursive: true })
          .filter((name) => name !== ".git" && fs.statSync(name).isFile())
          .map((name) => name.replaceAll("\\\\", "/")).sort();
        const gitDir = fs.readFileSync(".git", "utf8").replace("gitdir: ", "").trim();
        fs.appendFileSync(${JSON.stringify(notes)}, JSON.stringify({
          kind: "${kind}", on: process.env.LAND_RECHECK_ON ?? "", files, commit: fs.readFileSync(gitDir + "/HEAD", "utf8").trim(),
          heads: process.env.LAND_MOVED_CHANGE ?? "",
          moved: process.env.LAND_MOVED_FILES ? JSON.parse(fs.readFileSync(process.env.LAND_MOVED_FILES, "utf8")) : { base: [], change: [] },
        }) + "\\n");
        if (first) { ${during} }
        const text = (name) => files.includes(name) ? fs.readFileSync(name, "utf8") : "";
        ${fails}`,
      );
    const runs = () =>
      readFileSync(notes, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => Seen.parse(JSON.parse(line)));
    return {
      env: {
        LAND_BATCH: "4",
        LAND_CHECK: CHECK,
        CHECK_FILE: script("full"),
        SHORT_FILE: script("short"),
      },
      runs,
      whole: () => runs().filter((run) => run.on === ""),
    };
  }

  /** Another landing has the slot, until the returned function is called. */
  function busy(): () => void {
    mkdirSync(dirname(at.slot), { recursive: true });
    writeFileSync(
      at.slot,
      JSON.stringify({ pid: process.pid, at: Date.now(), task: "t-busy" }),
    );
    return () => {
      rmSync(at.slot);
    };
  }

  /** One look of the landing of the task `name`, whose worktree has that name too. */
  const look = (
    name: string,
    env: NodeJS.ProcessEnv,
  ): ReturnType<Landing["run"]> =>
    at.run(join(dir, name), { OFS_TASK_ID: name, ...env });

  const waiting = () => join(dirname(at.slot), "waiting");

  /**
   * What the landings of `names` leave when they wait in this order for a slot that is then free,
   * without running them: `waitInLine` does. `direct-batch.test.ts` checks that `line` is the same
   * after both: the same records under the same names, in the same order.
   */
  function inLine(names: string[], env: NodeJS.ProcessEnv): void {
    mkdirSync(waiting(), { recursive: true });
    const seen = Date.now();
    for (const [nth, task] of names.entries()) {
      const record = {
        ...waits(task, join(dir, task), env["LAND_CHECK"] ?? ""),
        since: seen - names.length + nth,
        seen,
      };
      const file = `${sha256(task).slice(0, 32)}.json`;
      writeFileSync(join(waiting(), file), JSON.stringify(record));
    }
  }

  /**
   * The records of the landings that wait and their files, the one that came first in front. The
   * times are left out, as they differ from run to run: `since` is what gives the order.
   */
  const line = () =>
    readdirSync(waiting())
      .map((file) => {
        const text = readFileSync(join(waiting(), file), "utf8");
        const { since, seen: _seen, ...record } = Waits.parse(JSON.parse(text));
        return { since, left: { file, ...record } };
      })
      .toSorted((one, other) => one.since - other.since)
      .map(({ left }) => left);

  /** The landings of `names` look in this order, and wait for a slot that is then free. */
  async function waitInLine(names: string[], env: NodeJS.ProcessEnv) {
    const free = busy();
    for (const name of names)
      expect((await look(name, env)).outputs?.waiting).toBe(
        `${SLOT_HELD} (task t-busy)`,
      );
    free();
  }

  const ab = (b: Record<string, string> = { "b.txt": "b\n" }) => {
    at.task("t-a", { "a.txt": "a\n" });
    at.task("t-b", b);
  };
  const abc = (b?: Record<string, string>) => {
    ab(b);
    at.task("t-c", { "c.txt": "c\n" });
  };

  return {
    dir,
    at,
    checking,
    busy,
    look,
    waitInLine,
    inLine,
    line,
    ab,
    abc,
  };
}

export type Batch = ReturnType<typeof batchOf>;

/** A test with a batch of its own (`it` of `direct-repos.ts`). */
export const it = test.extend<{ t: Batch }>({
  t: async ({ at }, use) => {
    await use(batchOf(at));
  },
});
